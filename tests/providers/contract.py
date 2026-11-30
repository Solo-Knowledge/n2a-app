"""Bộ test chung mà mọi provider phải vượt qua.

Lớp con định nghĩa fixture `provider` và thuộc tính `voice`.
"""

import asyncio

from n2a.providers.base import SynthesisSettings


class ProviderContract:
    voice: str

    def test_synthesize_returns_audio(self, provider):
        chunk = asyncio.run(provider.synthesize("Xin chào các bạn.", SynthesisSettings(self.voice)))
        assert len(chunk.data) > 0
        assert chunk.format in {"mp3", "wav"}

    def test_list_voices_filters_language(self, provider):
        voices = asyncio.run(provider.list_voices("vi"))
        assert voices
        assert all(v.language.startswith("vi") for v in voices)

    def test_max_chunk_chars_positive(self, provider):
        assert provider.max_chunk_chars > 0
