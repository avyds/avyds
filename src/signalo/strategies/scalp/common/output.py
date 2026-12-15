"""Output helpers: JSON, CSV, PNG chart for scalp strategies."""
from __future__ import annotations
import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
import numpy as np
import pandas as pd
from .lifecycle import annotate_lifecycle
from .manual_signal import classify_manual_signal, ACTIONABLE
from .models import TradeSignal, RunMeta

def make_run_id(symbol: str, timeframe: str, strategy: str) -> str:
    now = datetime.now(timezone.utc)
    ts = now.strftime("%Y%m%d_%H%M%S_%f")[:-3] + "Z"
    safe_sym = "".join(c if c.isalnum() else "_" for c in symbol.upper())
    return f"{safe_sym}_{timeframe}_{strategy}_{ts}"

def ensure_dir(path: Path) -> Path:
    path.mkdir(parents=True, exist_ok=True)
    return path

def save_json(meta: RunMeta, signal: TradeSignal, extra: dict | None = None) -> Path:
    out_dir = Path(meta.json_path).parent if meta.json_path else Path("results/scalp")
    ensure_dir(out_dir)
    path = Path(meta.json_path) if meta.json_path else out_dir / f"{meta.run_id}.json"
    payload: dict[str, Any] = {
        "run": meta.to_dict(),
        "signal": signal.to_dict(),
        "limitations": [
            "OHLCV-only analysis; no order-book depth or true trade-level VWAP",
            "Signals are proposals only; no live order execution",
            "Past performance or detection does not guarantee future results",
        ],
    }
    if extra:
        payload.update(extra)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(payload, f, indent=2, ensure_ascii=False, default=str)
    return path

def save_csv(df: pd.DataFrame, signal: TradeSignal, strategy_name: str, path: Path, manual_signal: dict | None = None) -> Path:
    ensure_dir(path.parent)
    out = df.copy()
    has_open_candle = bool(getattr(df, "attrs", {}).get("open_candle_included", False))
    out["candle_state"] = "closed"
    if has_open_candle and len(out):
        out.loc[out.index[-1], "candle_state"] = "OPEN_FORMING"
    out["strategy"] = strategy_name
    out["signal"] = ""
    out["signal_timestamp"] = ""
    out["entry_timestamp"] = ""
    out["signal_price"] = np.nan
    out["entry_price"] = np.nan
    out["stop_loss"] = np.nan
    out["take_profit"] = np.nan
    out["risk_reward_ratio"] = np.nan
    out["confidence_score"] = np.nan
    out["reason"] = ""
    out["status"] = ""
    manual_signal = manual_signal or {}
    out["manual_signal_type"] = manual_signal.get("classification", "")
    out["manual_signal_reason"] = manual_signal.get("reason", "")
    out["current_price"] = np.nan
    out["entry_reference_price"] = np.nan
    if len(out):
        out.loc[out.index[-1], "current_price"] = manual_signal.get("current_price")
        out.loc[out.index[-1], "entry_reference_price"] = manual_signal.get("entry_reference_price")
    if signal.signal_index is not None and 0 <= signal.signal_index < len(out):
        i = signal.signal_index
        out.loc[out.index[i], "signal"] = signal.signal.value if hasattr(signal.signal, "value") else signal.signal
        out.loc[out.index[i], "signal_timestamp"] = signal.signal_timestamp or ""
        out.loc[out.index[i], "entry_timestamp"] = getattr(signal, "entry_timestamp", None) or ""
        out.loc[out.index[i], "signal_price"] = getattr(signal, "signal_price", None)
        out.loc[out.index[i], "entry_price"] = signal.entry_price
        out.loc[out.index[i], "stop_loss"] = signal.stop_loss
        out.loc[out.index[i], "take_profit"] = signal.take_profit
        out.loc[out.index[i], "risk_reward_ratio"] = signal.risk_reward_ratio
        out.loc[out.index[i], "confidence_score"] = signal.confidence_score
        out.loc[out.index[i], "reason"] = signal.reason
        out.loc[out.index[i], "status"] = signal.status.value if hasattr(signal.status, "value") else signal.status
    preferred = [
        "open_time", "open", "high", "low", "close", "volume",
        "strategy", "signal", "signal_timestamp", "entry_timestamp",
        "signal_price", "entry_price", "stop_loss", "take_profit",
        "risk_reward_ratio", "confidence_score", "reason", "status",
        "manual_signal_type", "manual_signal_reason", "current_price", "entry_reference_price",
    ]
    cols = [c for c in preferred if c in out.columns] + [c for c in out.columns if c not in preferred]
    out[cols].to_csv(path, index=False)
    return path

