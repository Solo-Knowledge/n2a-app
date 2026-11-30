"""Ghi danh sách đoạn và chunk của bản Python ra JSON để test TS so khớp (giai đoạn 1a, mục 3.7).

Chỉ chạy được trên worktree của nhánh `backup` (nơi còn src/n2a/):

    git worktree add <tmp>/n2a-backup origin/backup
    cd <tmp>/n2a-backup && uv sync
    uv run python <repo>/scripts/golden_from_python.py <thư mục chứa *.txt>

Với mỗi <tên>.txt, script ghi <tên>.golden.json cạnh nó.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

from n2a.text.chunker import NothingToSpeak, chunk_paragraphs
from n2a.text.loader import load_text
from n2a.text.paragraphs import clean_text, split_paragraphs

MAX_CHARS = (1000, 200, 50)


def golden(path: Path) -> dict:
    paragraphs = split_paragraphs(clean_text(load_text(path)))
    chunks: dict[str, object] = {}
    for max_chars in MAX_CHARS:
        try:
            chunks[str(max_chars)] = [
                {"text": c.text, "speak": c.speak, "pause_after_ms": c.pause_after_ms}
                for c in chunk_paragraphs(paragraphs, max_chars)
            ]
        except NothingToSpeak:
            chunks[str(max_chars)] = {"error": "NothingToSpeak"}
    return {"paragraphs": [{"kind": p.kind, "text": p.text} for p in paragraphs], "chunks": chunks}


def main(directory: str) -> None:
    for path in sorted(Path(directory).glob("*.txt")):
        out = path.with_name(path.stem + ".golden.json")
        out.write_text(json.dumps(golden(path), ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
        print(out)


if __name__ == "__main__":
    main(sys.argv[1])
