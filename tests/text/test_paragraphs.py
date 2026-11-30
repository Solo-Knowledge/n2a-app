import unicodedata

from n2a.text.paragraphs import Paragraph, clean_text, split_paragraphs


def test_clean_nfc():
    nfd = "Việt"
    out = clean_text(nfd)
    assert out == "Việt"
    assert out == unicodedata.normalize("NFC", nfd)


def test_clean_crlf_and_spaces():
    assert clean_text("a  \t b\r\nc\x07") == "a b\nc"


def test_blank_line_style():
    ps = split_paragraphs(clean_text('Chương 1: Mở đầu\n\n"Xin chào."\n\nHắn gật đầu.'))
    assert [p.kind for p in ps] == ["heading", "text", "text"]
    assert [p.text for p in ps] == ["Chương 1: Mở đầu", '"Xin chào."', "Hắn gật đầu."]


def test_newline_style():
    ps = split_paragraphs(clean_text("Câu một.\nCâu hai.\nCâu ba."))
    assert [p.text for p in ps] == ["Câu một.", "Câu hai.", "Câu ba."]


def test_hard_wrap_joined():
    ps = split_paragraphs(clean_text("Hắn đi rất\nchậm về nhà.\nTrời mưa."))
    assert [p.text for p in ps] == ["Hắn đi rất chậm về nhà.", "Trời mưa."]


def test_unpunctuated_line_then_capital_not_joined():
    ps = split_paragraphs(clean_text("Cấp bậc hiện tại: cấp 1, Bạo Thực Giả\nKỹ năng: Uống máu."))
    assert len(ps) == 2


def test_scene_break():
    ps = split_paragraphs(clean_text("A.\n\n* * *\n\nB."))
    assert ps[1] == Paragraph("* * *", "break")


def test_chapter_heading_mid_file():
    ps = split_paragraphs(clean_text("Mở đầu.\n\nChương 2: Tiếp\n\nNội dung."))
    assert [p.kind for p in ps] == ["heading", "heading", "text"]


def test_underscore_line_is_break():
    ps = split_paragraphs(clean_text("A.\n\n______\n\nB."))
    assert ps[1] == Paragraph("______", "break")
