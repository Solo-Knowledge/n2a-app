import pytest

from n2a.text.loader import InputError, load_text


def test_load_strips_bom(tmp_path):
    p = tmp_path / "a.txt"
    p.write_bytes(b"\xef\xbb\xbfXin ch\xc3\xa0o")
    assert load_text(p) == "Xin chào"


def test_load_rejects_utf16(tmp_path):
    p = tmp_path / "a.txt"
    p.write_text("Tiếng Việt", encoding="utf-16")
    with pytest.raises(InputError) as e:
        load_text(p)
    assert "UTF-8" in str(e.value)


def test_load_rejects_cp1258(tmp_path):
    p = tmp_path / "a.txt"
    p.write_bytes(b"Vi\xea\xf2t Nam")  # "Việt Nam" in cp1258 (ê + combining dot below)
    with pytest.raises(InputError):
        load_text(p)


def test_load_missing_file(tmp_path):
    with pytest.raises(InputError) as e:
        load_text(tmp_path / "khong-co.txt")
    assert "Không tìm thấy" in str(e.value)


def test_load_directory_is_input_error(tmp_path):
    with pytest.raises(InputError):
        load_text(tmp_path)
