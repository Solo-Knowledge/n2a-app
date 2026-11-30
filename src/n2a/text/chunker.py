"""Cắt đoạn văn thành các đoạn gửi đi (chunk) không vượt quá giới hạn của provider."""

from __future__ import annotations

import re
from dataclasses import dataclass

from n2a.text.loader import InputError
from n2a.text.paragraphs import Paragraph, ends_sentence

PARAGRAPH_PAUSE_MS = 600
LONG_PAUSE_MS = 1500
SENTENCE_BOUNDARY = re.compile(r"[.!?…]+[\"”’)]*\s+")


@dataclass(frozen=True)
class Chunk:
    index: int
    text: str
    speak: bool
    pause_after_ms: int


class NothingToSpeak(InputError):
    def __init__(self) -> None:
        super().__init__("File không có nội dung để đọc.")


def content_signature(s: str) -> str:
    return "".join(ch for ch in s if ch.isalnum())


def _split_clause(sentence: str, max_chars: int) -> list[str]:
    pieces: list[str] = []
    s = sentence
    while len(s) > max_chars:
        window = s[:max_chars]
        cut = max(window.rfind(","), window.rfind(";"), window.rfind(":")) + 1
        if cut <= 0:
            cut = s[: max_chars + 1].rfind(" ")
        if cut <= 0:
            cut = max_chars
        pieces.append(s[:cut].strip())
        s = s[cut:].strip()
    if s:
        pieces.append(s)
    return pieces


def _split_long(text: str, max_chars: int) -> list[str]:
    if len(text) <= max_chars:
        return [text]
    sentences, start = [], 0
    for m in SENTENCE_BOUNDARY.finditer(text):
        sentences.append(text[start : m.end()].strip())
        start = m.end()
    if start < len(text):
        sentences.append(text[start:].strip())

    pieces: list[str] = []
    for sentence in sentences:
        for part in _split_clause(sentence, max_chars):
            if pieces and len(pieces[-1]) + 1 + len(part) <= max_chars:
                pieces[-1] += " " + part
            else:
                pieces.append(part)
    return pieces


def chunk_paragraphs(paragraphs: list[Paragraph], max_chars: int) -> list[Chunk]:
    out: list[tuple[str, bool, int]] = []
    buffer = ""

    def flush() -> None:
        nonlocal buffer
        if buffer:
            out.append((buffer, True, PARAGRAPH_PAUSE_MS))
            buffer = ""

    for p in paragraphs:
        if p.kind == "break":
            flush()
            out.append((p.text, False, LONG_PAUSE_MS))
            continue
        text = p.text if ends_sentence(p.text) else p.text + "."
        pieces = _split_long(text, max_chars)
        if p.kind == "heading":
            flush()
            out.extend((piece, True, 0) for piece in pieces[:-1])
            out.append((pieces[-1], True, LONG_PAUSE_MS))
            continue
        if len(pieces) > 1:
            flush()
            out.extend((piece, True, 0) for piece in pieces[:-1])
            buffer = pieces[-1]
        elif buffer and len(buffer) + 1 + len(text) <= max_chars:
            buffer += " " + text
        else:
            flush()
            buffer = text
    flush()

    if not any(speak for _, speak, _ in out):
        raise NothingToSpeak()
    return [Chunk(i, t, s, pause) for i, (t, s, pause) in enumerate(out)]
