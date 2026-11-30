import asyncio

import aiohttp
import edge_tts
import pytest
from edge_tts.exceptions import IncompleteAudio, NoAudioReceived, SkewAdjustmentError, UnexpectedResponse

from n2a.providers import edge
from n2a.providers.base import (
    PermanentProviderError,
    SynthesisSettings,
    TransientProviderError,
    get_provider,
)
from n2a.providers.edge import EdgeProvider, to_edge_pitch, to_edge_rate, to_edge_volume
from tests.providers.contract import ProviderContract


def test_rate_mapping():
    assert to_edge_rate(1.0) == "+0%"
    assert to_edge_rate(1.2) == "+20%"
    assert to_edge_rate(0.75) == "-25%"
    assert to_edge_volume(1.0) == "+0%"
    assert to_edge_pitch(0) == "+0Hz"


def stub_communicate(monkeypatch, items=(), error=None):
    seen = {}

    class Stub:
        def __init__(self, text, voice, **kwargs):
            seen.update(text=text, voice=voice, **kwargs)

        async def stream(self):
            for item in items:
                yield item
            if error is not None:
                raise error

    monkeypatch.setattr(edge.edge_tts, "Communicate", Stub)
    return seen


@pytest.mark.parametrize(
    "error, expected",
    [
        (NoAudioReceived("x"), TransientProviderError),
        (IncompleteAudio("x"), TransientProviderError),
        (aiohttp.ClientConnectionError(), TransientProviderError),
        (asyncio.TimeoutError(), TransientProviderError),
        (UnexpectedResponse("x"), PermanentProviderError),
        (SkewAdjustmentError("x"), TransientProviderError),
    ],
)
def test_error_mapping(monkeypatch, error, expected):
    stub_communicate(monkeypatch, error=error)
    with pytest.raises(expected):
        asyncio.run(EdgeProvider().synthesize("Xin chào.", SynthesisSettings("vi-VN-HoaiMyNeural")))


def test_collects_audio_only(monkeypatch):
    seen = stub_communicate(
        monkeypatch,
        items=[{"type": "SentenceBoundary"}, {"type": "audio", "data": b"ab"}, {"type": "audio", "data": b"cd"}],
    )
    chunk = asyncio.run(
        EdgeProvider().synthesize("Xin chào.", SynthesisSettings("vi-VN-NamMinhNeural", rate=1.2))
    )
    assert chunk.data == b"abcd" and chunk.format == "mp3"
    assert seen["voice"] == "vi-VN-NamMinhNeural" and seen["rate"] == "+20%"


def test_empty_audio_transient(monkeypatch):
    stub_communicate(monkeypatch, items=[{"type": "SentenceBoundary"}])
    with pytest.raises(TransientProviderError):
        asyncio.run(EdgeProvider().synthesize("Xin chào.", SynthesisSettings("vi-VN-HoaiMyNeural")))


def test_bad_voice_permanent():
    # edge_tts.Communicate validates the voice format locally (ValueError)
    with pytest.raises(PermanentProviderError):
        asyncio.run(EdgeProvider().synthesize("Xin chào.", SynthesisSettings("not a voice!")))


def test_registered():
    assert get_provider("edge").name == "edge"
    assert EdgeProvider().max_chunk_chars == 1000


@pytest.mark.network
class TestEdgeContract(ProviderContract):
    voice = "vi-VN-HoaiMyNeural"

    @pytest.fixture
    def provider(self):
        return EdgeProvider()
