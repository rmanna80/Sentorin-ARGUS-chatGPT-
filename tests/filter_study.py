"""Offline, deterministic comparison. Never runs in the participant path."""

from time import perf_counter
import numpy as np
import pywt
from scipy.signal import find_peaks

fs = 100
t = np.arange(800) / fs
truth = np.sin(2 * np.pi * 1.25 * t)
motion = np.sin(2 * np.pi * 2.1 * t)
raw = truth + 0.5 * motion + np.random.default_rng(19).normal(0, 0.15, t.size)


def adaptive():
    # Normalized LMS with acceleration as a single reference.
    weight = np.zeros(8)
    result = raw.copy()
    for i in range(8, len(t)):
        x = motion[i - 8 : i]
        result[i] -= weight @ x
        weight += 0.05 * result[i] * x / (0.01 + x @ x)
    return result


def wavelet():
    c = pywt.wavedec(raw, "db4", level=3)
    return pywt.waverec(
        [c[0]] + [pywt.threshold(d, 0.35, "soft") for d in c[1:]], "db4"
    )


def kalman():
    result = []
    estimate, variance = 0.0, 1.0
    for v in raw:
        variance += 0.004
        gain = variance / (variance + 0.0225)
        estimate += gain * (v - estimate)
        variance *= 1 - gain
        result.append(estimate)
    return np.array(result)


if __name__ == "__main__":
    for name, f in [
        ("baseline", lambda: raw),
        ("adaptive", adaptive),
        ("wavelet", wavelet),
        ("kalman", kalman),
    ]:
        start = perf_counter()
        for _ in range(50):
            x = f()
        ms = (perf_counter() - start) * 20
        peaks = find_peaks(x, distance=55, prominence=0.55)[0]
        ref = find_peaks(truth)[0]
        errors = [min(abs(peaks - i)) * 10 for i in ref]
        assert np.isfinite(x).all() and len(x) == 800
        print(
            f"{name} | {len(peaks)} peaks | {np.mean(errors):.1f} ms nearest peak MAE | {ms:.3f} ms/window"
        )
