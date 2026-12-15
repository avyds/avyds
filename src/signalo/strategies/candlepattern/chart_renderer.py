"""CandlePattern chart renderer.

Draws OHLC candles, then each detected pattern with geometry-specific overlays
(pole + rails for flags/pennants, U-curve for cups, neckline for H&S, etc.).
Never connects the full chart close path as a pattern highlight.
Pattern-direction arrows are independent of the NewPredictor AI arrow.
"""
from __future__ import annotations

from collections import Counter
from pathlib import Path

import numpy as np
import pandas as pd

from .geometry import atr

COLORS = {
    "bullish": "#34d399",
    "bearish": "#fb7185",
    "neutral": "#fbbf24",
    "unknown": "#94a3b8",
}

FLAG_IDS = {"bull_flag", "bear_flag", "bullish_pennant", "bearish_pennant"}
TRIANGLE_IDS = {
    "symmetrical_triangle", "ascending_triangle", "descending_triangle",
    "rising_wedge", "falling_wedge", "broadening_wedge", "broadening_formation",
    "rectangle", "ascending_channel", "descending_channel", "horizontal_channel",
}
CUP_IDS = {"cup_and_handle", "inverse_cup_and_handle"}
HS_IDS = {
    "head_and_shoulders_top", "inverse_head_and_shoulders",
    "double_top", "double_bottom", "triple_top", "triple_bottom",
}


def _line_y(line, index):
    i1 = int(line.get("start_index", 0))
    i2 = int(line.get("end_index", i1))
    y1 = float(line.get("start_price", np.nan))
    y2 = float(line.get("end_price", y1))
    if i2 == i1:
        return y1
    return y1 + (y2 - y1) * (index - i1) / (i2 - i1)


def _to_local(idx, chart_start):
    return int(idx) - chart_start


def _clip_x(idx, chart_start, chart_end):
    return max(chart_start, min(int(idx), chart_end))


def _pattern_arrow(ax, df, pattern, chart_start, chart_end, color, slot=0):
    """Draw direction arrow with vertical slot offset to avoid label collisions."""
    direction = pattern.get("direction")
    if direction not in {"bullish", "bearish"}:
        return
    i = int(pattern.get("end_index", -1))
    if i < chart_start or i > chart_end:
        return
    price = float(df.close.iloc[i])
    local_atr = float(atr(df.iloc[: i + 1]).iloc[-1] or 1e-8)
    sign = 1 if direction == "bullish" else -1
    x = _to_local(i, chart_start)
    # stagger arrows by slot so multiple patterns at same end don't stack
    tip = price + sign * (0.55 + 0.35 * slot) * local_atr
    ax.annotate(
        "",
        xy=(x, tip),
        xytext=(x, price),
        arrowprops={"arrowstyle": "-|>", "color": color, "lw": 1.8, "mutation_scale": 12},
        zorder=12,
    )
    # direction is already in the pattern name box – keep arrow clean (no extra tag)
    pass


def _allocate_label_slots(patterns, chart_start, chart_end):
    """Assign non-overlapping slots so label boxes do not cover each other.

    - Separate counters for bullish (above) and bearish (below) lanes.
    - Nearby end-indexes share a bucket and get sequential y_slot values.
    - Horizontal nudge fans labels to the right so text stays readable.
    """
    ordered = sorted(
        enumerate(patterns),
        key=lambda t: (int(t[1].get("end_index", 0)), t[1].get("pattern_id", "")),
    )
    slots = {}
    # independent counters per direction lane and end-bucket
    bucket_count = {}  # (lane, bucket) -> count
    for draw_idx, p in ordered:
        end = int(p.get("end_index", chart_end))
        direction = p.get("direction", "unknown")
        lane = "up" if direction != "bearish" else "down"
        bucket = end // 3  # group ends within ~3 candles
        key = (lane, bucket)
        n = bucket_count.get(key, 0)
        bucket_count[key] = n + 1
        y_slot = n
        x_nudge = n * 28  # fan outward
        slots[draw_idx] = (y_slot, x_nudge)
    return slots


