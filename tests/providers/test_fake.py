import asyncio
import io
import wave

import pytest

from n2a.providers.base import SynthesisSettings, TransientProviderError, get_provider
from n2a.providers.fake import FakeProvider
from tests.providers.contract import ProviderContract


def wav_seconds(data: bytes) -> float:
    with wave.open(io.BytesIO(data)) as w:
        return w.getnframes() / w.getframerate()


class TestFakeContract(ProviderContract):
    voice = "fake-vi"

    @pytest.fixture
    def provider(self):
        return FakeProvider()


def test_duration_proportional():
    p = FakeProvider()
    text = "a" * 140
    normal = asyncio.run(p.synthesize(text, SynthesisSettings("fake-vi", rate=1.0)))
    fast = asyncio.run(p.synthesize(text, SynthesisSettings("fake-vi", rate=2.0)))
    assert normal.format == "wav" and normal.sample_rate == 16000
    assert abs(wav_seconds(normal.data) - 10.0) < 0.01
    assert abs(wav_seconds(fast.data) - 5.0) < 0.01


def test_failures_raise_then_succeed():
    p = FakeProvider(failures={"lỗi": [TransientProviderError("x")]})
    with pytest.raises(TransientProviderError):
        asyncio.run(p.synthesize("có lỗi", SynthesisSettings("fake-vi")))
    chunk = asyncio.run(p.synthesize("có lỗi", SynthesisSettings("fake-vi")))
    assert len(chunk.data) > 0
    assert p.calls == ["có lỗi", "có lỗi"]


def test_truncate():
    p = FakeProvider(truncate={"cụt"})
    chunk = asyncio.run(p.synthesize("cụt" + "a" * 137, SynthesisSettings("fake-vi")))
    assert abs(wav_seconds(chunk.data) - 1.0) < 0.01


def test_registry():
    assert get_provider("fake").name == "fake"
    with pytest.raises(KeyError) as e:
        get_provider("nope")
    assert "fake" in str(e.value)


def test_cache_key_part_stable_and_distinct():
    a = SynthesisSettings("v", rate=1.0).cache_key_part()
    assert a == SynthesisSettings("v", rate=1.0).cache_key_part()
    assert a != SynthesisSettings("v", rate=1.2).cache_key_part()
