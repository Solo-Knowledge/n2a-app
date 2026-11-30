"""Lệnh n2a: chuyển tiểu thuyết .txt thành audio."""

from __future__ import annotations

import argparse
import asyncio
import sys
from pathlib import Path

from n2a.audio.ffmpeg import FFmpegMissing
from n2a.pipeline import ChunkFailed, convert
from n2a.providers.base import ProviderError, SynthesisSettings, get_provider
from n2a.text.loader import InputError

DEFAULT_VOICE = "vi-VN-HoaiMyNeural"
RESUME_HINT = "Chạy lại cùng lệnh để tiếp tục từ đoạn đã xong."


def _err(msg: str) -> None:
    print(msg, file=sys.stderr)


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="n2a", description="Chuyển tiểu thuyết .txt thành audio.")
    sub = parser.add_subparsers(dest="command", required=True)

    c = sub.add_parser("convert", help="chuyển file .txt thành .mp3")
    c.add_argument("input", type=Path)
    c.add_argument("-o", "--output", type=Path)
    c.add_argument("--provider", default="edge")
    c.add_argument("--voice", default=DEFAULT_VOICE)
    c.add_argument("--rate", type=float, default=1.0, help="hệ số tốc độ (1.0 = bình thường)")
    c.add_argument("--concurrency", type=int, default=2)
    c.add_argument("--keep-work", action="store_true", help="giữ thư mục .n2a sau khi xong")

    v = sub.add_parser("voices", help="liệt kê giọng đọc")
    v.add_argument("--provider", default="edge")
    v.add_argument("--lang", default="vi")
    return parser


def _provider(name: str):
    try:
        return get_provider(name)
    except KeyError as e:
        raise InputError(e.args[0]) from None


def _progress(done: int, total: int) -> None:
    end = "\n" if done == total else ""
    print(f"\rđoạn {done}/{total}", end=end, file=sys.stderr, flush=True)


def _cmd_convert(args) -> int:
    if args.rate <= 0:
        _err("--rate phải lớn hơn 0 (1.0 = bình thường).")
        return 2
    if args.concurrency < 1:
        _err("--concurrency phải từ 1 trở lên.")
        return 2
    provider = _provider(args.provider)
    output = args.output or args.input.with_suffix(".mp3")
    try:
        result = convert(
            args.input, output, provider,
            SynthesisSettings(voice=args.voice, rate=args.rate),
            keep_work=args.keep_work, concurrency=args.concurrency, on_progress=_progress,
        )
    except (ChunkFailed, ProviderError) as e:
        _err(f"\n{e}\n{RESUME_HINT}")
        return 1
    except (OSError, RuntimeError) as e:
        _err(f"\nLỗi khi ghi hoặc ghép audio: {e}\n{RESUME_HINT}")
        return 1
    minutes, seconds = divmod(int(round(result.duration_s)), 60)
    cached = f", {result.chunks_from_cache} đoạn lấy từ cache" if result.chunks_from_cache else ""
    print(f"Đã xong: {result.output} ({minutes:02d}:{seconds:02d}{cached})")
    return 0


def _cmd_voices(args) -> int:
    provider = _provider(args.provider)
    try:
        voices = asyncio.run(provider.list_voices(args.lang or None))
    except ProviderError as e:
        _err(str(e))
        return 1
    for v in voices:
        print(f"{v.id}\t{v.gender or '-'}\t{v.name}")
    return 0


def main(argv: list[str] | None = None) -> int:
    args = _build_parser().parse_args(argv)
    try:
        if args.command == "convert":
            return _cmd_convert(args)
        return _cmd_voices(args)
    except (InputError, FFmpegMissing) as e:
        _err(str(e))
        return 2
    except KeyboardInterrupt:
        _err(f"\nĐã dừng. {RESUME_HINT}")
        return 130


if __name__ == "__main__":
    sys.exit(main())
