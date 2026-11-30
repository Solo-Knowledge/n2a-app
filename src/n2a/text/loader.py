from __future__ import annotations

from pathlib import Path


class InputError(Exception):
    """Lỗi do file đầu vào (thông báo bằng tiếng Việt, CLI trả mã 2)."""


def load_text(path: Path) -> str:
    try:
        raw = Path(path).read_bytes()
    except FileNotFoundError:
        raise InputError(f"Không tìm thấy file: {path}") from None
    except OSError as e:
        raise InputError(f"Không đọc được file {path}: {e.strerror or e}") from None
    try:
        text = raw.decode("utf-8")
    except UnicodeDecodeError:
        raise InputError(f"File không phải UTF-8: {path}") from None
    return text.removeprefix("﻿")
