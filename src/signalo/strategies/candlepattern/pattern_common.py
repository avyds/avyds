"""Shared pattern record builder used by all detector modules."""
from __future__ import annotations

from typing import Any, Dict, List, Optional, Sequence, Tuple

import numpy as np
import pandas as pd

from .config import DEFAULT_CONFIG, PatternConfig
from .pattern_registry import PATTERN_BY_ID


def make_record(
    df: pd.DataFrame,
    pid: str,
    start_index: int,
    end_index: int,
    direction: str,
    status: str,
    trigger: Optional[float],
    invalidation: Optional[float],
    points: Sequence[Tuple[str, int, float]],
    lines: List[Dict[str, Any]],
    evidence: Dict[str, Any],
    score: float = 0.65,
    confirm_index: Optional[int] = None,
    detected_at: Optional[int] = None,
    cfg: PatternConfig = DEFAULT_CONFIG,
) -> Dict[str, Any]:
    n = len(df)
    a = max(0, int(start_index))
    b = min(n - 1, int(end_index))
    if detected_at is None:
        detected_at = n - 1
    key_points = []
    for name, idx, price in points:
        # Geometric detectors may project a point one bar beyond a live frame.
        # Clamp it consistently with the enclosing pattern range before using
        # positional indexing for the JSON record.
        idx = min(max(0, int(idx)), max(0, n - 1))
        conf_at = min(idx + cfg.swing_right, n - 1)
        key_points.append(
            {
                "name": name,
                "index": idx,
                "time": str(df["open_time"].iloc[idx]) if "open_time" in df.columns else None,
                "confirmed_at_time": str(df["open_time"].iloc[conf_at]) if "open_time" in df.columns else None,
                "price": float(price),
            }
        )
    conf_time = None
    if confirm_index is not None:
        confirm_index = min(max(0, int(confirm_index)), n - 1)
        if "close_time" in df.columns:
            conf_time = str(df["close_time"].iloc[confirm_index])
        elif "open_time" in df.columns:
            conf_time = str(df["open_time"].iloc[confirm_index])

    meta = PATTERN_BY_ID.get(pid, {"pattern_id": pid, "pattern_name": pid, "pattern_category": "unknown"})
    return {
        **meta,
        "direction": direction,
        "status": status,
        "start_index": a,
        "end_index": b,
        "start_time": str(df["open_time"].iloc[a]) if "open_time" in df.columns else None,
        "end_time": str(df["open_time"].iloc[b]) if "open_time" in df.columns else None,
        "confirmation_time": conf_time,
        "detected_at_index": int(detected_at),
        "confirmed_at_index": int(confirm_index) if confirm_index is not None else None,
        "key_points": key_points,
        "boundary_lines": lines,
        "trigger_price": float(trigger) if trigger is not None else None,
        "invalidation_price": float(invalidation) if invalidation is not None else None,
        "confidence_score": float(np.clip(score, 0.0, 1.0)),
        "evidence": evidence,
        "detection_parameters": {
            "swing_left": cfg.swing_left,
            "swing_right": cfg.swing_right,
            "price_tolerance_pct": cfg.price_tolerance_pct,
            "atr_tolerance": cfg.atr_tolerance,
        },
    }
