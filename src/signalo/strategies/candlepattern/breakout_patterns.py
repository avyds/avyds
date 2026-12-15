"""Breakout, retest, trap and gap pattern detectors (31-37)."""
from __future__ import annotations

from typing import Any, Dict, List, Optional

import numpy as np
import pandas as pd

from .config import DEFAULT_CONFIG, PatternConfig
from .geometry import atr, confirmed_swings, near_equal
from .pattern_common import make_record


def _find_level(df: pd.DataFrame, highs: List[int], lows: List[int], kind: str, av: float, tol: float):
    """Return a simple horizontal level from recent swings."""
    if kind == "resistance" and len(highs) >= 2:
        prices = [float(df["high"].iloc[h]) for h in highs[-4:]]
        level = float(np.median(prices))
        touches = sum(1 for p in prices if abs(p - level) <= tol)
        if touches >= 2:
            return level, highs[-4:]
    if kind == "support" and len(lows) >= 2:
        prices = [float(df["low"].iloc[l]) for l in lows[-4:]]
        level = float(np.median(prices))
        touches = sum(1 for p in prices if abs(p - level) <= tol)
        if touches >= 2:
            return level, lows[-4:]
    return None, []


def detect_breakouts(df: pd.DataFrame, cfg: PatternConfig = DEFAULT_CONFIG) -> List[Dict[str, Any]]:
    out: List[Dict[str, Any]] = []
    n = len(df)
    if n < 5:
        return out
    highs, lows = confirmed_swings(df, cfg.swing_left, cfg.swing_right)
    av = float(atr(df).iloc[-1])
    last = n - 1
    close = float(df["close"].iloc[-1])
    tol = max(av * cfg.atr_tolerance, abs(close) * cfg.price_tolerance_pct)
    break_tol = max(av * cfg.breakout_atr, abs(close) * 0.003)

    # Resistance breakout
    res, res_idxs = _find_level(df, highs, lows, "resistance", av, tol)
    if res is not None:
        # find first close above
        for bi in range(max(res_idxs[-1] + 1, n - 15), n):
            if float(df["close"].iloc[bi]) > res + break_tol:
                # check for retest afterwards
                retest_idx = None
                for ri in range(bi + 1, min(n, bi + cfg.max_retest_bars + 1)):
                    if abs(float(df["low"].iloc[ri]) - res) <= break_tol * 1.5:
                        retest_idx = ri
                        break
                # false breakout?
                false = False
                for fi in range(bi + 1, min(n, bi + 6)):
                    if float(df["close"].iloc[fi]) < res - break_tol * 0.5:
                        false = True
                        break
                if false:
                    out.append(make_record(
                        df, "false_breakout", res_idxs[0], fi, "bearish", "confirmed",
                        res, res + av,
                        [("level", res_idxs[-1], res), ("break", bi, float(df["close"].iloc[bi])),
                         ("return", fi, float(df["close"].iloc[fi]))],
                        [{"type": "level", "start_index": res_idxs[0], "end_index": fi,
                          "start_price": res, "end_price": res}],
                        {"direction_initial": "bullish", "failure_after_breakout": True}, 0.75, fi, fi, cfg,
                    ))
                    out.append(make_record(
                        df, "bull_trap", res_idxs[0], fi, "bearish", "confirmed",
                        res, res + av,
                        [("resistance", res_idxs[-1], res), ("trap_high", bi, float(df["high"].iloc[bi])),
                         ("return", fi, float(df["close"].iloc[fi]))],
                        [], {"failure_after_breakout": True}, 0.74, fi, fi, cfg,
                    ))
                else:
                    status = "confirmed"
                    end_idx = retest_idx if retest_idx is not None else bi
                    pid = "breakout_and_retest" if retest_idx is not None else "breakout"
                    out.append(make_record(
                        df, pid, res_idxs[0], end_idx, "bullish", status,
                        res, res - av,
                        [("level", res_idxs[-1], res), ("break", bi, float(df["close"].iloc[bi]))]
                        + ([("retest", retest_idx, float(df["low"].iloc[retest_idx]))] if retest_idx else []),
                        [{"type": "level", "start_index": res_idxs[0], "end_index": end_idx,
                          "start_price": res, "end_price": res}],
                        {"retest_observed": retest_idx is not None, "break_distance_atr": (float(df["close"].iloc[bi]) - res) / av},
                        0.78 if retest_idx else 0.72, bi, end_idx, cfg,
                    ))
                break

    # Support breakdown
    sup, sup_idxs = _find_level(df, highs, lows, "support", av, tol)
    if sup is not None:
        for bi in range(max(sup_idxs[-1] + 1, n - 15), n):
            if float(df["close"].iloc[bi]) < sup - break_tol:
                retest_idx = None
                for ri in range(bi + 1, min(n, bi + cfg.max_retest_bars + 1)):
                    if abs(float(df["high"].iloc[ri]) - sup) <= break_tol * 1.5:
                        retest_idx = ri
                        break
                false = False
                for fi in range(bi + 1, min(n, bi + 6)):
                    if float(df["close"].iloc[fi]) > sup + break_tol * 0.5:
                        false = True
                        break
                if false:
                    out.append(make_record(
                        df, "false_breakout", sup_idxs[0], fi, "bullish", "confirmed",
                        sup, sup - av,
                        [("level", sup_idxs[-1], sup), ("break", bi, float(df["close"].iloc[bi])),
                         ("return", fi, float(df["close"].iloc[fi]))],
                        [{"type": "level", "start_index": sup_idxs[0], "end_index": fi,
                          "start_price": sup, "end_price": sup}],
                        {"direction_initial": "bearish", "failure_after_breakout": True}, 0.75, fi, fi, cfg,
                    ))
                    out.append(make_record(
                        df, "bear_trap", sup_idxs[0], fi, "bullish", "confirmed",
                        sup, sup - av,
                        [("support", sup_idxs[-1], sup), ("trap_low", bi, float(df["low"].iloc[bi])),
                         ("return", fi, float(df["close"].iloc[fi]))],
                        [], {"failure_after_breakout": True}, 0.74, fi, fi, cfg,
                    ))
                else:
                    end_idx = retest_idx if retest_idx is not None else bi
                    pid = "breakout_and_retest" if retest_idx is not None else "breakout"
                    out.append(make_record(
                        df, pid, sup_idxs[0], end_idx, "bearish", "confirmed",
                        sup, sup + av,
                        [("level", sup_idxs[-1], sup), ("break", bi, float(df["close"].iloc[bi]))]
                        + ([("retest", retest_idx, float(df["high"].iloc[retest_idx]))] if retest_idx else []),
                        [{"type": "level", "start_index": sup_idxs[0], "end_index": end_idx,
                          "start_price": sup, "end_price": sup}],
                        {"retest_observed": retest_idx is not None}, 0.78 if retest_idx else 0.72, bi, end_idx, cfg,
                    ))
                break

    # Gaps
    for i in range(1, n):
        prev_h = float(df["high"].iloc[i - 1])
        prev_l = float(df["low"].iloc[i - 1])
        cur_h = float(df["high"].iloc[i])
        cur_l = float(df["low"].iloc[i])
        gap_up = cur_l > prev_h * (1 + cfg.gap_min_pct)
        gap_down = cur_h < prev_l * (1 - cfg.gap_min_pct)
        if gap_up or gap_down:
            gap_size = (cur_l - prev_h) if gap_up else (prev_l - cur_h)
            gap_type = "common"
            # simple classification
            prior_trend = "up" if float(df["close"].iloc[i - 1]) > float(df["close"].iloc[max(0, i - 8)]) else "down"
            if abs(gap_size) > av * 1.5:
                if (gap_up and prior_trend == "down") or (gap_down and prior_trend == "up"):
                    gap_type = "breakaway"
                elif (gap_up and prior_trend == "up") or (gap_down and prior_trend == "down"):
                    gap_type = "runaway"
            out.append(make_record(
                df, "gap_patterns", i - 1, i, "bullish" if gap_up else "bearish", "confirmed",
                float(df["close"].iloc[i]), None,
                [("prev", i - 1, float(df["close"].iloc[i - 1])), ("gap", i, float(df["close"].iloc[i]))],
                [], {"gap_type": gap_type, "gap_size": gap_size, "gap_atr": gap_size / av}, 0.70, i, i, cfg,
            ))

    # Island Reversal (rare – require two opposite gaps with body in between)
    for i in range(3, n - 1):
        # gap into island at i-2 / i-1 area, gap out at i
        prev_h = float(df["high"].iloc[i - 3])
        island_l = float(df["low"].iloc[i - 2])
        island_h = float(df["high"].iloc[i - 1])
        next_l = float(df["low"].iloc[i])
        # upward island then gap down, or reverse
        gap_in_up = island_l > prev_h * (1 + cfg.gap_min_pct)
        gap_out_down = next_l < island_h * (1 - cfg.gap_min_pct)  # simplified
        if gap_in_up and float(df["high"].iloc[i]) < island_l:
            out.append(make_record(
                df, "island_reversal", i - 3, i, "bearish", "confirmed",
                float(df["close"].iloc[i]), island_h,
                [("gap_in", i - 2, island_l), ("island", i - 1, island_h), ("gap_out", i, float(df["close"].iloc[i]))],
                [], {"island_bars": 2}, 0.72, i, i, cfg,
            ))
            break

    return out
