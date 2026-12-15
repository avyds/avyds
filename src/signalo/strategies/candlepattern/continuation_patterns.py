"""Continuation / consolidation pattern detectors (15-30)."""
from __future__ import annotations

from typing import Any, Dict, List, Optional

import numpy as np
import pandas as pd

from .config import DEFAULT_CONFIG, PatternConfig
from .geometry import (
    atr, confirmed_swings, line_fit, line_value, near_equal,
    quadratic_fit, is_u_shape, trend_at,
)
from .pattern_common import make_record


def detect_continuations(df: pd.DataFrame, cfg: PatternConfig = DEFAULT_CONFIG) -> List[Dict[str, Any]]:
    out: List[Dict[str, Any]] = []
    n = len(df)
    if n < 12:
        return out
    highs, lows = confirmed_swings(df, cfg.swing_left, cfg.swing_right)
    av = float(atr(df).iloc[-1])
    last = n - 1
    close = float(df["close"].iloc[-1])
    tol = max(av * cfg.atr_tolerance, abs(close) * cfg.price_tolerance_pct)

    # ------------------------------------------------------------------
    # Triangles, Wedges, Channels, Broadening from recent swings
    # ------------------------------------------------------------------
    hs = highs[-5:] if len(highs) >= 2 else highs
    ls = lows[-5:] if len(lows) >= 2 else lows
    if len(hs) >= 2 and len(ls) >= 2:
        uh = line_fit(hs, [float(df["high"].iloc[h]) for h in hs])
        lh = line_fit(ls, [float(df["low"].iloc[l]) for l in ls])
        if uh and lh:
            start = min(hs[0], ls[0])
            w0 = line_value(uh, start) - line_value(lh, start)
            w1 = line_value(uh, last) - line_value(lh, last)
            if w0 > 0 and w1 > 0:
                converging = w1 < w0 * 0.85
                diverging = w1 > w0 * 1.20
                parallel = abs(uh["slope"] - lh["slope"]) < max(av * 0.05, abs(close) * 0.0008)
                uflat = abs(uh["slope"]) < av * 0.03
                lflat = abs(lh["slope"]) < av * 0.03
                lines = [
                    {"type": "upper", "start_index": hs[0], "end_index": last,
                     "start_price": line_value(uh, hs[0]), "end_price": line_value(uh, last)},
                    {"type": "lower", "start_index": ls[0], "end_index": last,
                     "start_price": line_value(lh, ls[0]), "end_price": line_value(lh, last)},
                ]
                points = [("swing_high", h, float(df["high"].iloc[h])) for h in hs] + \
                         [("swing_low", l, float(df["low"].iloc[l])) for l in ls]
                common = {
                    "upper_slope": uh["slope"], "lower_slope": lh["slope"],
                    "width_start": w0, "width_end": w1,
                    "upper_fit_rmse": uh["rmse"], "lower_fit_rmse": lh["rmse"],
                }
                top = line_value(uh, last)
                bottom = line_value(lh, last)
                bull_brk = close > top + tol * 0.5
                bear_brk = close < bottom - tol * 0.5

                def _emit(pid, direction, status, score):
                    out.append(make_record(
                        df, pid, start, last, direction, status,
                        top if direction == "bullish" else bottom,
                        bottom if direction == "bullish" else top,
                        points, lines, common, score,
                        last if status == "confirmed" else None, last, cfg,
                    ))

                if converging and uh["slope"] < 0 < lh["slope"]:
                    status = "confirmed" if (bull_brk or bear_brk) else "forming"
                    direction = "bullish" if bull_brk else ("bearish" if bear_brk else "neutral")
                    _emit("symmetrical_triangle", direction, status, 0.74 if status == "confirmed" else 0.66)
                elif converging and uflat and lh["slope"] > 0:
                    status = "confirmed" if bull_brk else "forming"
                    _emit("ascending_triangle", "bullish", status, 0.76 if status == "confirmed" else 0.68)
                elif converging and lflat and uh["slope"] < 0:
                    status = "confirmed" if bear_brk else "forming"
                    _emit("descending_triangle", "bearish", status, 0.76 if status == "confirmed" else 0.68)
                elif converging and uh["slope"] > 0 and lh["slope"] > 0 and lh["slope"] > uh["slope"]:
                    status = "confirmed" if bear_brk else "forming"
                    _emit("rising_wedge", "bearish", status, 0.72 if status == "confirmed" else 0.65)
                elif converging and uh["slope"] < 0 and lh["slope"] < 0 and uh["slope"] > lh["slope"]:
                    status = "confirmed" if bull_brk else "forming"
                    _emit("falling_wedge", "bullish", status, 0.72 if status == "confirmed" else 0.65)
                elif diverging:
                    _emit("broadening_wedge", "neutral", "forming", 0.65)
                elif parallel and uh["slope"] > av * 0.03:
                    status = "confirmed" if (bull_brk or bear_brk) else "forming"
                    direction = "bullish" if bull_brk else ("bearish" if bear_brk else "bullish")
                    _emit("ascending_channel", direction, status, 0.70)
                elif parallel and uh["slope"] < -av * 0.03:
                    status = "confirmed" if (bull_brk or bear_brk) else "forming"
                    direction = "bearish" if bear_brk else ("bullish" if bull_brk else "bearish")
                    _emit("descending_channel", direction, status, 0.70)
                elif parallel and uflat and lflat:
                    status = "confirmed" if (bull_brk or bear_brk) else "forming"
                    direction = "bullish" if bull_brk else ("bearish" if bear_brk else "neutral")
                    _emit("horizontal_channel", direction, status, 0.68)
                    _emit("rectangle", direction, status, 0.68)

    # ------------------------------------------------------------------
    # Flags & Pennants
    # ------------------------------------------------------------------
    z = df["close"].to_numpy(float)
    for pole_len in range(5, min(25, n // 2)):
        for corr_len in range(3, min(15, n - pole_len - 1)):
            a = n - pole_len - corr_len - 1
            if a < 0:
                continue
            split = a + pole_len
            corr_end = split + corr_len
            if corr_end >= n:
                continue
            pole = z[split] - z[a]
            if abs(pole) < 2.0 * av:
                continue
            direction = "bullish" if pole > 0 else "bearish"
            # correction should be smaller than pole
            corr_range = float(np.max(z[split:corr_end + 1]) - np.min(z[split:corr_end + 1]))
            if corr_range > abs(pole) * 0.75:
                continue
            # slope of correction
            corr_x = np.arange(corr_len + 1)
            corr_slope = float(np.polyfit(corr_x, z[split:corr_end + 1], 1)[0])
            # for bull flag, correction should be flat-to-down; bear flag flat-to-up
            if direction == "bullish" and corr_slope > av * 0.08:
                continue
            if direction == "bearish" and corr_slope < -av * 0.08:
                continue
            # geometry of upper/lower bounds of correction
            upper = float(np.max(df["high"].iloc[split:corr_end + 1]))
            lower = float(np.min(df["low"].iloc[split:corr_end + 1]))
            # pennant if converging
            uh_seg = line_fit(list(range(split, corr_end + 1)),
                              [float(df["high"].iloc[j]) for j in range(split, corr_end + 1)])
            lh_seg = line_fit(list(range(split, corr_end + 1)),
                              [float(df["low"].iloc[j]) for j in range(split, corr_end + 1)])
            pennant = False
            if uh_seg and lh_seg:
                w_s = line_value(uh_seg, split) - line_value(lh_seg, split)
                w_e = line_value(uh_seg, corr_end) - line_value(lh_seg, corr_end)
                if w_s > 0 and w_e < w_s * 0.75:
                    pennant = True
            # breakout
            confirm_idx = None
            pattern_end = corr_end
            for bi in range(corr_end, min(last + 1, corr_end + 5)):
                cbi = float(df["close"].iloc[bi])
                if direction == "bullish" and cbi > upper + tol * 0.3:
                    confirm_idx = bi
                    pattern_end = bi
                    break
                if direction == "bearish" and cbi < lower - tol * 0.3:
                    confirm_idx = bi
                    pattern_end = bi
                    break
            status = "confirmed" if confirm_idx is not None else "forming"
            # only keep if still near the action window
            if last - pattern_end > 6:
                continue
            pid = ("bullish_pennant" if direction == "bullish" else "bearish_pennant") if pennant else \
                  ("bull_flag" if direction == "bullish" else "bear_flag")
            points = [
                ("pole_start", a, float(z[a])),
                ("pole_end", split, float(z[split])),
                ("flag_high", int(df["high"].iloc[split:corr_end + 1].idxmax()) if hasattr(df["high"].iloc[split:corr_end + 1], "idxmax") else split,
                 upper),
                ("flag_low", split, lower),
            ]
            lines = [
                {"type": "upper", "start_index": split, "end_index": corr_end,
                 "start_price": upper, "end_price": upper},
                {"type": "lower", "start_index": split, "end_index": corr_end,
                 "start_price": lower, "end_price": lower},
            ]
            evidence = {
                "pole_atr": abs(pole) / av,
                "correction_to_pole": corr_range / max(abs(pole), 1e-12),
                "correction_slope": corr_slope,
                "pennant_geometry": pennant,
                "breakout_close": float(df["close"].iloc[confirm_idx]) if confirm_idx is not None else None,
            }
            score = 0.80 if status == "confirmed" else (0.72 if pennant else 0.68)
            out.append(make_record(
                df, pid, a, pattern_end, direction, status,
                upper if direction == "bullish" else lower,
                lower if direction == "bullish" else upper,
                points, lines, evidence, score, confirm_idx, pattern_end, cfg,
            ))
            break  # one good flag per direction is enough for this pass
        else:
            continue
        break

    # ------------------------------------------------------------------
    # Cup and Handle
    # ------------------------------------------------------------------
    if n >= 40:
        z = df["close"].to_numpy(float)
        for w in (min(80, n), min(60, n), min(50, n)):
            start = n - w
            found = False
            for handle_len in range(3, min(12, n - 30) + 1):
                for offset in range(0, 4):
                    breakout_idx = n - 1 - offset
                    if breakout_idx < 30:
                        continue
                    handle_start = breakout_idx - handle_len
                    cup_start, cup_end = start, handle_start - 1
                    if cup_end - cup_start < 20:
                        continue
                    cup_z = z[cup_start:cup_end + 1]
                    fit = quadratic_fit(list(range(cup_start, cup_end + 1)), cup_z)
                    if not is_u_shape(fit, av):
                        continue
                    left_lip = float(cup_z[0])
                    right_lip = float(cup_z[-1])
                    if abs(left_lip - right_lip) > max(2 * tol, av * 1.5):
                        continue
                    bottom_idx = int(np.clip(fit["vertex_x"], cup_start, cup_end))
                    bottom_p = float(df["low"].iloc[bottom_idx])
                    depth = max(left_lip, right_lip) - bottom_p
                    if depth < 2 * av:
                        continue
                    handle_z = z[handle_start:breakout_idx]
                    if len(handle_z) < 2:
                        continue
                    handle_depth = float(np.max(handle_z) - np.min(handle_z))
                    if handle_depth > depth * 0.55:
                        continue
                    # breakout above lip
                    lip = max(left_lip, right_lip)
                    brk = float(z[breakout_idx]) > lip + tol * 0.3
                    if not brk:
                        continue
                    evidence = {
                        "all_components_complete": True,
                        "breakout_close_confirmed": True,
                        "handle_depth_ratio": handle_depth / max(depth, 1e-12),
                        "cup_depth_atr": depth / av,
                        "fit_a": fit["a"],
                        "rmse": fit["rmse"],
                    }
                    out.append(make_record(
                        df, "cup_and_handle", cup_start, breakout_idx, "bullish", "confirmed",
                        lip, bottom_p,
                        [("left_lip", cup_start, left_lip), ("bottom", bottom_idx, bottom_p),
                         ("right_lip", cup_end, right_lip), ("handle_start", handle_start, float(z[handle_start])),
                         ("breakout", breakout_idx, float(z[breakout_idx]))],
                        [{"type": "rim", "start_index": cup_start, "end_index": cup_end,
                          "start_price": left_lip, "end_price": right_lip}],
                        evidence, 0.82, breakout_idx, breakout_idx, cfg,
                    ))
                    found = True
                    break
                if found:
                    break
            if found:
                break

    # ------------------------------------------------------------------
    # Measured Move (simple two-leg)
    # ------------------------------------------------------------------
    if len(highs) >= 2 and len(lows) >= 2:
        # look for impulse - correction - impulse
        for i in range(len(highs) - 1):
            h1, h2 = highs[i], highs[i + 1]
            intervening = [l for l in lows if h1 < l < h2]
            if not intervening:
                continue
            mid = intervening[0]
            leg1 = float(df["high"].iloc[h1]) - float(df["low"].iloc[mid])  # simplistic
            # better: find prior low
            prior_lows = [l for l in lows if l < h1]
            if not prior_lows:
                continue
            start_l = prior_lows[-1]
            leg1 = float(df["high"].iloc[h1]) - float(df["low"].iloc[start_l])
            leg2 = float(df["high"].iloc[h2]) - float(df["low"].iloc[mid])
            if leg1 < 2 * av or leg2 < av:
                continue
            ratio = leg2 / leg1
            if 0.6 <= ratio <= 1.5:
                out.append(make_record(
                    df, "measured_move", start_l, h2, "bullish", "forming",
                    float(df["high"].iloc[h2]), float(df["low"].iloc[mid]),
                    [("leg1_start", start_l, float(df["low"].iloc[start_l])),
                     ("leg1_end", h1, float(df["high"].iloc[h1])),
                     ("correction", mid, float(df["low"].iloc[mid])),
                     ("leg2_end", h2, float(df["high"].iloc[h2]))],
                    [], {"leg1_atr": leg1 / av, "leg2_atr": leg2 / av, "ratio": ratio}, 0.68, None, h2, cfg,
                ))
                break

    return out
