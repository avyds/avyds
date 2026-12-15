"""Optional PNG charts for the rule-based backtest strategies.

These charts are a legacy/research artifact only. The SaaS worker never imports
this module; matplotlib is imported lazily so the core package stays usable in a
slim worker image.
"""
from __future__ import annotations

from pathlib import Path
from typing import Any, Sequence

import numpy as np
import pandas as pd


def backtest_chart_points(df: pd.DataFrame, signal: Sequence[float],
                          backtest: dict[str, Any]) -> dict[str, Any]:
    """Return compact series used by tests or a future web chart."""
    positions = pd.Series(signal, index=df.index).replace([np.inf, -np.inf], 0).fillna(0)
    equity_raw = backtest.get("equity")
    returns_raw = backtest.get("returns")
    equity = np.asarray(equity_raw if equity_raw is not None else [], dtype=float)
    returns = np.asarray(returns_raw if returns_raw is not None else [], dtype=float)
    peak = np.maximum.accumulate(equity) if len(equity) else equity
    drawdown = equity / peak - 1 if len(equity) and np.all(peak != 0) else equity
    changes = positions.diff().fillna(positions)
    markers = []
    for index in np.flatnonzero(changes.to_numpy() != 0):
        markers.append({
            "index": int(index),
            "side": "long" if float(positions.iloc[index]) > 0 else "short" if float(positions.iloc[index]) < 0 else "flat",
            "time": str(df["open_time"].iloc[index]) if "open_time" in df.columns else None,
            "price": float(df["close"].iloc[index]),
        })
    return {
        "close": [float(value) for value in df["close"].astype(float).to_numpy()],
        "equity": [float(value) for value in equity],
        "drawdown": [float(value) for value in drawdown],
        "returns": [float(value) for value in returns],
        "markers": markers[:200],
    }


def render_strategy_backtest_chart(df: pd.DataFrame, signal: Sequence[float],
                                   backtest: dict[str, Any], path: str | Path,
                                   title: str = "Strategy backtest") -> str:
    """Render a two-panel price/equity chart and return the PNG path."""
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    out = Path(path)
    out.parent.mkdir(parents=True, exist_ok=True)
    data = backtest_chart_points(df, signal, backtest)
    close = np.asarray(data["close"], dtype=float)
    equity = np.asarray(data["equity"], dtype=float)
    drawdown = np.asarray(data["drawdown"], dtype=float)
    x = np.arange(len(close))

    fig, (price_ax, equity_ax) = plt.subplots(
        2, 1, figsize=(14, 8), sharex=True,
        gridspec_kw={"height_ratios": [2, 1]},
    )
    fig.patch.set_facecolor("#0f172a")
    for axis in (price_ax, equity_ax):
        axis.set_facecolor("#0f172a")
        axis.tick_params(colors="#cbd5e1")
        axis.grid(True, color="#334155", alpha=0.3)
        for spine in axis.spines.values():
            spine.set_color("#475569")

    price_ax.plot(x, close, color="#e2e8f0", linewidth=1.2, label="Close")
    for marker in data["markers"]:
        index = marker["index"]
        if index >= len(close):
            continue
        color = "#34d399" if marker["side"] == "long" else "#fb7185"
        marker_shape = "^" if marker["side"] == "long" else "v"
        price_ax.scatter([index], [marker["price"]], marker=marker_shape, s=40,
                         color=color, edgecolors="#0f172a", linewidth=0.5, zorder=5)
    price_ax.set_title(title, color="#f8fafc", loc="left", fontsize=12, weight="bold")
    price_ax.set_ylabel("Price", color="#cbd5e1")

    if len(equity):
        equity_ax.plot(x[:len(equity)], equity, color="#38bdf8", linewidth=1.4, label="Equity")
        equity_ax.fill_between(
            x[:len(drawdown)], equity[:len(drawdown)],
            equity[:len(drawdown)] * (1 + drawdown[:len(drawdown)]),
            color="#fb7185", alpha=0.15, label="Drawdown",
        )
    equity_ax.set_ylabel("Equity / Drawdown", color="#cbd5e1")
    equity_ax.set_xlabel("Bar", color="#cbd5e1")

    handles, labels = price_ax.get_legend_handles_labels()
    if handles:
        price_ax.legend(handles, labels, loc="upper left", facecolor="#111827",
                        edgecolor="#475569", labelcolor="#e2e8f0", fontsize=8)
    fig.tight_layout()
    fig.savefig(out, dpi=140, facecolor=fig.get_facecolor())
    plt.close(fig)
    return str(out)
