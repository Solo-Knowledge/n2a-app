"""Provider giả dùng cho test: sinh WAV im lặng, có thể giả lập lỗi và audio bị cụt."""

from __future__ import annotations

import io
import wave

from n2a.providers.base import AudioChunk, SynthesisSettings, Voice, register

CHARS_PER_SECOND = 14.0
SAMPLE_RATE = 16000


class FakeProvider:
    name = "fake"

    def __init__(
        self,
        max_chunk_chars: int = 1000,
        failures: dict[str, list[Exception]] | None = None,
        truncate: set[str] | None = None,
    ) -> None:
        self.max_chunk_chars = max_chunk_chars
        self.failures = {k: list(v) for k, v in (failures or {}).items()}
        self.truncate = set(truncate or ())
        self.calls: list[str] = []

    async def synthesize(self, text: str, settings: SynthesisSettings) -> AudioChunk:
        self.calls.append(text)
        for key, errors in self.failures.items():
            if key in text and errors:
                raise errors.pop(0)
        seconds = len(text) / CHARS_PER_SECOND / settings.rate
        if any(t in text for t in self.truncate):
            seconds *= 0.1
        frames = int(round(seconds * SAMPLE_RATE))
        buf = io.BytesIO()
        with wave.open(buf, "wb") as w:
            w.setnchannels(1)
            w.setsampwidth(2)
            w.setframerate(SAMPLE_RATE)
            w.writeframes(b"\x00\x00" * frames)
        return AudioChunk(buf.getvalue(), "wav", SAMPLE_RATE)

    async def list_voices(self, language: str | None = None) -> list[Voice]:
        voices = [
            Voice("fake-vi", "Fake Vietnamese", "vi-VN", None),
            Voice("fake-en", "Fake English", "en-US", None),
        ]
        return [v for v in voices if language is None or v.language.startswith(language)]


register("fake", FakeProvider)