def _draw_flag(ax, df, pattern, chart_start, chart_end, color, yvals):
    points = {kp.get("name"): kp for kp in pattern.get("key_points", [])}
    lines = pattern.get("boundary_lines", [])

    pole_start_i = points.get("pole_start", {}).get("index")
    pole_end_i = points.get("pole_end", {}).get("index")
    if pole_start_i is None:
        pole_start_i = pattern.get("start_index")
    if pole_end_i is None:
        pole_end_i = lines[0].get("start_index") if lines else pattern.get("start_index")

    pole_start_i = int(pole_start_i)
    pole_end_i = int(pole_end_i)

    ps = _clip_x(pole_start_i, chart_start, chart_end)
    pe = _clip_x(pole_end_i, chart_start, chart_end)
    if pe >= chart_start and ps <= chart_end:
        y0 = float(df.close.iloc[pole_start_i])
        y1 = float(df.close.iloc[pole_end_i])
        if pole_start_i < chart_start < pole_end_i:
            t = (chart_start - pole_start_i) / max(pole_end_i - pole_start_i, 1)
            y0 = y0 + (y1 - y0) * t
            ps = chart_start
        if pole_end_i > chart_end > pole_start_i:
            t = (chart_end - pole_start_i) / max(pole_end_i - pole_start_i, 1)
            y1 = float(df.close.iloc[pole_start_i]) + (float(df.close.iloc[pole_end_i]) - float(df.close.iloc[pole_start_i])) * t
            pe = chart_end
        ax.plot(
            [_to_local(ps, chart_start), _to_local(pe, chart_start)],
            [y0, y1],
            color=color,
            lw=2.4,
            solid_capstyle="round",
            zorder=6,
            alpha=0.95,
        )
        yvals.extend([y0, y1])

    upper = next((ln for ln in lines if ln.get("type") == "upper"), None)
    lower = next((ln for ln in lines if ln.get("type") == "lower"), None)
    if upper and lower:
        i1 = max(int(upper.get("start_index", pe)), chart_start)
        i2 = min(int(upper.get("end_index", pattern["end_index"])), chart_end)
        if i2 >= i1:
            xs = np.arange(i1, i2 + 1, dtype=float)
            uy = np.array([_line_y(upper, int(x)) for x in xs])
            ly = np.array([_line_y(lower, int(x)) for x in xs])
            lx = xs - chart_start
            ax.plot(lx, uy, color=color, lw=1.7, ls="--", zorder=5, alpha=0.95)
            ax.plot(lx, ly, color=color, lw=1.7, ls="--", zorder=5, alpha=0.95)
            ax.fill_between(lx, ly, uy, color=color, alpha=0.20, zorder=1, linewidth=0)
            yvals.extend(uy.tolist() + ly.tolist())


def _draw_rails_fill(ax, pattern, chart_start, chart_end, color, yvals):
    lines = pattern.get("boundary_lines", [])
    if len(lines) < 2:
        return
    upper = next((ln for ln in lines if ln.get("type") in {"upper", "resistance", "neckline"}), lines[0])
    lower = next((ln for ln in lines if ln is not upper and ln.get("type") in {"lower", "support", "neckline"}), lines[1] if len(lines) > 1 else lines[0])
    i1 = max(
        min(int(upper.get("start_index", pattern["start_index"])), int(lower.get("start_index", pattern["start_index"]))),
        chart_start,
    )
    i2 = min(
        max(int(upper.get("end_index", pattern["end_index"])), int(lower.get("end_index", pattern["end_index"]))),
        chart_end,
    )
    if i2 < i1:
        return
    xs = np.arange(i1, i2 + 1, dtype=float)
    uy = np.array([_line_y(upper, int(x)) for x in xs])
    ly = np.array([_line_y(lower, int(x)) for x in xs])
    if not (np.isfinite(uy).all() and np.isfinite(ly).all()):
        return
    lx = xs - chart_start
    ax.plot(lx, uy, color=color, lw=1.7, ls="--", zorder=5, alpha=0.95)
    ax.plot(lx, ly, color=color, lw=1.7, ls="--", zorder=5, alpha=0.95)
    ax.fill_between(lx, np.minimum(ly, uy), np.maximum(ly, uy), color=color, alpha=0.20, zorder=1, linewidth=0)
    yvals.extend(uy.tolist() + ly.tolist())


