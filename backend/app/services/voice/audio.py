"""16-bit mono PCM resampling for phone audio (pure Python, no extra packages)."""

import array
import math
import operator
import sys


def _lowpass(num_taps: int, cutoff: float) -> list[float]:
    """Windowed-sinc (Hamming) low-pass filter. `cutoff` is a fraction of the sample rate (0-0.5)."""
    m = num_taps - 1
    taps = []
    for n in range(num_taps):
        x = n - m / 2
        s = 2 * cutoff if x == 0 else math.sin(2 * math.pi * cutoff * x) / (math.pi * x)
        taps.append(s * (0.54 - 0.46 * math.cos(2 * math.pi * n / m)))
    total = sum(taps)
    return [t / total for t in taps]


def _samples(pcm: bytes) -> array.array:
    a = array.array("h")
    a.frombytes(pcm[: len(pcm) - len(pcm) % 2])
    if sys.byteorder != "little":
        a.byteswap()
    return a


def _bytes(a: array.array) -> bytes:
    if sys.byteorder != "little":
        a.byteswap()
    return a.tobytes()


class Resampler:
    """Streaming resampler: anti-alias low-pass when going down, then linear interpolation.

    State carries over between chunks, so consecutive chunks join without clicks.
    """

    def __init__(self, src_rate: int, dst_rate: int, num_taps: int = 23):
        self.src = src_rate
        self.dst = dst_rate
        self.step = src_rate / dst_rate
        self.taps = _lowpass(num_taps, 0.45 * dst_rate / src_rate) if dst_rate < src_rate else [1.0]
        self.width = len(self.taps)
        self.buf: list[int] = [0] * (self.width - 1)  # raw input, with filter history
        self.pos = 0.0  # next output position, in filtered samples from buf[0]

    def _filtered(self, i: int) -> float:
        if self.width == 1:
            return float(self.buf[i])
        return sum(map(operator.mul, self.taps, self.buf[i : i + self.width]))

    def process(self, pcm: bytes) -> bytes:
        if self.src == self.dst or not pcm:
            return pcm
        self.buf.extend(_samples(pcm))
        last = len(self.buf) - self.width  # last index with a full filter window
        out = array.array("h")
        p = self.pos
        while p + 1 <= last:
            i = int(p)
            frac = p - i
            v = self._filtered(i)
            if frac:
                v += (self._filtered(i + 1) - v) * frac
            out.append(-32768 if v < -32768 else 32767 if v > 32767 else int(round(v)))
            p += self.step
        consumed = int(p)
        if consumed:
            del self.buf[:consumed]
            p -= consumed
        self.pos = p
        return _bytes(out)
