from __future__ import annotations
import numpy as np

def geometric_confidence(evidence: dict, base: float = .55) -> float:
    """A bounded geometry/evidence quality score; never a success probability."""
    score=float(base)
    for key,weight in (("breakout_close",.10),("neckline",.06),("upper_fit_rmse",-.04),("lower_fit_rmse",-.04),("head_clearance",.08),("retest_observed",.08),("failure_after_breakout",.08),("fit_quality",.12)):
        value=evidence.get(key)
        if isinstance(value,(int,float)) and np.isfinite(value): score += weight*(float(value) if weight>0 else min(1,float(value)))
        elif value is True and weight>0: score += weight
    return float(np.clip(score,0,1))
