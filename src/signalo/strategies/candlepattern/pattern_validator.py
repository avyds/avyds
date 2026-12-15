"""Filter, de-duplicate and apply action-window rules to raw pattern detections."""
from __future__ import annotations

from collections import defaultdict
from typing import Any, Dict, List

from .config import DEFAULT_CONFIG, PatternConfig

# Patterns that are more specific and should suppress overlapping generic ones
SPECIFICITY = {
    "bullish_engulfing": 3, "bearish_engulfing": 3,
    "morning_star": 3, "evening_star": 3,
    "three_white_soldiers": 3, "three_black_crows": 3,
    "dragonfly_doji": 2, "gravestone_doji": 2,
    "hammer": 2, "hanging_man": 2, "inverted_hammer": 2, "shooting_star": 2,
    "doji": 1, "spinning_top": 1,
    "bull_flag": 2, "bear_flag": 2, "bullish_pennant": 2, "bearish_pennant": 2,
    "cup_and_handle": 3, "inverse_cup_and_handle": 3,
    "head_and_shoulders_top": 3, "inverse_head_and_shoulders": 3,
    "breakout_and_retest": 2, "false_breakout": 2, "bull_trap": 2, "bear_trap": 2,
    "breakout": 1,
}

# Minimum geometric confidence to keep a pattern
MIN_SCORE = {
    "bump_and_run_reversal": 0.68,
    "broadening_formation": 0.62,
    "broadening_top": 0.62,
    "broadening_wedge": 0.62,
    "measured_move": 0.62,
}


def _overlap(a: Dict, b: Dict) -> bool:
    return not (a["end_index"] < b["start_index"] or b["end_index"] < a["start_index"])


def select_patterns(
    candidates: List[Dict[str, Any]],
    last_index: int | None = None,
    cfg: PatternConfig = DEFAULT_CONFIG,
    action_window: int = 5,
) -> List[Dict[str, Any]]:
    """Apply quality filters, action window and specificity-based de-duplication."""
    if not candidates:
        return []
    if last_index is None:
        last_index = max(p.get("end_index", 0) for p in candidates)

    kept: List[Dict[str, Any]] = []
    for p in candidates:
        score = float(p.get("confidence_score", 0))
        pid = p.get("pattern_id", "")
        min_s = MIN_SCORE.get(pid, 0.55)
        if score < min_s:
            continue
        # Action window: patterns whose end is more than action_window bars ago → expired
        end = int(p.get("end_index", 0))
        age = last_index - end
        status = p.get("status", "forming")
        if age > action_window and status in ("forming", "confirmed"):
            p = {**p, "status": "expired"}
        # Keep expired for JSON transparency but they won't be drawn
        kept.append(p)

    # Specificity: within overlapping same-category candlestick groups keep higher specificity
    by_span: Dict[tuple, List[Dict]] = defaultdict(list)
    for p in kept:
        key = (p.get("pattern_category"), p.get("start_index"), p.get("end_index"))
        by_span[key].append(p)

    final: List[Dict[str, Any]] = []
    seen_ids_at_span = set()
    for key, group in by_span.items():
        if len(group) == 1:
            final.append(group[0])
            continue
        # sort by specificity then score
        group.sort(key=lambda x: (SPECIFICITY.get(x["pattern_id"], 0), x.get("confidence_score", 0)), reverse=True)
        best = group[0]
        final.append(best)
        # also keep non-overlapping different patterns
        for other in group[1:]:
            if other["pattern_id"] != best["pattern_id"] and not _overlap(best, other):
                final.append(other)

    # stable order
    final.sort(key=lambda p: (p.get("start_index", 0), p.get("pattern_id", "")))
    return final
