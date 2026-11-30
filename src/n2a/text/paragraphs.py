from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass
from typing import Literal

SENTENCE_END = re.compile(r"[.!?…][\"”’)]*$")
HEADING = re.compile(r"^chương\s+\d+", re.IGNORECASE)
BLANK_LINES = re.compile(r"\n\s*\n")


@dataclass(frozen=True)
class Paragraph:
    text: str
    kind: Literal["heading", "text", "break"]


def clean_text(raw: str) -> str:
    text = unicodedata.normalize("NFC", raw).replace("\r\n", "\n").replace("\r", "\n")
    text = "".join(
        ch for ch in text if ch in "\n\t" or unicodedata.category(ch) not in ("Cc", "Cf")
    )
    lines = [re.sub(r"[ \t]+", " ", line).strip() for line in text.split("\n")]
    return "\n".join(lines).strip()


def ends_sentence(text: str) -> bool:
    return bool(SENTENCE_END.search(text))


def _split_block(block: str) -> list[str]:
    paragraphs: list[str] = []
    for line in block.split("\n"):
        if not line:
            continue
        if paragraphs and not ends_sentence(paragraphs[-1]) and line[0].islower():
            paragraphs[-1] += " " + line
        else:
            paragraphs.append(line)
    return paragraphs


def split_paragraphs(cleaned: str) -> list[Paragraph]:
    texts = [p for block in BLANK_LINES.split(cleaned) for p in _split_block(block)]
    result: list[Paragraph] = []
    for i, text in enumerate(texts):
        if not any(ch.isalnum() for ch in text):
            kind = "break"
        elif i == 0 or HEADING.match(text):
            kind = "heading"
        else:
            kind = "text"
        result.append(Paragraph(text, kind))
    return result
