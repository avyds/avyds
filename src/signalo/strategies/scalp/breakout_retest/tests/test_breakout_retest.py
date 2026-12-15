from __future__ import annotations
from pathlib import Path
import numpy as np, pandas as pd
from signalo.strategies.scalp.breakout_retest.detector import detect_breakout_retest
from signalo.strategies.scalp.common.models import SignalType, DetectionStatus

def _make_df(n=120, seed=42):
    rng = np.random.default_rng(seed)
    t0 = pd.Timestamp("2024-01-01", tz="UTC")
    times = [t0 + pd.Timedelta(minutes=5 * i) for i in range(n)]
    price = 100.0; rows = []
    for i in range(n):
        if i < 40:
            o = price + rng.uniform(-0.3, 0.3); h = o + rng.uniform(0.1, 0.5); l = o - rng.uniform(0.1, 0.5); c = rng.uniform(l, h); price = c
        elif i < 45:
            o = price; c = price + 1.5; h = c + 0.2; l = o - 0.1; price = c
        elif i < 50:
            o = price; l = 100.8; h = price + 0.3; c = price + 0.2; price = c
        else:
            o = price; c = price + rng.uniform(-0.2, 0.4); h = max(o, c) + rng.uniform(0.05, 0.3); l = min(o, c) - rng.uniform(0.05, 0.3); price = c
        rows.append({"open_time": times[i], "open": o, "high": h, "low": l, "close": c, "volume": rng.uniform(100, 500)})
    return pd.DataFrame(rows)

def test_runs_without_error():
    sig = detect_breakout_retest(_make_df())
    assert sig is not None
    assert sig.signal in (SignalType.LONG, SignalType.SHORT, SignalType.WAIT, SignalType.NO_SIGNAL)

def test_insufficient_data():
    sig = detect_breakout_retest(_make_df(n=20))
    assert sig.status == DetectionStatus.NO_SIGNAL

if __name__ == "__main__":
    test_runs_without_error(); test_insufficient_data(); print("breakout_retest tests OK")
