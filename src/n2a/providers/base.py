"""Chuẩn giao tiếp chung cho mọi dịch vụ TTS.

Phần lõi chỉ được import từ module này, không import thư viện của provider.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Callable, Protocol


@dataclass(frozen=True)
class Voice:
    id: str
    name: str
    language: str
    gender: str | None


@dataclass(frozen=True)
class SynthesisSettings:
    voice: str
    rate: float = 1.0
    volume: float = 1.0
    pitch: float = 0.0

    def cache_key_part(self) -> str:
        return f"voice={self.voice}|rate={self.rate!r}|volume={self.volume!r}|pitch={self.pitch!r}"


@dataclass(frozen=True)
class AudioChunk:
    data: bytes
    format: str
    sample_rate: int | None


class ProviderError(Exception):
    """Lỗi gốc của mọi provider."""


class TransientProviderError(ProviderError):
    """Lỗi tạm thời (mạng, giới hạn tốc độ, timeout): nên thử lại."""


class PermanentProviderError(ProviderError):
    """Lỗi cố định (giọng không tồn tại, văn bản bị từ chối): không thử lại."""


class TTSProvider(Protocol):
    name: str
    max_chunk_chars: int

    async def synthesize(self, text: str, settings: SynthesisSettings) -> AudioChunk: ...

    async def list_voices(self, language: str | None = None) -> list[Voice]: ...


_REGISTRY: dict[str, Callable[[], TTSProvider]] = {}


def register(name: str, factory: Callable[[], TTSProvider]) -> None:
    _REGISTRY[name] = factory


def provider_names() -> list[str]:
    import n2a.providers  # noqa: F401  (đảm bảo các provider tích hợp đã đăng ký)

    return sorted(_REGISTRY)


def get_provider(name: str) -> TTSProvider:
    names = provider_names()
    if name not in _REGISTRY:
        raise KeyError(f"Không có provider '{name}'. Các provider có sẵn: {', '.join(names)}")
    return _REGISTRY[name]()
