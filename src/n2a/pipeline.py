"""Điều phối: đọc → cắt đoạn → tổng hợp từng đoạn (retry, kiểm tra độ phủ, cache) → ghép."""

from __future__ import annotations

import asyncio
import hashlib
import shutil
from dataclasses import dataclass
from pathlib import Path
from typing import Awaitable, Callable

from n2a.audio.ffmpeg import assemble, probe_duration, require_ffmpeg
from n2a.providers.base import (
    PermanentProviderError,
    SynthesisSettings,
    TransientProviderError,
    TTSProvider,
)
from n2a.text.chunker import Chunk, chunk_paragraphs, content_signature
from n2a.text.loader import load_text
from n2a.text.paragraphs import clean_text, split_paragraphs

CHARS_PER_SECOND = 11.5  # chữ+số mỗi giây, đo thực tế với edge (god-eater-chapter1, 2026-11-30)
MIN_COVERAGE = 0.4
MIN_CHECK_CHARS = 20


class ChunkFailed(Exception):
    def __init__(self, chunk_index: int, total: int, reason: str) -> None:
        self.chunk_index = chunk_index
        self.total = total
        self.reason = reason
        super().__init__(f"Đoạn {chunk_index + 1}/{total} thất bại: {reason}")


class _CoverageError(Exception):
    pass


@dataclass
class ConvertResult:
    output: Path
    duration_s: float
    chunks_total: int  # chỉ tính các đoạn được đọc
    chunks_from_cache: int


def _sha(s: str) -> str:
    return hashlib.sha256(s.encode("utf-8")).hexdigest()[:16]


def _cached(work: Path, prefix: str) -> Path | None:
    for p in work.glob(prefix + ".*"):
        if p.suffix != ".part":
            return p
    return None


def convert(
    input_path: Path,
    output_path: Path,
    provider: TTSProvider,
    settings: SynthesisSettings,
    *,
    work_root: Path = Path(".n2a"),
    keep_work: bool = False,
    concurrency: int = 2,
    max_retries: int = 3,
    backoff_s: float = 1.0,
    sleep: Callable[[float], Awaitable[None]] = asyncio.sleep,
    on_progress: Callable[[int, int], None] | None = None,
) -> ConvertResult:
    return asyncio.run(
        _convert(input_path, output_path, provider, settings, work_root, keep_work,
                 concurrency, max_retries, backoff_s, sleep, on_progress)
    )


async def _convert(input_path, output_path, provider, settings, work_root, keep_work,
                   concurrency, max_retries, backoff_s, sleep, on_progress) -> ConvertResult:
    require_ffmpeg()
    cleaned = clean_text(load_text(Path(input_path)))
    chunks = chunk_paragraphs(split_paragraphs(cleaned), provider.max_chunk_chars)
    work = Path(work_root) / _sha(cleaned)
    work.mkdir(parents=True, exist_ok=True)

    speak = [c for c in chunks if c.speak]
    total = len(speak)
    files: dict[int, Path] = {}
    failures: dict[int, str] = {}
    from_cache = 0
    done = 0
    sem = asyncio.Semaphore(concurrency)

    def report() -> None:
        nonlocal done
        done += 1
        if on_progress:
            on_progress(done, total)

    async def check_coverage(path: Path, chunk: Chunk) -> None:
        chars = len(content_signature(chunk.text))
        if chars < MIN_CHECK_CHARS:
            return
        try:
            actual = await asyncio.to_thread(probe_duration, path)
        except RuntimeError:
            raise _CoverageError("audio không hợp lệ") from None
        expected = chars / (CHARS_PER_SECOND * settings.rate)
        if actual < MIN_COVERAGE * expected:
            raise _CoverageError(
                f"audio ngắn bất thường ({actual:.1f}s, dự kiến khoảng {expected:.1f}s)"
            )

    async def synth(chunk: Chunk) -> None:
        nonlocal from_cache
        prefix = f"{chunk.index:05d}-{_sha(provider.name + settings.cache_key_part() + chunk.text)}"
        cached = _cached(work, prefix)
        if cached:
            files[chunk.index] = cached
            from_cache += 1
            report()
            return
        async with sem:
            reason = ""
            for attempt in range(1 + max_retries):
                if attempt:
                    await sleep(backoff_s * 2 ** (attempt - 1))
                try:
                    audio = await provider.synthesize(chunk.text, settings)
                    final = work / f"{prefix}.{audio.format}"
                    part = final.with_name(final.name + ".part")
                    part.write_bytes(audio.data)
                    try:
                        await check_coverage(part, chunk)
                    except _CoverageError:
                        part.unlink()
                        raise
                    part.replace(final)
                    files[chunk.index] = final
                    report()
                    return
                except PermanentProviderError as e:
                    failures[chunk.index] = str(e) or type(e).__name__
                    return
                except (TransientProviderError, _CoverageError) as e:
                    reason = str(e) or type(e).__name__
            failures[chunk.index] = f"{reason} (đã thử {1 + max_retries} lần)"

    await asyncio.gather(*(synth(c) for c in speak))

    if failures:
        idx = min(failures)
        position = next(i for i, c in enumerate(speak) if c.index == idx)
        raise ChunkFailed(position, total, failures[idx])

    segments: list[list] = []
    for c in chunks:
        if c.speak:
            segments.append([files[c.index], c.pause_after_ms])
        elif segments:
            segments[-1][1] += c.pause_after_ms
    duration = await asyncio.to_thread(assemble, [tuple(s) for s in segments], Path(output_path))

    if not keep_work:
        shutil.rmtree(work, ignore_errors=True)
    return ConvertResult(Path(output_path), duration, total, from_cache)
