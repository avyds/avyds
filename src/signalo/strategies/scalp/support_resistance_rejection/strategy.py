"""support_resistance_rejection strategy runner with entry-gap risk finalization."""
from __future__ import annotations

from pathlib import Path
from typing import Any

import pandas as pd

from signalo.strategies.scalp.support_resistance_rejection.detector import detect_sr_rejection, DEFAULT_PARAMS
from signalo.strategies.scalp.common.output import build_output_bundle
from signalo.strategies.scalp.common.execution import finalize_signal_for_execution
from signalo.strategies.scalp.common.risk import DEFAULT_FEE_PCT, DEFAULT_SLIPPAGE_PCT

STRATEGY_NAME = "support_resistance_rejection"
STRATEGY_VERSION = "1.1.0"


def run_strategy(
    df: pd.DataFrame,
    symbol: str,
    timeframe: str,
    analysis_candles: int,
    chart_candles: int,
    data_source: str = "binance",
    output_dir: str | Path = "results/scalp/support_resistance_rejection",
    params: dict | None = None,
    fee_pct: float = DEFAULT_FEE_PCT,
    slippage_pct: float = DEFAULT_SLIPPAGE_PCT,
    write_chart: bool = True,
    write_csv: bool = True,
    write_json: bool = True,
    preset: str = "strict",
) -> dict[str, Any]:
    signal = detect_sr_rejection(df, params, preset=preset)
    from signalo.strategies.scalp.support_resistance_rejection.detector import _params

    p = _params(params, preset)
    min_rr = float(p.get("min_rr", 1.2))
    signal = finalize_signal_for_execution(
        signal, df,
        fee_pct=fee_pct,
        slippage_pct=slippage_pct,
        min_rr=min_rr,
        max_cost_pct=0.15,
    )
    extra = {"default_params": DEFAULT_PARAMS, "execution": {"fee_pct": fee_pct, "slippage_pct": slippage_pct}}
    kwargs = dict(
        df=df, signal=signal, symbol=symbol, timeframe=timeframe,
        strategy_name=STRATEGY_NAME, strategy_version=STRATEGY_VERSION,
        analysis_candles=analysis_candles, chart_candles=chart_candles,
        data_source=data_source, output_dir=output_dir, extra_json=extra,
    )
    kwargs["levels"] = signal.related_levels or []
    kwargs["write_chart"] = write_chart
    kwargs["write_csv"] = write_csv
    kwargs["write_json"] = write_json
    return build_output_bundle(**kwargs)
