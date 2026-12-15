from __future__ import annotations
from pathlib import Path
import numpy as np, pandas as pd
from signalo.strategies.scalp.support_resistance_rejection.detector import detect_sr_rejection
from signalo.strategies.scalp.common.models import DetectionStatus

def _make(n=100, seed=3):
    rng = np.random.default_rng(seed)
    t0 = pd.Timestamp("2024-03-01", tz="UTC")
    times = [t0 + pd.Timedelta(minutes=5 * i) for i in range(n)]
    support, resistance = 100.0, 105.0; price = 102.0; rows = []
    for i in range(n):
        target = support + rng.uniform(0.2, 1.5) if i % 20 < 10 else resistance - rng.uniform(0.2, 1.5)
        o = price; c = target; h = max(o, c) + rng.uniform(0.05, 0.4); l = min(o, c) - rng.uniform(0.05, 0.4)
        if i % 15 == 0: l = support - 0.1; c = support + 0.5; o = support + 0.2
        if i % 17 == 0: h = resistance + 0.1; c = resistance - 0.5; o = resistance - 0.2
        price = c
        rows.append({"open_time": times[i], "open": o, "high": h, "low": l, "close": c, "volume": rng.uniform(100, 400)})
    rows[-1]["low"] = support - 0.15; rows[-1]["open"] = support + 0.3; rows[-1]["close"] = support + 0.8; rows[-1]["high"] = support + 1.0
    return pd.DataFrame(rows)

def test_runs():
    assert detect_sr_rejection(_make()) is not None

def test_insufficient():
    assert detect_sr_rejection(_make(n=20)).status == DetectionStatus.NO_SIGNAL

if __name__ == "__main__":
    test_runs(); test_insufficient(); print("sr_rejection tests OK")
