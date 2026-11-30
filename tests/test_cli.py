import pytest

from n2a.cli import main


@pytest.fixture
def chapter(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    p = tmp_path / "c1.txt"
    p.write_text(
        "Chương 1: Mở đầu\n\n" + "\n\n".join(f"Đoạn {i}, hắn nhìn ra ngoài cửa sổ thật lâu." for i in range(5)),
        encoding="utf-8",
    )
    return p


def test_convert_default_output(chapter, capsys):
    assert main(["convert", "c1.txt", "--provider", "fake"]) == 0
    assert (chapter.parent / "c1.mp3").exists()
    assert "Đã xong" in capsys.readouterr().out


def test_convert_output_in_new_dir(chapter):
    assert main(["convert", "c1.txt", "--provider", "fake", "-o", "out/sub/x.mp3"]) == 0
    assert (chapter.parent / "out/sub/x.mp3").exists()
    assert main(["convert", "c1.txt", "--provider", "fake", "-o", "out/sub/x.mp3"]) == 0


def test_empty_input_exit_2(chapter, capsys):
    chapter.write_text("   \n\n***\n", encoding="utf-8")
    assert main(["convert", "c1.txt", "--provider", "fake"]) == 2
    assert "không có nội dung để đọc" in capsys.readouterr().err
    assert not (chapter.parent / "c1.mp3").exists()


def test_non_utf8_exit_2(chapter, capsys):
    chapter.write_bytes(b"Vi\xea\xf2t Nam")
    assert main(["convert", "c1.txt", "--provider", "fake"]) == 2
    assert "UTF-8" in capsys.readouterr().err


def test_missing_input_exit_2(chapter, capsys):
    assert main(["convert", "khong-co.txt", "--provider", "fake"]) == 2


def test_unknown_provider_exit_2(chapter, capsys):
    assert main(["convert", "c1.txt", "--provider", "nope"]) == 2
    err = capsys.readouterr().err
    assert "edge" in err and "fake" in err


@pytest.mark.parametrize("rate", ["0", "-1"])
def test_bad_rate_exit_2(chapter, rate):
    assert main(["convert", "c1.txt", "--provider", "fake", "--rate", rate]) == 2


def test_voices_fake(capsys):
    assert main(["voices", "--provider", "fake", "--lang", "vi"]) == 0
    out = capsys.readouterr().out
    assert "fake-vi" in out and "fake-en" not in out


def test_output_is_directory_no_traceback(chapter, capsys):
    (chapter.parent / "outdir").mkdir()
    code = main(["convert", "c1.txt", "--provider", "fake", "-o", "outdir"])
    assert code == 1
    assert "Chạy lại cùng lệnh" in capsys.readouterr().err
