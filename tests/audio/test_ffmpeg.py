import asyncio
import shutil
import subprocess

import pytest

from n2a.audio import ffmpeg
from n2a.audio.ffmpeg import FFmpegMissing, assemble, probe_duration, require_ffmpeg
from n2a.providers.base import SynthesisSettings
from n2a.providers.fake import CHARS_PER_SECOND, FakeProvider

pytestmark = pytest.mark.skipif(shutil.which("ffmpeg") is None, reason="ffmpeg not installed")


def fake_wav(path, seconds):
    text = "a" * int(round(seconds * CHARS_PER_SECOND))
    chunk = asyncio.run(FakeProvider().synthesize(text, SynthesisSettings("fake-vi")))
    path.write_bytes(chunk.data)
    return path


def test_probe_duration(tmp_path):
    p = fake_wav(tmp_path / "a.wav", 2.0)
    assert abs(probe_duration(p) - 2.0) < 0.05


def test_assemble_duration_includes_pauses(tmp_path):
    a = fake_wav(tmp_path / "a.wav", 1.0)
    b = fake_wav(tmp_path / "b.wav", 2.0)
    out = tmp_path / "a" / "b" / "out.mp3"
    duration = assemble([(a, 600), (b, 1500)], out)
    assert out.exists()
    assert abs(duration - 5.1) < 0.1
    assert abs(probe_duration(out) - 5.1) < 0.1


def test_assemble_mixed_formats(tmp_path):
    a = fake_wav(tmp_path / "a.wav", 1.0)
    src = fake_wav(tmp_path / "src.wav", 1.0)
    mp3 = tmp_path / "b.mp3"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(src), str(mp3)], check=True)
    out = tmp_path / "out.mp3"
    duration = assemble([(a, 0), (mp3, 0)], out)
    assert abs(duration - 2.0) < 0.15


def test_require_ffmpeg_missing(monkeypatch):
    monkeypatch.setattr(ffmpeg.shutil, "which", lambda name: None)
    with pytest.raises(FFmpegMissing) as e:
        require_ffmpeg()
    assert "ffmpeg" in str(e.value)
