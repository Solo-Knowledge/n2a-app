"""Provider dùng edge-tts (dịch vụ đọc của Microsoft Edge, không chính thức).

Đây là module duy nhất được import edge_tts.
"""

from __future__ import annotations

import asyncio

import aiohttp
import edge_tts
from edge_tts import exceptions as edge_exc

from n2a.providers.base import (
    AudioChunk,
    PermanentProviderError,
    SynthesisSettings,
    TransientProviderError,
    Voice,
    register,
)

TRANSIENT = (
    edge_exc.NoAudioReceived,
    edge_exc.IncompleteAudio,
    edge_exc.WebSocketError,
    aiohttp.ClientError,
    asyncio.TimeoutError,
)
PERMANENT = (ValueError, edge_exc.UnexpectedResponse, edge_exc.UnknownResponse)


def _percent(factor: float) -> str:
    return f"{int(round((factor - 1.0) * 100)):+d}%"


def to_edge_rate(rate: float) -> str:
    return _percent(rate)


def to_edge_volume(volume: float) -> str:
    return _percent(volume)


def to_edge_pitch(pitch: float) -> str:
    return f"{int(round(pitch)):+d}Hz"


class EdgeProvider:
    name = "edge"
    max_chunk_chars = 1000

    async def synthesize(self, text: str, settings: SynthesisSettings) -> AudioChunk:
        try:
            communicate = edge_tts.Communicate(
                text,
                settings.voice,
                rate=to_edge_rate(settings.rate),
                volume=to_edge_volume(settings.volume),
                pitch=to_edge_pitch(settings.pitch),
            )
            data = bytearray()
            async for item in communicate.stream():
                if item.get("type") == "audio":
                    data += item["data"]
        except TRANSIENT as e:
            raise TransientProviderError(f"edge-tts: {type(e).__name__}: {e}") from e
        except PERMANENT as e:
            raise PermanentProviderError(f"edge-tts: {type(e).__name__}: {e}") from e
        except edge_exc.EdgeTTSException as e:
            raise TransientProviderError(f"edge-tts: {type(e).__name__}: {e}") from e
        if not data:
            raise TransientProviderError("edge-tts: không nhận được audio")
        return AudioChunk(bytes(data), "mp3", 24000)

    async def list_voices(self, language: str | None = None) -> list[Voice]:
        try:
            raw = await edge_tts.list_voices()
        except TRANSIENT as e:
            raise TransientProviderError(f"edge-tts: {type(e).__name__}: {e}") from e
        voices = [
            Voice(v["ShortName"], v.get("FriendlyName", v["ShortName"]), v["Locale"], v.get("Gender"))
            for v in raw
        ]
        return [v for v in voices if language is None or v.language.startswith(language)]


register("edge", EdgeProvider)