def render_chart(df, signal, meta, levels=None, vwap=None, title_extra=""):
    """Render candlestick chart from the SAME signal object used for JSON.

    Visual contract:
      - Setup zone is not a filled trade; only ACTIONABLE gets active TP/SL projections.
      - CURRENT and strategy-derived ENTRY/ENTRY REF are separate dashed price lines.
      - Historical and preparation signals never receive active trade projections.
    Index mapping: plot_df is last chart_n rows; global idx → local x = idx - offset.
    """
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    from matplotlib.patches import Rectangle

    ensure_dir(Path(meta.chart_path).parent)
    path = Path(meta.chart_path)
    chart_n = min(meta.chart_candles, len(df))
    if chart_n < 1:
        raise ValueError("No candles available for chart")
    plot_df = df.iloc[-chart_n:].copy().reset_index(drop=True)
    offset = len(df) - chart_n
    has_open_candle = bool(getattr(df, "attrs", {}).get("open_candle_included", False))
    manual_signal = classify_manual_signal(df, signal, meta.strategy_name)
    actionable = manual_signal["classification"] == ACTIONABLE
    # Extra x-space after last candle for TP/SL projection boxes
    forward_pad = max(6, chart_n // 10)
    x_right = chart_n - 1 + forward_pad

    def to_x(global_idx):
        if global_idx is None:
            return None
        x = int(global_idx) - offset
        if x < 0 or x >= chart_n:
            return None
        return x

    fig, ax = plt.subplots(figsize=(14, 7), dpi=120)
    fig.patch.set_facecolor("#0f172a")
    ax.set_facecolor("#0f172a")
    width = 0.6
    for i, row in plot_df.iterrows():
        o, h, l, c = float(row["open"]), float(row["high"]), float(row["low"]), float(row["close"])
        color = "#34d399" if c >= o else "#fb7185"
        ax.plot([i, i], [l, h], color=color, linewidth=1.0, zorder=2)
        body_low = min(o, c)
        body_h = abs(c - o) or max((h - l) * 0.01, 1e-12)
        ax.add_patch(Rectangle((i - width / 2, body_low), width, body_h, facecolor=color, edgecolor=color, zorder=3))
        if has_open_candle and i == chart_n - 1:
            ax.add_patch(Rectangle(
                (i - 0.48, l), 0.96, max(h - l, 1e-12),
                facecolor="none", edgecolor="#fbbf24", linewidth=1.4,
                linestyle="--", zorder=5, label="CURRENT OPEN CANDLE",
            ))
            ax.text(i, h, "LIVE / FORMING", color="#fbbf24", fontsize=8,
                    ha="center", va="bottom", fontweight="bold", zorder=6)

    if vwap is not None and len(vwap) == len(df):
        v = vwap.iloc[-chart_n:].astype(float).values
        ax.plot(range(chart_n), v, color="#38bdf8", linewidth=1.2, label="VWAP", zorder=4, alpha=0.9)

    if levels:
        for lv in levels:
            if not isinstance(lv, dict):
                continue
            price = lv.get("price")
            if price is None:
                continue
            lt = str(lv.get("level_type", "level"))
            color = "#fbbf24" if "res" in lt.lower() or "break" in lt.lower() else "#a78bfa"
            ax.axhline(float(price), color=color, linestyle="--", linewidth=1.0, alpha=0.75,
                       label=f"{lt} {float(price):.4g}")

    status = signal.status.value if hasattr(signal.status, "value") else str(signal.status)
    sig = signal.signal.value if hasattr(signal.signal, "value") else str(signal.signal)
    direction = (signal.direction or "").lower()
    active = actionable

    # --- Multi signal zones: purple=EXPIRED/MISSED, blue=active; TP/SL boxes only if active ---
    def _fmt_px(px: float) -> str:
        ap = abs(px)
        if ap >= 1000:
            return f"{px:.2f}"
        if ap >= 10:
            return f"{px:.4f}"
        if ap >= 1:
            return f"{px:.5f}"
        return f"{px:.6f}"

    def _zone_box(global_idxs, face, edge, label, alpha=0.30):
        """One channel-style box covering setup candles (not per-candle)."""
        xs = [to_x(g) for g in global_idxs if g is not None]
        xs = [x for x in xs if x is not None]
        if not xs:
            return False
        x0, x1 = min(xs) - 0.45, max(xs) + 0.45
        lo_p, hi_p = None, None
        for g in global_idxs:
            if g is None:
                continue
            lx = to_x(g)
            if lx is None:
                continue
            row = plot_df.iloc[lx]
            lo, hi = float(row["low"]), float(row["high"])
            lo_p = lo if lo_p is None else min(lo_p, lo)
            hi_p = hi if hi_p is None else max(hi_p, hi)
        if lo_p is None or hi_p is None or hi_p <= lo_p:
            return False
        pad = (hi_p - lo_p) * 0.08 or hi_p * 0.0005
        ax.add_patch(Rectangle(
            (x0, lo_p - pad), max(x1 - x0, 0.9), (hi_p - lo_p) + 2 * pad,
            facecolor=face, edgecolor=edge, linewidth=1.4, alpha=alpha, zorder=1, label=label,
        ))
        return True

    ind = signal.indicators or {}
    # Collect all zones to draw: primary + ledger candidates inside window
    zones = []  # list of (status, idxs, is_primary)

    def _idxs_for_primary():
        idxs = []
        for key in ("breakout_index", "retest_index"):
            if ind.get(key) is not None:
                idxs.append(int(ind[key]))
        if signal.signal_index is not None:
            idxs.append(int(signal.signal_index))
        if signal.entry_index is not None:
            idxs.append(int(signal.entry_index))
        if not idxs and signal.signal_index is not None:
            zi = int(signal.signal_index)
            idxs = [zi - 1, zi, zi + 1]
        return idxs

    if signal.signal_index is not None or signal.entry_index is not None:
        zones.append((status, _idxs_for_primary(), True))

    for c in (ind.get("candidates") or []):
        if not isinstance(c, dict):
            continue
        c_status = str(c.get("status") or "")
        c_idx = c.get("signal_index")
        if c_idx is None:
            continue
        c_idx = int(c_idx)
        # skip duplicate of primary same index
        if signal.signal_index is not None and c_idx == int(signal.signal_index):
            continue
        if to_x(c_idx) is None:
            continue
        zones.append((c_status, [c_idx - 1, c_idx, c_idx + 1], False))

    seen_zone_labels = {"active": False, "expired": False}
    for z_status, z_idxs, is_primary in zones:
        z_active = z_status == "VALID" and actionable
        z_hist = z_status in ("EXPIRED", "MISSED_ENTRY")
        z_prep = z_status in ("VALID", "PENDING_ENTRY", "WAITING") and not actionable
        if not z_active and not z_hist and not z_prep:
            continue
        if z_active:
            lab = "active setup" if not seen_zone_labels["active"] else None
            seen_zone_labels["active"] = True
            _zone_box(z_idxs, "#3b82f6", "#60a5fa", lab, alpha=0.28)
        elif z_hist:
            lab = "EXPIRED setup" if not seen_zone_labels["expired"] else None
            seen_zone_labels["expired"] = True
            _zone_box(z_idxs, "#c026d3", "#e879f9", lab, alpha=0.30)
        else:
            lab = "setup / preparation" if is_primary else None
            _zone_box(z_idxs, "#2563eb", "#93c5fd", lab, alpha=0.12)

    sx = to_x(signal.signal_index)
    if sx is not None and signal.signal_price is not None:
        ax.scatter([sx], [float(signal.signal_price)], marker="o", s=55, color="#e2e8f0",
                   zorder=6, label=f"signal @{_fmt_px(float(signal.signal_price))}")

    ex = to_x(signal.entry_index)
    entry_px = signal.entry_price
    current_px = manual_signal.get("current_price")
    entry_ref_px = manual_signal.get("entry_reference_price")
    entry_kind = manual_signal.get("entry_reference_kind") or "strategy reference"
    if current_px is not None:
        current_px = float(current_px)
        ax.axhline(current_px, color="#fbbf24", linestyle=(0, (3, 2)), linewidth=1.25,
                   alpha=0.95, zorder=5, label=f"CURRENT {_fmt_px(current_px)}")
    if entry_ref_px is not None:
        entry_ref_px = float(entry_ref_px)
        entry_color = (
            "#38bdf8" if manual_signal["classification"] in ("ACTIONABLE", "PREPARATION")
            else "#94a3b8"
        )
        ax.axhline(entry_ref_px, color=entry_color, linestyle=(0, (7, 3)), linewidth=1.25,
                   alpha=0.95, zorder=4,
                   label=f"ENTRY REF {_fmt_px(entry_ref_px)} ({entry_kind})")
        if ex is not None and active:
            ax.scatter([ex], [entry_ref_px], marker="D", s=50, color=entry_color, zorder=6)

    # Price tags at the right edge, distinct from TP/SL labels.
    # Closely spaced tags are offset vertically without moving their true lines.
    display_offsets = {"current": 0, "entry": 0}
    if current_px is not None and entry_ref_px is not None:
        y_values = [float(df["high"].max()), float(df["low"].min()), current_px, entry_ref_px]
        for level in (signal.stop_loss, signal.take_profit, getattr(signal, "take_profit_2", None)):
            if level is not None:
                y_values.append(float(level))
        yspan = max(max(y_values) - min(y_values), 1e-12)
        if abs(current_px - entry_ref_px) / yspan < 0.035:
            display_offsets["current"] = 18
            display_offsets["entry"] = -18
    if current_px is not None:
        ax.annotate(
            f"CURRENT  {_fmt_px(current_px)}", xy=(1.0, current_px),
            xycoords=("axes fraction", "data"), xytext=(8, display_offsets["current"]),
            textcoords="offset points", ha="left", va="center", color="#fde68a",
            fontsize=8, fontweight="bold", clip_on=False,
            bbox=dict(boxstyle="round,pad=0.2", facecolor="#422006", edgecolor="#fbbf24", alpha=0.95), zorder=10,
        )
    if entry_ref_px is not None:
        entry_label = "ENTRY" if active else "ENTRY REF"
        ax.annotate(
            f"{entry_label}  {_fmt_px(entry_ref_px)}", xy=(1.0, entry_ref_px),
            xycoords=("axes fraction", "data"), xytext=(8, display_offsets["entry"]),
            textcoords="offset points", ha="left", va="center",
            color="#e0f2fe" if entry_color == "#38bdf8" else "#cbd5e1", fontsize=8,
            fontweight="bold", clip_on=False,
            bbox=dict(boxstyle="round,pad=0.2", facecolor="#0c4a6e" if entry_color == "#38bdf8" else "#334155",
                      edgecolor=entry_color, alpha=0.95), zorder=10,
        )
    else:
        ax.text(1.01, 0.92, "ENTRY — N/A\n(no strategy setup)", transform=ax.transAxes,
                ha="left", va="top", color="#94a3b8", fontsize=8, clip_on=False,
                bbox=dict(boxstyle="round,pad=0.2", facecolor="#1e293b", edgecolor="#475569", alpha=0.9))

    # Horizontal SL/TP lines only for ACTIVE
    if active and signal.stop_loss is not None:
        ax.axhline(float(signal.stop_loss), color="#f87171", linestyle="--", linewidth=1.1,
                   label=f"SL {_fmt_px(float(signal.stop_loss))}")
    if active and signal.take_profit is not None:
        ax.axhline(float(signal.take_profit), color="#4ade80", linestyle="--", linewidth=1.1,
                   label=f"TP {_fmt_px(float(signal.take_profit))}")
    if active and getattr(signal, "take_profit_2", None) is not None:
        ax.axhline(float(signal.take_profit_2), color="#86efac", linestyle=":", linewidth=1.0, alpha=0.7,
                   label=f"TP2 {_fmt_px(float(signal.take_profit_2))}")

    # --- TP/SL forward boxes + arrow: ACTIVE only ---
    # Anchor = high-low span of last closed candle (contains "current" price in that bar)
    last_close = float(plot_df["close"].iloc[-1])
    last_high = float(plot_df["high"].iloc[-1])
    last_low = float(plot_df["low"].iloc[-1])
    last_x = chart_n - 1
    proj_x0 = last_x + 0.55
    proj_w = forward_pad - 0.7

    tp = float(signal.take_profit) if signal.take_profit is not None else None
    sl = float(signal.stop_loss) if signal.stop_loss is not None else None
    rr = signal.risk_reward_ratio
    # Prefer strategy entry if still relevant; else last close inside last candle range
    if entry_px is not None and active:
        anchor = float(entry_px)
    else:
        anchor = last_close

    if active and direction in ("long", "short") and (tp is not None or sl is not None):
        proj_alpha = 0.50
        # Optional: shade last candle range as price context
        ax.add_patch(Rectangle(
            (last_x - 0.45, last_low), 0.9, max(last_high - last_low, 1e-12),
            facecolor="#334155", edgecolor="#64748b", linewidth=0.8, alpha=0.25, zorder=0,
            label="last candle range",
        ))
        if tp is not None:
            y0, y1 = (anchor, tp) if tp >= anchor else (tp, anchor)
            if y1 > y0:
                ax.add_patch(Rectangle(
                    (proj_x0, y0), proj_w, y1 - y0,
                    facecolor="#22c55e", edgecolor="#4ade80", linewidth=1.2,
                    alpha=proj_alpha, zorder=1, label=f"TP {_fmt_px(tp)}",
                ))
                ax.text(
                    proj_x0 + proj_w * 0.5, tp, f"TP {_fmt_px(tp)}",
                    color="#bbf7d0", fontsize=8, fontweight="bold",
                    ha="center", va="bottom" if direction == "long" else "top", zorder=8,
                    bbox=dict(boxstyle="round,pad=0.15", facecolor="#14532d", edgecolor="#4ade80", alpha=0.85),
                )
        if sl is not None:
            y0, y1 = (anchor, sl) if sl >= anchor else (sl, anchor)
            if y1 > y0:
                ax.add_patch(Rectangle(
                    (proj_x0, y0), proj_w, y1 - y0,
                    facecolor="#ef4444", edgecolor="#f87171", linewidth=1.2,
                    alpha=proj_alpha, zorder=1, label=f"SL {_fmt_px(sl)}",
                ))
                ax.text(
                    proj_x0 + proj_w * 0.5, sl, f"SL {_fmt_px(sl)}",
                    color="#fecaca", fontsize=8, fontweight="bold",
                    ha="center", va="top" if direction == "long" else "bottom", zorder=8,
                    bbox=dict(boxstyle="round,pad=0.15", facecolor="#450a0a", edgecolor="#f87171", alpha=0.85),
                )
        if rr is not None:
            mid_y = (tp + sl) / 2.0 if (tp is not None and sl is not None) else anchor
            ax.text(
                proj_x0 + proj_w * 0.5, mid_y, f"R:R {float(rr):.2f}",
                color="#fde68a", fontsize=7, ha="center", va="center", zorder=8,
            )
        if tp is not None:
            ax.annotate(
                "",
                xy=(proj_x0 + proj_w * 0.92, tp),
                xytext=(proj_x0 + 0.12, anchor),
                arrowprops=dict(arrowstyle="->", color="#4ade80", lw=2.0, mutation_scale=14),
                zorder=8,
            )

    # Direction arrow on setup (active only)
    arrow_x = ex if ex is not None else sx
    arrow_y = float(entry_px) if entry_px is not None else (
        float(signal.signal_price) if signal.signal_price is not None else None
    )
    if arrow_x is not None and arrow_y is not None and direction in ("long", "short") and active:
        ymin, ymax = ax.get_ylim()
        span = (ymax - ymin) * 0.04 or arrow_y * 0.002
        if direction == "long":
            ax.annotate(
                "", xy=(arrow_x, arrow_y + span * 0.2), xytext=(arrow_x, arrow_y - span),
                arrowprops=dict(arrowstyle="->", color="#34d399", lw=2.2), zorder=7,
            )
            ax.text(arrow_x + 0.4, arrow_y, "LONG", color="#34d399", fontsize=9, fontweight="bold", zorder=7)
        else:
            ax.annotate(
                "", xy=(arrow_x, arrow_y - span * 0.2), xytext=(arrow_x, arrow_y + span),
                arrowprops=dict(arrowstyle="->", color="#fb7185", lw=2.2), zorder=7,
            )
            ax.text(arrow_x + 0.4, arrow_y, "SHORT", color="#fb7185", fontsize=9, fontweight="bold", zorder=7)

    ax.set_xlim(-0.5, x_right)
    title = f"{meta.symbol}  {meta.timeframe}  |  {meta.strategy_name}  |  {sig}  |  {status}  |  {manual_signal['classification']}"
    if has_open_candle:
        title += "  |  LIVE BAR"
    if title_extra:
        title += f"  |  {title_extra}"
    ax.set_title(title, color="#e2e8f0", fontsize=12, pad=10)
    ax.set_xlabel("Candle (display window) → forward projection", color="#94a3b8")
    ax.set_ylabel("Price", color="#94a3b8")
    ax.tick_params(colors="#94a3b8")
    for spine in ax.spines.values():
        spine.set_color("#334155")
    handles, labels = ax.get_legend_handles_labels()
    seen = set()
    uniq = []
    for h, lab in zip(handles, labels):
        if lab not in seen:
            seen.add(lab)
            uniq.append((h, lab))
    if uniq:
        ax.legend([u[0] for u in uniq], [u[1] for u in uniq], loc="upper left", fontsize=8,
                  facecolor="#1e293b", edgecolor="#334155", labelcolor="#e2e8f0")
    ax.grid(True, alpha=0.15, color="#475569")
    footer = f"run={meta.run_id}  analyzed={meta.candles_analyzed}  displayed={chart_n}  source={meta.data_source}"
    if has_open_candle:
        footer += "  |  includes in-progress candle (OHLCV may change)"
    if signal.reason:
        footer += f"  |  {str(signal.reason)[:90]}"
    footer += "  |  snapshot only — not continuously monitored"
    fig.text(0.5, 0.01, footer, ha="center", color="#64748b", fontsize=7)
    fig.tight_layout(rect=[0, 0.03, 0.80, 1])
    fig.savefig(path, facecolor=fig.get_facecolor(), bbox_inches="tight")
    plt.close(fig)
    if not path.exists() or path.stat().st_size < 100:
        raise RuntimeError(f"Chart write failed or empty: {path}")
    return path


def build_output_bundle(df, signal, symbol, timeframe, strategy_name, strategy_version, analysis_candles, chart_candles, data_source, output_dir, levels=None, vwap=None, extra_json=None, write_chart=True, write_csv=True, write_json=True):
    if str(signal.status.value if hasattr(signal.status, "value") else signal.status) == "PENDING_ENTRY" and signal.entry_index is None:
        # A detector may keep a provisional confirmation close for internal
        # risk math; it must not leak as an executable entry to the user.
        signal.entry_price = None
    signal = annotate_lifecycle(signal)
    manual_signal = classify_manual_signal(df, signal, strategy_name)
    signal.indicators = {
        **(signal.indicators or {}),
        "manual_signal": manual_signal,
        "is_active_opportunity": bool(manual_signal["is_actionable"]),
        "presentation_mode": manual_signal["classification"].lower(),
    }
    out_dir = Path(output_dir)
    if write_json or write_csv or write_chart:
        ensure_dir(out_dir)
    run_id = make_run_id(symbol, timeframe, strategy_name)
    ts = datetime.now(timezone.utc).isoformat()
    chart_n = min(chart_candles, len(df))
    open_candle_included = bool(getattr(df, "attrs", {}).get("open_candle_included", False))
    closed_candles_used = int(getattr(df, "attrs", {}).get("closed_candles_used", len(df) - int(open_candle_included)))
    open_candle_timestamp = getattr(df, "attrs", {}).get("open_candle_timestamp")
    meta = RunMeta(
        symbol=symbol, timeframe=timeframe, strategy_name=strategy_name,
        strategy_version=strategy_version, analysis_candles=analysis_candles,
        chart_candles=chart_candles, data_candles_used=len(df),
        data_source=data_source, run_id=run_id, timestamp_utc=ts,
        chart_path=str(out_dir / f"{run_id}.png"),
        json_path=str(out_dir / f"{run_id}.json"),
        csv_path=str(out_dir / f"{run_id}.csv"),
        candles_requested=analysis_candles,
        candles_received=int(getattr(df, "attrs", {}).get("candles_received", len(df))),
        candles_valid=len(df), candles_analyzed=len(df), candles_displayed=chart_n,
        closed_candles_used=closed_candles_used,
        open_candle_included=open_candle_included,
        open_candle_timestamp=open_candle_timestamp,
    )
    output_extra = dict(extra_json or {})
    output_extra["manual_signal"] = manual_signal
    output_extra["candle_state"] = {
        "open_candle_included": open_candle_included,
        "open_candle_timestamp": open_candle_timestamp,
        "closed_candles_used": closed_candles_used,
        "note": "The current candle is still forming; its OHLCV values and derived signal can change until close." if open_candle_included else "No current forming candle was included.",
    }
    json_path = save_json(meta, signal, output_extra) if write_json else None
    csv_path = None
    chart_path = None
    if write_csv:
        csv_path = save_csv(df, signal, strategy_name, Path(meta.csv_path), manual_signal=manual_signal)
    if write_chart:
        chart_path = render_chart(df, signal, meta, levels=levels, vwap=vwap)
    else:
        meta.chart_path = ""
    return {
        "run_id": run_id,
        "run_dir": str(out_dir),
        "json_path": str(json_path) if json_path else "",
        "csv_path": str(csv_path) if csv_path else "",
        "chart_path": str(chart_path) if chart_path else "",
        "signal": signal.to_dict(),
        "manual_signal": manual_signal,
        "meta": meta.to_dict(),
    }
