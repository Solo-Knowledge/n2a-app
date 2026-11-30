"""Đo thời lượng và ghép audio bằng ffmpeg/ffprobe."""

from __future__ import annotations

import shutil
import subprocess
import tempfile
from pathlib import Path

SAMPLE_RATE = 24000
BYTES_PER_MS = SAMPLE_RATE * 2 // 1000  # s16le mono


class FFmpegMissing(Exception):
    def __init__(self) -> None:
        super().__init__("Cần cài ffmpeg và ffprobe (ví dụ: sudo apt install ffmpeg)")


def require_ffmpeg() -> None:
    if shutil.which("ffmpeg") is None or shutil.which("ffprobe") is None:
        raise FFmpegMissing()


def _run(cmd: list[str], **kwargs) -> subprocess.CompletedProcess:
    proc = subprocess.run(cmd, capture_output=True, **kwargs)
    if proc.returncode != 0:
        tail = proc.stderr.decode("utf-8", "replace")[-500:]
        raise RuntimeError(f"{cmd[0]} lỗi (mã {proc.returncode}): {tail}")
    return proc


def probe_duration(path: Path) -> float:
    proc = _run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)]
    )
    return float(proc.stdout.decode().strip())


def assemble(segments: list[tuple[Path, int]], out: Path) -> float:
    out = Path(out)
    out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        pcm = Path(tmp) / "all.pcm"
        with pcm.open("wb") as f:
            for path, pause_ms in segments:
                proc = _run(
                    ["ffmpeg", "-v", "error", "-i", str(path),
                     "-f", "s16le", "-ac", "1", "-ar", str(SAMPLE_RATE), "-"]
                )
                f.write(proc.stdout)
                f.write(b"\x00" * (pause_ms * BYTES_PER_MS))
        _run(
            ["ffmpeg", "-v", "error", "-y", "-f", "s16le", "-ar", str(SAMPLE_RATE), "-ac", "1",
             "-i", str(pcm), "-c:a", "libmp3lame", "-b:a", "64k", str(out)]
        )
    return probe_duration(out)
