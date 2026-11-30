import pytest

from n2a.pipeline import ChunkFailed, convert
from n2a.providers.base import PermanentProviderError, SynthesisSettings, TransientProviderError
from n2a.providers.fake import CHARS_PER_SECOND, FakeProvider
from n2a.text.chunker import chunk_paragraphs
from n2a.text.paragraphs import clean_text, split_paragraphs

PHRASE = "PHRASE5"


def make_input(tmp_path):
    paras = ["Chương 1: Tận thế trùng sinh"]
    for i in range(30):
        marker = f" {PHRASE}" if i == 5 else ""
        paras.append(f"Đoạn văn số {i}{marker}, hắn nhìn ra ngoài cửa sổ và thấy Thần Minh trên bầu trời đêm.")
    p = tmp_path / "c1.txt"
    p.write_text("\n\n".join(paras), encoding="utf-8")
    return p


class Sleeps:
    def __init__(self):
        self.calls = []

    async def __call__(self, s):
        self.calls.append(s)


@pytest.fixture
def env(tmp_path):
    sleeps = Sleeps()

    def run(provider, settings=SynthesisSettings("fake-vi"), **kw):
        return convert(
            make_input(tmp_path), tmp_path / "out.mp3", provider, settings,
            work_root=tmp_path / ".n2a", sleep=sleeps, **kw,
        )

    return run, sleeps, tmp_path


def speak_chunks(tmp_path):
    text = clean_text((tmp_path / "c1.txt").read_text(encoding="utf-8"))
    return chunk_paragraphs(split_paragraphs(text), 200)


def work_files(tmp_path):
    return [p for p in (tmp_path / ".n2a").rglob("*") if p.is_file()]


def test_end_to_end_fake(env):
    run, _, tmp_path = env
    result = run(FakeProvider(max_chunk_chars=200))
    chunks = speak_chunks(tmp_path)
    expected = sum(len(c.text) / CHARS_PER_SECOND + c.pause_after_ms / 1000 for c in chunks)
    assert result.output.exists()
    assert abs(result.duration_s - expected) < 0.5
    assert result.chunks_total == len(chunks)
    assert not (tmp_path / ".n2a").exists() or not work_files(tmp_path)


def test_transient_retried(env):
    run, sleeps, _ = env
    p = FakeProvider(max_chunk_chars=200, failures={PHRASE: [TransientProviderError("x")] * 2})
    run(p)
    assert sleeps.calls == [1.0, 2.0]


def test_transient_exhausted(env):
    run, _, tmp_path = env
    p = FakeProvider(max_chunk_chars=200, failures={PHRASE: [TransientProviderError("x")] * 4})
    with pytest.raises(ChunkFailed) as e:
        run(p)
    failed = next(c for c in speak_chunks(tmp_path) if PHRASE in c.text)
    assert e.value.chunk_index == failed.index
    assert not (tmp_path / "out.mp3").exists()
    assert len(work_files(tmp_path)) == len(speak_chunks(tmp_path)) - 1


def test_permanent_not_retried(env):
    run, _, _ = env
    p = FakeProvider(max_chunk_chars=200, failures={PHRASE: [PermanentProviderError("x")] * 4})
    with pytest.raises(ChunkFailed):
        run(p)
    assert sum(1 for t in p.calls if PHRASE in t) == 1


def test_truncated_audio_retried_then_fails(env):
    run, sleeps, _ = env
    p = FakeProvider(max_chunk_chars=200, truncate={PHRASE})
    with pytest.raises(ChunkFailed) as e:
        run(p)
    assert "audio ngắn bất thường" in e.value.reason
    assert sum(1 for t in p.calls if PHRASE in t) == 4
    assert "Đoạn" in str(e.value)


def test_resume_uses_cache(env):
    run, _, tmp_path = env
    with pytest.raises(ChunkFailed):
        run(FakeProvider(max_chunk_chars=200, failures={PHRASE: [TransientProviderError("x")] * 4}))
    clean = FakeProvider(max_chunk_chars=200)
    result = run(clean)
    assert result.chunks_from_cache == result.chunks_total - 1
    assert len(clean.calls) == 1 and PHRASE in clean.calls[0]


def test_settings_change_invalidates_cache(env):
    run, _, _ = env
    run(FakeProvider(max_chunk_chars=200), SynthesisSettings("fake-vi", rate=1.0), keep_work=True)
    result = run(FakeProvider(max_chunk_chars=200), SynthesisSettings("fake-vi", rate=1.2))
    assert result.chunks_from_cache == 0


def test_progress_reports(env):
    run, _, _ = env
    seen = []
    result = run(FakeProvider(max_chunk_chars=200), on_progress=lambda d, t: seen.append((d, t)))
    assert seen[-1] == (result.chunks_total, result.chunks_total)
    assert len(seen) == result.chunks_total
