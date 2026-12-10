"""
Audio codec conversion (G.711 mu-law 8kHz <-> Linear16 PCM 8kHz/16kHz),
resampling without deprecated audioop, and normalized server RMS energy calculation.
"""
from __future__ import annotations

import math
import struct

# G.711 mu-law expand lookup (exact ITU-T G.711 specification, zero audioop dependency)
_MULAW_DECODE = []
for _b in range(256):
    _v = ~_b & 0xFF
    _sign = -1 if (_v & 0x80) else 1
    _exp = (_v >> 4) & 0x07
    _man = _v & 0x0F
    _mag = ((_man << 3) + 0x84) << _exp
    _sample = _sign * (_mag - 0x84)
    _MULAW_DECODE.append(max(-32768, min(32767, _sample)))


def _encode_mulaw_sample(sample: int) -> int:
    sign = 0x80 if sample < 0 else 0
    if sample < 0:
        sample = -sample
    sample = min(32635, sample + 0x84)
    exp = 7
    mask = 0x4000
    while exp > 0 and not (sample & mask):
        exp -= 1
        mask >>= 1
    mantissa = (sample >> (exp + 3)) & 0x0F
    return (~(sign | (exp << 4) | mantissa)) & 0xFF


def mulaw_to_pcm16(mulaw_bytes: bytes) -> bytes:
    out = bytearray(len(mulaw_bytes) * 2)
    for idx, b in enumerate(mulaw_bytes):
        struct.pack_into("<h", out, idx * 2, _MULAW_DECODE[b])
    return bytes(out)


def pcm16_to_mulaw(pcm_bytes: bytes) -> bytes:
    n = len(pcm_bytes) // 2
    out = bytearray(n)
    for i in range(n):
        (sample,) = struct.unpack_from("<h", pcm_bytes, i * 2)
        out[i] = _encode_mulaw_sample(sample)
    return bytes(out)


def upsample_8k_to_16k_pcm16(pcm8: bytes) -> bytes:
    n = len(pcm8) // 2
    if n == 0:
        return b""
    samples = struct.unpack(f"<{n}h", pcm8[: n * 2])
    out = bytearray(n * 4)
    for i in range(n):
        cur = samples[i]
        nxt = samples[i + 1] if i + 1 < n else cur
        struct.pack_into("<h", out, i * 4, cur)
        struct.pack_into("<h", out, i * 4 + 2, (cur + nxt) // 2)
    return bytes(out)


def downsample_16k_to_8k_pcm16(pcm16: bytes) -> bytes:
    n = len(pcm16) // 2
    if n < 2:
        return pcm16
    samples = struct.unpack(f"<{n}h", pcm16[: n * 2])
    out_count = n // 2
    out = bytearray(out_count * 2)
    for i in range(out_count):
        avg = (samples[i * 2] + samples[i * 2 + 1]) // 2
        struct.pack_into("<h", out, i * 2, avg)
    return bytes(out)


def normalize_inbound_audio(raw_bytes: bytes, content_type: str = "audio/x-mulaw") -> bytes:
    """Normalize provider audio payload to linear16 16kHz mono PCM bytes."""
    ct = (content_type or "").lower()
    if "mulaw" in ct or "pcmu" in ct:
        pcm8 = mulaw_to_pcm16(raw_bytes)
        return upsample_8k_to_16k_pcm16(pcm8)
    if "8000" in ct:
        return upsample_8k_to_16k_pcm16(raw_bytes)
    return raw_bytes


def encode_outbound_audio(pcm16_16k: bytes, target_content_type: str = "audio/x-mulaw") -> bytes:
    """Encode linear16 16kHz mono PCM bytes for telephony streaming."""
    ct = (target_content_type or "").lower()
    if "mulaw" in ct or "pcmu" in ct:
        pcm8 = downsample_16k_to_8k_pcm16(pcm16_16k)
        return pcm16_to_mulaw(pcm8)
    if "8000" in ct:
        return downsample_16k_to_8k_pcm16(pcm16_16k)
    return pcm16_16k


def compute_pcm16_rms_normalized(pcm_bytes: bytes) -> float:
    """Compute perceptual RMS normalized 0.0..1.0 for 3D orb visualization (server-side)."""
    n = len(pcm_bytes) // 2
    if n == 0:
        return 0.0
    samples = struct.unpack(f"<{n}h", pcm_bytes[: n * 2])
    sq = sum(s * s for s in samples)
    rms = math.sqrt(sq / n)
    # Typical speech RMS ranges 700..10000 in int16
    return min(1.0, max(0.0, (rms - 120.0) / 7200.0))
