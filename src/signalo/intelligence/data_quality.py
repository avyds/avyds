from dataclasses import dataclass, asdict
from typing import Any, Dict
import numpy as np
import pandas as pd

@dataclass
class QualityReport:
    score: float
    checks: Dict[str, bool]
    warnings: list[str]
    def to_dict(self): return asdict(self)

def assess_data_quality(df: pd.DataFrame, timeframe_minutes: int | None = None) -> QualityReport:
    checks = {"nonempty": len(df) > 0, "required_columns": set(["open_time","open","high","low","close"]).issubset(df.columns), "timestamp_order": True, "duplicates": True, "bad_ohlc": True, "future_timestamps": True, "missing_values": True}
    warnings=[]
    if not len(df): return QualityReport(0.0, checks, ["EMPTY_DATA"])
    if "open_time" in df: 
        ts=pd.to_datetime(df.open_time, utc=True, errors="coerce"); checks["timestamp_order"]=bool(ts.notna().all() and ts.is_monotonic_increasing); checks["future_timestamps"]=bool(ts.notna().all() and (ts <= pd.Timestamp.now(tz="UTC")).all())
    checks["duplicates"] = not df.duplicated(subset=["open_time"] if "open_time" in df else None).any()
    if set(["open","high","low","close"]).issubset(df.columns): checks["bad_ohlc"] = bool((df.high >= df.low).all() and (df.high >= df[["open","close"]].max(axis=1)).all() and (df.low <= df[["open","close"]].min(axis=1)).all())
    checks["missing_values"] = not bool(df.isna().any().any())
    for key,val in checks.items():
        if not val: warnings.append(key.upper())
    score=float(np.mean(list(checks.values())))
    return QualityReport(score, checks, warnings)