def _draw_cup(ax, df, pattern, chart_start, chart_end, color, yvals):
    a = int(pattern["start_index"])
    b = int(pattern["end_index"])
    points = {kp.get("name"): kp for kp in pattern.get("key_points", [])}

    left = max(a, chart_start)
    right = min(b, chart_end)
    if right < left:
        return

    seg = df.iloc[left : right + 1]
    xs = np.arange(left, right + 1, dtype=float) - chart_start
    lo = seg.low.to_numpy(float)
    hi = seg.high.to_numpy(float)
    pad = max(float(np.nanmax(hi) - np.nanmin(lo)) * 0.01, 1e-12)
    ax.fill_between(xs, lo - pad, hi + pad, color=color, alpha=0.12, zorder=1, step="mid")
    ax.axvline(xs[0], color=color, lw=1.0, ls=":", alpha=0.5, zorder=2)
    ax.axvline(xs[-1], color=color, lw=1.0, ls=":", alpha=0.5, zorder=2)
    yvals.extend((lo - pad).tolist() + (hi + pad).tolist())

    lip_l = points.get("left_lip")
    bottom = points.get("cup_bottom")
    lip_r = points.get("right_lip")
    if lip_l and bottom and lip_r:
        cup_a = int(lip_l["index"])
        cup_b = int(lip_r["index"])
        if cup_b > cup_a:
            ci = np.arange(cup_a, cup_b + 1)
            cy = df.close.iloc[ci].to_numpy(float)
            try:
                coef = np.polyfit(ci.astype(float), cy, 2)
                fit_x = np.linspace(cup_a, cup_b, max(20, cup_b - cup_a + 1))
                fit_y = np.polyval(coef, fit_x)
                mask = (fit_x >= chart_start) & (fit_x <= chart_end)
                if mask.any():
                    ax.plot(fit_x[mask] - chart_start, fit_y[mask], color=color, lw=2.2, alpha=0.95, zorder=6)
                    yvals.extend(fit_y[mask].tolist())
            except Exception:
                pass
        for kp in (lip_l, bottom, lip_r):
            idx = int(kp["index"])
            if chart_start <= idx <= chart_end:
                ax.scatter(_to_local(idx, chart_start), float(kp["price"]), s=40, color=color, edgecolor="#0b1020", linewidth=0.7, zorder=8)

    h_low = points.get("handle_low")
    if h_low and lip_r:
        hs = int(lip_r["index"])
        he = int(pattern["end_index"])
        hs_c = max(hs, chart_start)
        he_c = min(he, chart_end)
        if he_c >= hs_c:
            hseg = df.iloc[hs_c : he_c + 1]
            ax.fill_between(
                np.arange(hs_c, he_c + 1) - chart_start,
                hseg.low.to_numpy(float),
                hseg.high.to_numpy(float),
                color=color,
                alpha=0.18,
                zorder=2,
                step="mid",
            )


def _draw_hs(ax, df, pattern, chart_start, chart_end, color, yvals):
    a = int(pattern["start_index"])
    b = int(pattern["end_index"])
    left = max(a, chart_start)
    right = min(b, chart_end)
    if right >= left:
        seg = df.iloc[left : right + 1]
        xs = np.arange(left, right + 1) - chart_start
        lo = seg.low.to_numpy(float)
        hi = seg.high.to_numpy(float)
        pad = max(float(np.nanmax(hi) - np.nanmin(lo)) * 0.008, 1e-12)
        ax.fill_between(xs, lo - pad, hi + pad, color=color, alpha=0.10, zorder=1, step="mid")
        yvals.extend((lo - pad).tolist() + (hi + pad).tolist())

    for line in pattern.get("boundary_lines", []):
        i1 = max(int(line.get("start_index", a)), chart_start)
        i2 = min(int(line.get("end_index", b)), chart_end)
        if i2 < i1:
            continue
        ys = [_line_y(line, i1), _line_y(line, i2)]
        if np.isfinite(ys).all():
            ax.plot([_to_local(i1, chart_start), _to_local(i2, chart_start)], ys, color=color, lw=1.8, ls="--", zorder=5)
            yvals.extend(ys)

    for kp in pattern.get("key_points", []):
        idx = int(kp.get("index", -1))
        price = float(kp.get("price", np.nan))
        if chart_start <= idx <= chart_end and np.isfinite(price):
            ax.scatter(_to_local(idx, chart_start), price, s=42, color=color, edgecolor="#0b1020", linewidth=0.7, zorder=8)
            yvals.append(price)


