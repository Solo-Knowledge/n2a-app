import random

import pytest

from n2a.text.chunker import NothingToSpeak, chunk_paragraphs, content_signature
from n2a.text.paragraphs import Paragraph, clean_text, split_paragraphs

WORDS = "hắn nhìn ra ngoài cửa sổ bầu trời Thần Minh Lam Tinh đã chìm vào Vĩnh Dạ thật sự kỳ quái".split()
PUNCT = [".", ",", "!", "?", "…", ";", ":", ""]


def random_document(rng: random.Random) -> str:
    paras = []
    for _ in range(rng.randint(1, 25)):
        r = rng.random()
        if r < 0.05:
            paras.append(rng.choice(["***", "---", "* * *"]))
            continue
        words = []
        for _ in range(rng.randint(1, 120)):
            words.append(rng.choice(WORDS) + (rng.choice(PUNCT) if rng.random() < 0.2 else ""))
        text = " ".join(words)
        if r < 0.3:
            text = f'"{text}"'
        paras.append(text)
    return "\n\n".join(paras)


@pytest.mark.parametrize("max_chars", [50, 200, 1000])
def test_invariant_preserved(max_chars):
    rng = random.Random(max_chars)
    for _ in range(50):
        paragraphs = split_paragraphs(clean_text(random_document(rng)))
        if not any(p.kind != "break" for p in paragraphs):
            continue
        chunks = chunk_paragraphs(paragraphs, max_chars)
        assert "".join(content_signature(c.text) for c in chunks) == "".join(
            content_signature(p.text) for p in paragraphs
        )
        assert all(len(c.text) <= max_chars for c in chunks)
        assert [c.index for c in chunks] == list(range(len(chunks)))


def text_paras(n, length=50):
    return [Paragraph(("Câu số %d " % i + "chữ " * 20)[: length - 1].strip() + ".", "text") for i in range(n)]


def test_short_paragraphs_packed():
    chunks = chunk_paragraphs([Paragraph("Chương 1", "heading")] + text_paras(10), 1000)
    assert len(chunks) == 2
    assert chunks[1].speak and chunks[1].pause_after_ms == 600


def test_heading_isolated_with_long_pause():
    chunks = chunk_paragraphs([Paragraph("Chương 1: Tận thế", "heading")] + text_paras(2), 1000)
    assert chunks[0].text == "Chương 1: Tận thế."
    assert chunks[0].pause_after_ms == 1500


def test_unpunctuated_gets_period():
    chunks = chunk_paragraphs([Paragraph("Cấp bậc hiện tại: cấp 1, Bạo Thực Giả", "text")], 1000)
    assert chunks[0].text.endswith("Giả.")


def test_long_sentence_split_at_comma():
    sentence = ", ".join(["hắn nhìn ra ngoài cửa sổ rất lâu"] * 9) + "."
    assert len(sentence) > 300
    chunks = chunk_paragraphs([Paragraph(sentence, "text")], 100)
    assert len(chunks) > 1
    assert all(len(c.text) <= 100 for c in chunks)
    for prev in chunks[:-1]:
        assert prev.text.endswith(",")
        assert prev.pause_after_ms == 0
    assert chunks[-1].pause_after_ms == 600


def test_long_paragraph_split_at_sentences():
    para = " ".join(["Hắn nhìn ra ngoài cửa sổ thật lâu."] * 10)
    chunks = chunk_paragraphs([Paragraph(para, "text")], 100)
    assert all(c.text.endswith(".") for c in chunks)
    assert all(len(c.text) <= 100 for c in chunks)


def test_break_not_spoken():
    chunks = chunk_paragraphs(text_paras(1) + [Paragraph("***", "break")] + text_paras(1), 1000)
    assert chunks[1].speak is False
    assert chunks[1].pause_after_ms == 1500


@pytest.mark.parametrize("paragraphs", [[], [Paragraph("***", "break")]])
def test_nothing_to_speak(paragraphs):
    with pytest.raises(NothingToSpeak) as e:
        chunk_paragraphs(paragraphs, 1000)
    assert "không có nội dung để đọc" in str(e.value)
