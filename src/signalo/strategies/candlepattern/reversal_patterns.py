"""Reversal pattern detectors (1-14)."""
from __future__ import annotations

from typing import Any, Dict, List, Optional, Sequence, Tuple

import numpy as np
import pandas as pd

from .config import DEFAULT_CONFIG, PatternConfig
from .geometry import (
    atr, atr_at, confirmed_swings, line_fit, line_value, near_equal,
    quadratic_fit, is_u_shape, is_inverted_u, trend_at,
)
from .pattern_common import make_record


def detect_reversals(df: pd.DataFrame, cfg: PatternConfig = DEFAULT_CONFIG) -> List[Dict[str, Any]]:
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
    # Head & Shoulders Top / Inverse
    # ------------------------------------------------------------------
    if len(highs) >= 3 and len(lows) >= 2:
        for i in range(len(highs) - 2):
            l_sh, head, r_sh = highs[i], highs[i + 1], highs[i + 2]
            if not (l_sh < head < r_sh):
                continue
            span = r_sh - l_sh
            if span < 6 or span > cfg.max_pattern_bars:
                continue
            p_l = float(df["high"].iloc[l_sh])
            p_h = float(df["high"].iloc[head])
            p_r = float(df["high"].iloc[r_sh])
            if not (p_h > p_l + tol and p_h > p_r + tol):
                continue
            if abs(p_l - p_r) > max(2 * tol, av * 1.2):
                continue  # shoulders too asymmetric
            # neckline troughs
            troughs = [x for x in lows if l_sh < x < r_sh]
            if len(troughs) < 2:
                continue
            t1, t2 = troughs[0], troughs[-1]
            neck_y1 = float(df["low"].iloc[t1])
            neck_y2 = float(df["low"].iloc[t2])
            neck = line_fit([t1, t2], [neck_y1, neck_y2])
            if neck is None:
                continue
            if trend_at(df, l_sh) != "up":
                continue
            # breakout check
            confirm_idx = None
            status = "forming"
            for bi in range(r_sh + 1, min(last + 1, r_sh + 8)):
                if float(df["close"].iloc[bi]) < line_value(neck, bi) - tol * 0.5:
                    confirm_idx = bi
                    status = "confirmed"
                    break
            end_idx = confirm_idx if confirm_idx is not None else r_sh
            head_clear = (p_h - max(p_l, p_r)) / max(av, 1e-9)
            score = 0.78 if status == "confirmed" else 0.68
            if head_clear > 1.0:
                score += 0.05
            out.append(make_record(
                df, "head_and_shoulders_top", l_sh, end_idx, "bearish", status,
                line_value(neck, end_idx), p_h,
                [("left_shoulder", l_sh, p_l), ("head", head, p_h), ("right_shoulder", r_sh, p_r),
                 ("neck_trough_1", t1, neck_y1), ("neck_trough_2", t2, neck_y2)],
                [{"type": "neckline", "start_index": t1, "end_index": t2,
                  "start_price": neck_y1, "end_price": neck_y2}],
                {"head_clearance": head_clear, "shoulder_diff": abs(p_l - p_r),
                 "neck_slope": neck["slope"], "breakout": status == "confirmed"},
                score, confirm_idx, end_idx, cfg,
            ))

    if len(lows) >= 3 and len(highs) >= 2:
        for i in range(len(lows) - 2):
            l_sh, head, r_sh = lows[i], lows[i + 1], lows[i + 2]
            if not (l_sh < head < r_sh):
                continue
            span = r_sh - l_sh
            if span < 6 or span > cfg.max_pattern_bars:
                continue
            p_l = float(df["low"].iloc[l_sh])
            p_h = float(df["low"].iloc[head])
            p_r = float(df["low"].iloc[r_sh])
            if not (p_h < p_l - tol and p_h < p_r - tol):
                continue
            if abs(p_l - p_r) > max(2 * tol, av * 1.2):
                continue
            peaks = [x for x in highs if l_sh < x < r_sh]
            if len(peaks) < 2:
                continue
            t1, t2 = peaks[0], peaks[-1]
            neck_y1 = float(df["high"].iloc[t1])
            neck_y2 = float(df["high"].iloc[t2])
            neck = line_fit([t1, t2], [neck_y1, neck_y2])
            if neck is None:
                continue
            if trend_at(df, l_sh) != "down":
                continue
            confirm_idx = None
            status = "forming"
            for bi in range(r_sh + 1, min(last + 1, r_sh + 8)):
                if float(df["close"].iloc[bi]) > line_value(neck, bi) + tol * 0.5:
                    confirm_idx = bi
                    status = "confirmed"
                    break
            end_idx = confirm_idx if confirm_idx is not None else r_sh
            head_clear = (min(p_l, p_r) - p_h) / max(av, 1e-9)
            score = 0.78 if status == "confirmed" else 0.68
            out.append(make_record(
                df, "inverse_head_and_shoulders", l_sh, end_idx, "bullish", status,
                line_value(neck, end_idx), p_h,
                [("left_shoulder", l_sh, p_l), ("head", head, p_h), ("right_shoulder", r_sh, p_r),
                 ("neck_peak_1", t1, neck_y1), ("neck_peak_2", t2, neck_y2)],
                [{"type": "neckline", "start_index": t1, "end_index": t2,
                  "start_price": neck_y1, "end_price": neck_y2}],
                {"head_clearance": head_clear, "shoulder_diff": abs(p_l - p_r),
                 "neck_slope": neck["slope"], "breakout": status == "confirmed"},
                score, confirm_idx, end_idx, cfg,
            ))

    # ------------------------------------------------------------------
    # Double / Triple Top & Bottom
    # ------------------------------------------------------------------
    def _multi_extreme(kind: str, count: int, pid: str, direction: str):
        pts = highs if kind == "high" else lows
        col = "high" if kind == "high" else "low"
        if len(pts) < count:
            return
        for i in range(len(pts) - count + 1):
            group = pts[i : i + count]
            prices = [float(df[col].iloc[g]) for g in group]
            if max(prices) - min(prices) > max(2.5 * tol, av * 1.5):
                continue
            span = group[-1] - group[0]
            if span < 4 or span > cfg.max_pattern_bars:
                continue
            # intervening opposite extremes
            if kind == "high":
                mids = [x for x in lows if group[0] < x < group[-1]]
                if len(mids) < count - 1:
                    continue
                neck_price = min(float(df["low"].iloc[m]) for m in mids)
                prior_ok = trend_at(df, group[0]) == "up"
            else:
                mids = [x for x in highs if group[0] < x < group[-1]]
                if len(mids) < count - 1:
                    continue
                neck_price = max(float(df["high"].iloc[m]) for m in mids)
                prior_ok = trend_at(df, group[0]) == "down"
            if not prior_ok:
                continue
            confirm_idx = None
            status = "forming"
            for bi in range(group[-1] + 1, min(last + 1, group[-1] + 8)):
                c = float(df["close"].iloc[bi])
                if kind == "high" and c < neck_price - tol * 0.4:
                    confirm_idx = bi
                    status = "confirmed"
                    break
                if kind == "low" and c > neck_price + tol * 0.4:
                    confirm_idx = bi
                    status = "confirmed"
                    break
            end_idx = confirm_idx if confirm_idx is not None else group[-1]
            points = [(f"{'top' if kind=='high' else 'bottom'}_{j+1}", group[j], prices[j]) for j in range(count)]
            score = 0.76 if status == "confirmed" else 0.65
            out.append(make_record(
                df, pid, group[0], end_idx, direction, status,
                neck_price, max(prices) if kind == "high" else min(prices),
                points, [],
                {"price_spread": max(prices) - min(prices), "neck": neck_price, "count": count},
                score, confirm_idx, end_idx, cfg,
            ))

    _multi_extreme("high", 2, "double_top", "bearish")
    _multi_extreme("low", 2, "double_bottom", "bullish")
    _multi_extreme("high", 3, "triple_top", "bearish")
    _multi_extreme("low", 3, "triple_bottom", "bullish")

    # ------------------------------------------------------------------
    # Rounding Bottom / Top
    # ------------------------------------------------------------------
    if n >= 30:
        for w in (min(60, n), min(45, n), min(35, n)):
            start = n - w
            idxs = list(range(start, n))
            closes = df["close"].iloc[start:n].to_numpy(float)
            fit = quadratic_fit(idxs, closes)
            if is_u_shape(fit, av):
                vertex = int(np.clip(fit["vertex_x"], start, n - 1))
                left_p = float(closes[0])
                right_p = float(closes[-1])
                bottom_p = float(df["low"].iloc[vertex])
                if right_p > bottom_p + av and left_p > bottom_p + av * 0.5:
                    # require both sides rising from bottom
                    if closes[-1] > closes[len(closes)//2] and closes[0] > closes[len(closes)//3]:
                        out.append(make_record(
                            df, "rounding_bottom", start, last, "bullish", "forming",
                            right_p, bottom_p,
                            [("left", start, left_p), ("bottom", vertex, bottom_p), ("right", last, right_p)],
                            [], {"fit_a": fit["a"], "rmse": fit["rmse"], "window": w}, 0.70, None, last, cfg,
                        ))
                        break
            if is_inverted_u(fit, av):
                vertex = int(np.clip(fit["vertex_x"], start, n - 1))
                left_p = float(closes[0])
                right_p = float(closes[-1])
                top_p = float(df["high"].iloc[vertex])
                if right_p < top_p - av and left_p < top_p - av * 0.5:
                    if closes[-1] < closes[len(closes)//2] and closes[0] < closes[len(closes)//3]:
                        out.append(make_record(
                            df, "rounding_top", start, last, "bearish", "forming",
                            right_p, top_p,
                            [("left", start, left_p), ("top", vertex, top_p), ("right", last, right_p)],
                            [], {"fit_a": fit["a"], "rmse": fit["rmse"], "window": w}, 0.70, None, last, cfg,
                        ))
                        break

    # ------------------------------------------------------------------
    # Broadening Formation / Top
    # ------------------------------------------------------------------
    if len(highs) >= 3 and len(lows) >= 3:
        hs = highs[-4:]
        ls = lows[-4:]
        uh = line_fit(hs, [float(df["high"].iloc[h]) for h in hs])
        lh = line_fit(ls, [float(df["low"].iloc[l]) for l in ls])
        if uh and lh:
            w0 = line_value(uh, hs[0]) - line_value(lh, ls[0])
            w1 = line_value(uh, last) - line_value(lh, last)
            if w1 > w0 * 1.25 and w0 > 0:
                score = 0.68
                prior = trend_at(df, hs[0])
                pid = "broadening_top" if prior == "up" else "broadening_formation"
                direction = "bearish" if prior == "up" else "neutral"
                out.append(make_record(
                    df, pid, min(hs[0], ls[0]), last, direction, "forming",
                    line_value(lh, last), line_value(uh, last),
                    [("swing_high", h, float(df["high"].iloc[h])) for h in hs]
                    + [("swing_low", l, float(df["low"].iloc[l])) for l in ls],
                    [{"type": "upper", "start_index": hs[0], "end_index": last,
                      "start_price": line_value(uh, hs[0]), "end_price": line_value(uh, last)},
                     {"type": "lower", "start_index": ls[0], "end_index": last,
                      "start_price": line_value(lh, ls[0]), "end_price": line_value(lh, last)}],
                    {"width_start": w0, "width_end": w1, "upper_slope": uh["slope"], "lower_slope": lh["slope"]},
                    score, None, last, cfg,
                ))

    # ------------------------------------------------------------------
    # V Bottom / V Top
    # ------------------------------------------------------------------
    if n >= 12:
        z = df["close"].to_numpy(float)
        window = min(20, n)
        seg = z[-window:]
        i_min = int(np.argmin(seg))
        i_max = int(np.argmax(seg))
        if 2 <= i_min <= window - 3:
            left = seg[: i_min + 1]
            right = seg[i_min:]
            decline = float(left[0] - left[-1])
            rebound = float(right[-1] - right[0])
            if decline > 1.8 * av and rebound > 1.4 * av and rebound / max(decline, 1e-9) > 0.45:
                abs_idx = n - window + i_min
                out.append(make_record(
                    df, "v_bottom", n - window, last, "bullish", "confirmed",
                    float(z[-1]), float(seg[i_min]),
                    [("pivot_low", abs_idx, float(seg[i_min])), ("rebound", last, float(z[-1]))],
                    [], {"decline_atr": decline / av, "rebound_atr": rebound / av}, 0.72, last, last, cfg,
                ))
        if 2 <= i_max <= window - 3:
            left = seg[: i_max + 1]
            right = seg[i_max:]
            rise = float(left[-1] - left[0])
            fall = float(right[0] - right[-1])
            if rise > 1.8 * av and fall > 1.4 * av and fall / max(rise, 1e-9) > 0.45:
                abs_idx = n - window + i_max
                out.append(make_record(
                    df, "v_top", n - window, last, "bearish", "confirmed",
                    float(z[-1]), float(seg[i_max]),
                    [("pivot_high", abs_idx, float(seg[i_max])), ("decline", last, float(z[-1]))],
                    [], {"rise_atr": rise / av, "decline_atr": fall / av}, 0.72, last, last, cfg,
                ))

    # ------------------------------------------------------------------
    # Bump and Run
    # ------------------------------------------------------------------
    if n >= 36:
        z = df["close"].to_numpy(float)
        split = n // 3
        lead_x = np.arange(split)
        lead_slope, lead_intercept = np.polyfit(lead_x, z[:split], 1)
        mid = z[split : 2 * split]
        base = np.polyval([lead_slope, lead_intercept], np.arange(split, 2 * split))
        bump = float(np.max(np.abs(mid - base)))
        end_line = float(lead_slope * (n - 1) + lead_intercept)
        if lead_slope > 0 and bump > 2 * av and close < end_line - tol:
            out.append(make_record(
                df, "bump_and_run_reversal", 0, last, "bearish", "confirmed",
                end_line, float(np.max(z)),
                [("lead_start", 0, float(z[0])),
                 ("bump_extreme", split + int(np.argmax(mid - base)),
                  float(np.max(mid - base) + np.polyval([lead_slope, lead_intercept], split + int(np.argmax(mid - base))))),
                 ("breakdown", last, close)],
                [{"type": "lead_in_trendline", "start_index": 0, "end_index": split - 1,
                  "start_price": float(lead_intercept),
                  "end_price": float(np.polyval([lead_slope, lead_intercept], split - 1))}],
                {"lead_slope": float(lead_slope), "bump_excursion_atr": bump / av}, 0.72, last, last, cfg,
            ))
        elif lead_slope < 0 and bump > 2 * av and close > end_line + tol:
            out.append(make_record(
                df, "bump_and_run_reversal", 0, last, "bullish", "confirmed",
                end_line, float(np.min(z)),
                [("lead_start", 0, float(z[0])),
                 ("bump_extreme", split + int(np.argmin(mid - base)),
                  float(np.min(mid - base) + np.polyval([lead_slope, lead_intercept], split + int(np.argmin(mid - base))))),
                 ("breakout", last, close)],
                [{"type": "lead_in_trendline", "start_index": 0, "end_index": split - 1,
                  "start_price": float(lead_intercept),
                  "end_price": float(np.polyval([lead_slope, lead_intercept], split - 1))}],
                {"lead_slope": float(lead_slope), "bump_excursion_atr": bump / av}, 0.72, last, last, cfg,
            ))

    # ------------------------------------------------------------------
    # Inverse Cup and Handle (basic)
    # ------------------------------------------------------------------
    if n >= 40:
        z = df["close"].to_numpy(float)
        for w in (min(70, n), min(55, n)):
            start = n - w
            fit = quadratic_fit(list(range(start, n - 5)), z[start : n - 5])
            if is_inverted_u(fit, av):
                # small handle near the end
                handle = z[-6:]
                if max(handle) - min(handle) < av * 2 and float(z[-1]) < float(z[start]) - av:
                    out.append(make_record(
                        df, "inverse_cup_and_handle", start, last, "bearish", "forming",
                        float(z[-1]), float(np.max(z[start:])),
                        [("cup_start", start, float(z[start])), ("cup_top", int(fit["vertex_x"]), float(z[int(np.clip(fit["vertex_x"],0,n-1))])),
                         ("handle_end", last, float(z[-1]))],
                        [], {"fit_a": fit["a"], "handle_range": float(max(handle) - min(handle))}, 0.68, None, last, cfg,
                    ))
                    break

    return out