def _draw_candle_event(ax, df, pattern, chart_start, chart_end, color, yvals):
    a = int(pattern["start_index"])
    b = int(pattern["end_index"])
    left = max(a, chart_start)
    right = min(b, chart_end)
    if right < left:
        return
    seg = df.iloc[left : right + 1]
    lo = seg.low.to_numpy(float)
    hi = seg.high.to_numpy(float)
    xs = np.arange(left, right + 1, dtype=float)
    if len(xs) == 1:
        xs = np.array([xs[0] - 0.4, xs[0] + 0.4])
        lo = np.repeat(lo, 2)
        hi = np.repeat(hi, 2)
    else:
        xs = np.r_[xs[0] - 0.35, xs, xs[-1] + 0.35]
        lo = np.r_[lo[0], lo, lo[-1]]
        hi = np.r_[hi[0], hi, hi[-1]]
    ax.fill_between(xs - chart_start, lo, hi, color=color, alpha=0.22, zorder=1, linewidth=0)
    yvals.extend(lo.tolist() + hi.tolist())


def _draw_generic_structure(ax, df, pattern, chart_start, chart_end, color, yvals):
    a = int(pattern["start_index"])
    b = int(pattern["end_index"])
    left = max(a, chart_start)
    right = min(b, chart_end)
    if right < left:
        return
    seg = df.iloc[left : right + 1]
    xs = np.arange(left, right + 1) - chart_start
    lo = seg.low.to_numpy(float)
    hi = seg.high.to_numpy(float)
    pad = max(float(np.nanmax(hi) - np.nanmin(lo)) * 0.01, 1e-12)
    ax.fill_between(xs, lo - pad, hi + pad, color=color, alpha=0.12, zorder=1, step="mid")
    ax.axvline(xs[0], color=color, lw=0.9, ls=":", alpha=0.45, zorder=2)
    ax.axvline(xs[-1], color=color, lw=0.9, ls=":", alpha=0.45, zorder=2)
    yvals.extend((lo - pad).tolist() + (hi + pad).tolist())
    for line in pattern.get("boundary_lines", []):
        i1 = max(int(line.get("start_index", a)), chart_start)
        i2 = min(int(line.get("end_index", b)), chart_end)
        if i2 < i1:
            continue
        ys = [_line_y(line, i1), _line_y(line, i2)]
        if np.isfinite(ys).all():
            ax.plot([_to_local(i1, chart_start), _to_local(i2, chart_start)], ys, color=color, lw=1.6, ls="--", zorder=5)
            yvals.extend(ys)
    for kp in pattern.get("key_points", []):
        idx = int(kp.get("index", -1))
        price = float(kp.get("price", np.nan))
        if chart_start <= idx <= chart_end and np.isfinite(price):
            ax.scatter(_to_local(idx, chart_start), price, s=36, color=color, edgecolor="#0b1020", linewidth=0.6, zorder=8)
            yvals.append(price)


def _label_pattern(ax, df, pattern, chart_start, chart_end, color, y_slot=0, x_nudge=0):
    """Place pattern name box with staggered offset so labels do not overlap."""
    i = min(max(int(pattern.get("end_index", chart_end)), chart_start), chart_end)
    row = df.iloc[i]
    direction = pattern.get("direction", "")
    # anchor above high for bullish/neutral, below low for bearish
    if direction == "bearish":
        price = float(row.low)
        va = "top"
        base_dy = -8
    else:
        price = float(row.high)
        va = "bottom"
        base_dy = 8
    name = pattern.get("pattern_name", pattern.get("pattern_id", "Pattern"))
    status = pattern.get("status", "")
    # short name if long
    if len(name) > 22:
        name = pattern.get("pattern_id", name)[:20]
    # vertical stagger: each slot moves further away; also fan horizontally
    dy = base_dy + (28 * y_slot if va == "bottom" else -28 * y_slot)
    dx = 6 + int(x_nudge) + (y_slot * 10)
    ax.annotate(
        f"{name} · {status}",
        xy=(_to_local(i, chart_start), price),
        xytext=(dx, dy),
        textcoords="offset points",
        color=color,
        fontsize=7,
        weight="bold",
        va=va,
        ha="left",
        bbox={"boxstyle": "round,pad=.25", "fc": "#0d1117", "ec": color, "alpha": 0.94, "lw": 0.9},
        zorder=14 + y_slot,
        clip_on=False,
    )


