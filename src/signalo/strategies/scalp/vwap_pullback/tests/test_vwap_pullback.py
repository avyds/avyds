from __future__ import annotations
from pathlib import Path
import numpy as np, pandas as pd
from signalo.strategies.scalp.vwap_pullback.detector import detect_vwap_pullback
from signalo.strategies.scalp.common.models import DetectionStatus

def _make(n=80, seed=7):
    rng = np.random.default_rng(seed)
    t0 = pd.Timestamp("2024-06-01", tz="UTC")
    times = [t0 + pd.Timedelta(minutes=5 * i) for i in range(n)]
    price = 50.0; rows = []
    for i in range(n):
        drift = 0.15 if i < n - 8 else -0.25
        o = price; c = price + drift + rng.uniform(-0.05, 0.05)
        h = max(o, c) + rng.uniform(0.02, 0.1); l = min(o, c) - rng.uniform(0.02, 0.1)
        price = c
        rows.append({"open_time": times[i], "open": o, "high": h, "low": l, "close": c, "volume": rng.uniform(200, 800)})
    rows[-1]["close"] = rows[-1]["low"] + (rows[-1]["high"] - rows[-1]["low"]) * 0.8
    rows[-1]["open"] = rows[-1]["low"] + 0.05
    return pd.DataFrame(rows)

def test_runs():
    assert detect_vwap_pullback(_make()) is not None

def test_zero_volume():
    df = _make(); df["volume"] = 0.0
    sig = detect_vwap_pullback(df)
    assert sig.status in (DetectionStatus.NO_SIGNAL, DetectionStatus.WAITING, DetectionStatus.VALID)

if __name__ == "__main__":
    test_runs(); test_zero_volume(); print("vwap_pullback tests OK")