def render_chart(df, patterns, symbol, timeframe, shown_count, data_source, ai, path):
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    from matplotlib.patches import Rectangle
    from matplotlib.lines import Line2D

    shown = df.tail(int(shown_count)).reset_index(drop=True)
    chart_start = len(df) - len(shown)
    chart_end = len(df) - 1
    n = len(shown)

    fig, ax = plt.subplots(figsize=(15, 8))
    fig.patch.set_facecolor("#0b1020")
    ax.set_facecolor("#10141d")

    candle_width = 0.62
    for i, row in shown.iterrows():
        o, h, l, c = map(float, (row.open, row.high, row.low, row.close))
        color = "#26d07c" if c >= o else "#ff5c70"
        ax.vlines(i, l, h, color=color, lw=0.9, zorder=3)
        ax.add_patch(
            Rectangle(
                (i - candle_width / 2, min(o, c)),
                candle_width,
                max(abs(c - o), 1e-12),
                facecolor=color,
                edgecolor=color,
                lw=0.5,
                zorder=3,
            )
        )

    yvals = list(shown.high.astype(float)) + list(shown.low.astype(float))

    visible = [
        p for p in patterns
        if p.get("status") != "expired"
        and int(p["end_index"]) >= chart_start
        and int(p["start_index"]) <= chart_end
    ]
    structural = [p for p in visible if p.get("pattern_category") != "candlestick"]
    candle_events = [p for p in visible if p.get("pattern_category") == "candlestick"]
    draw_list = structural if structural else candle_events
    draw_list = sorted(
        draw_list,
        key=lambda p: (p.get("status") != "confirmed", -float(p.get("confidence_score") or 0)),
    )[:4]

    # allocate non-overlapping label slots before drawing annotations
    label_slots = _allocate_label_slots(draw_list, chart_start, chart_end)

    plotted = []
    for draw_idx, p in enumerate(draw_list):
        pid = p.get("pattern_id", "")
        color = COLORS.get(p.get("direction", "unknown"), COLORS["unknown"])
        if pid in FLAG_IDS:
            _draw_flag(ax, df, p, chart_start, chart_end, color, yvals)
        elif pid in CUP_IDS:
            _draw_cup(ax, df, p, chart_start, chart_end, color, yvals)
        elif pid in HS_IDS:
            _draw_hs(ax, df, p, chart_start, chart_end, color, yvals)
        elif pid in TRIANGLE_IDS:
            _draw_rails_fill(ax, p, chart_start, chart_end, color, yvals)
        elif p.get("pattern_category") == "candlestick":
            _draw_candle_event(ax, df, p, chart_start, chart_end, color, yvals)
        else:
            _draw_generic_structure(ax, df, p, chart_start, chart_end, color, yvals)

        y_slot, x_nudge = label_slots.get(draw_idx, (draw_idx, draw_idx * 12))
        if p.get("pattern_category") != "candlestick":
            _label_pattern(ax, df, p, chart_start, chart_end, color, y_slot=y_slot, x_nudge=x_nudge)
        _pattern_arrow(ax, df, p, chart_start, chart_end, color, slot=y_slot)
        plotted.append(p)

    ai_price = None
    ai_dir = "NEUTRAL"
    if ai.get("status") == "ok":
        try:
            ai_price = float(ai.get("close"))
            assert np.isfinite(ai_price) and ai_price > 0
            ai_dir = str(ai.get("direction") or "NEUTRAL").upper()
        except Exception:
            ai_price = None

    if ai_price is not None:
        current = float(shown.close.iloc[-1])
        ml_color = (
            "#22d3ee" if ai_dir in {"UP", "BULLISH"} else
            "#f472b6" if ai_dir in {"DOWN", "BEARISH"} else
            "#94a3b8"
        )
        ml_x0, ml_x1 = n + 0.35, n + 4.5
        if abs(ai_price - current) > max(abs(current) * 1e-8, 1e-12):
            ax.annotate(
                "",
                xy=(ml_x1, ai_price),
                xytext=(ml_x0, current),
                arrowprops={"arrowstyle": "-|>", "color": ml_color, "lw": 2.3, "mutation_scale": 15},
                zorder=15,
            )
        else:
            ax.scatter([ml_x1], [ai_price], color=ml_color, marker="o", s=50, zorder=15)
        # AI box sits in the future zone (right of last candle) so it never covers pattern labels
        label_y = ai_price
        ax.annotate(
            f"AI · {ai_dir}\ntarget {ai_price:.8g}",
            (ml_x1, label_y),
            xytext=(6, 0),
            textcoords="offset points",
            color=ml_color,
            fontsize=8,
            weight="bold",
            ha="left",
            va="center",
            bbox={"facecolor": "#0b1220", "edgecolor": ml_color, "boxstyle": "round,pad=0.28", "alpha": 0.97, "lw": 1.0},
            zorder=30,
            annotation_clip=False,
        )
        yvals.append(ai_price)
        yvals.append(label_y)

    ticks = np.unique(np.linspace(0, max(0, n - 1), min(9, n), dtype=int))
    ax.set_xticks(ticks)
    ax.set_xticklabels(
        [pd.to_datetime(shown.open_time.iloc[i], utc=True).strftime("%m-%d %H:%M") for i in ticks],
        rotation=20, ha="right", fontsize=8, color="#cbd5e1",
    )
    ax.tick_params(axis="y", colors="#cbd5e1", labelsize=8)
    ax.grid(True, color="#334155", alpha=0.35, lw=0.6)
    ax.set_ylabel("Price", color="#cbd5e1")
    ax.set_title(
        f"{symbol} · {timeframe} | {n} candles shown / {len(df)} analyzed · {data_source}",
        color="#f8fafc", fontsize=13, weight="bold", loc="left",
    )

    low = float(np.nanmin(yvals))
    high = float(np.nanmax(yvals))
    # extra top/bottom room proportional to how many staggered labels we drew
    n_labels = max(1, len(plotted))
    pad = max((high - low) * (0.12 + 0.04 * n_labels), abs(high) * 1e-5)
    ax.set_ylim(low - pad, high + pad)
    future_space = 7.5  # room for AI box on the right
    ax.set_xlim(-1, n + future_space)
    ax.axvline(n - 0.5, color="#eab308", lw=1.2, alpha=0.9, zorder=2)
    ax.text(
        n + future_space / 2 - 0.3, 0.985, "FUTURE",
        transform=ax.get_xaxis_transform(), ha="center", va="top",
        color="#94a3b8", fontsize=8, alpha=0.9,
    )

    legend = [
        Line2D([0], [0], color=c, lw=3, label=f"Pattern · {k.title()}")
        for k, c in COLORS.items()
        if any(p.get("direction") == k for p in plotted)
    ]
    if ai_price is not None:
        legend.append(Line2D([0], [0], color="#22d3ee", lw=2, label="AI forecast + target"))
    else:
        legend.append(Line2D([0], [0], color="#94a3b8", lw=2, label="AI unavailable"))
    ax.legend(
        handles=legend, loc="upper left", ncol=4, framealpha=0.9,
        facecolor="#111827", edgecolor="#475569", labelcolor="#e2e8f0", fontsize=8,
    )

    structures = [p for p in visible if p.get("pattern_category") != "candlestick"]
    candles = [p for p in visible if p.get("pattern_category") == "candlestick"]
    structure_text = " · ".join(f'{p["pattern_name"]} ({p["status"]})' for p in structures[:6]) or "none"
    cc = Counter(p["pattern_name"] for p in candles)
    candle_text = " · ".join(f"{k} ×{v}" for k, v in cc.most_common(8)) or "none"
    if len(cc) > 8:
        candle_text += f" · +{len(cc) - 8} more (JSON)"

    fig.text(0.08, 0.090, "CHART PATTERNS: " + structure_text, color="#ddd6fe", fontsize=8.2, ha="left", va="center")
    fig.text(0.08, 0.052, "CANDLE PATTERNS: " + candle_text, color="#a7f3d0", fontsize=8.2, ha="left", va="center")
    fig.subplots_adjust(left=0.075, right=0.98, top=0.91, bottom=0.24)

    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(path, dpi=160, facecolor=fig.get_facecolor())
    plt.close(fig)

    try:
        from PIL import Image
        with Image.open(path) as im:
            im.convert("RGB").save(path, format="PNG", optimize=True)
    except Exception:
        pass
    return str(path)


def _pattern_domain(pattern, chart_start, chart_end):
    left = max(int(pattern.get("start_index", 0)), int(chart_start))
    right = min(int(pattern.get("end_index", chart_end)), int(chart_end))
    return left, right
