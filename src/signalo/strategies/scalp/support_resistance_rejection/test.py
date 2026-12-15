"""Interactive / CLI runner for support_resistance_rejection — detect or backtest mode."""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from signalo.strategies.scalp.support_resistance_rejection.strategy import run_strategy
from signalo.strategies.scalp.support_resistance_rejection.detector import detect_sr_rejection, DEFAULT_PARAMS
from signalo.strategies.scalp.common.backtest import run_backtest
from signalo.strategies.scalp.common.models import DetectionStatus


def _prompt(label, default):
    try:
        value = input(f"{label} [{default}]: ").strip()
    except EOFError:
        value = ""
    return value or default


def fetch_data(symbol, timeframe, n, include_current=False):
    from signalo.strategies.scalp.common.data_access import (
        fetch_closed_ohlcv, fetch_scalp_ohlcv, validate_timeframe,
    )
    validate_timeframe(timeframe)
    fetch = fetch_scalp_ohlcv if include_current else fetch_closed_ohlcv
    df = fetch(symbol.upper(), timeframe, n, source="binance")
    return df, "binance"


def _signal_fn_factory(params):
    """Build sequential signal_fn for backtest: only emit at bar i if setup confirms on i."""
    def signal_fn(frame, i):
        if i < 50:
            return None
        sub = frame.iloc[: i + 1].copy()
        sig = detect_sr_rejection(sub, params)
        if sig.status != DetectionStatus.VALID:
            return None
        if sig.signal_index is not None and sig.signal_index != i:
            # Only act when confirmation is on this bar (avoid re-firing old setups)
            return None
        if sig.direction not in ("long", "short") or sig.stop_loss is None or sig.take_profit is None:
            return None
        return {
            "direction": sig.direction,
            "stop": float(sig.stop_loss),
            "target": float(sig.take_profit),
            "signal_index": i,
        }
    return signal_fn


def main():
    parser = argparse.ArgumentParser(description="S/R Rejection")
    parser.add_argument("--symbol")
    parser.add_argument("--timeframe")
    parser.add_argument("--analysis-candles", type=int)
    parser.add_argument("--chart-candles", type=int)
    parser.add_argument("--output-dir", default="results/scalp/support_resistance_rejection")
    parser.add_argument("--fast", action="store_true", help="JSON only — skip PNG/CSV for low latency scalp feedback")
    parser.add_argument("--mode", choices=["detect", "backtest"], default="detect",
                        help="detect=current signal; backtest=historical simulation")
    parser.add_argument("--max-hold-bars", type=int, default=30)
    parser.add_argument("--fee-pct", type=float, default=0.04)
    parser.add_argument("--slippage-pct", type=float, default=0.02)
    args = parser.parse_args()

    interactive = not any((args.symbol, args.timeframe, args.analysis_candles is not None, args.chart_candles is not None))
    if interactive:
        print("=== Scalp: S/R Rejection ===\n")
        symbol = _prompt("Symbol (e.g. BTCUSDT)", "BTCUSDT")
        timeframe = _prompt("Timeframe (e.g. 5m, 15m)", "5m")
        analysis = int(_prompt("Analysis candles", "500"))
        chart = int(_prompt("Chart candles", "80"))
        mode = _prompt("Mode (detect/backtest)", args.mode)
    else:
        symbol = (args.symbol or "BTCUSDT").upper()
        timeframe = args.timeframe or "5m"
        analysis = args.analysis_candles if args.analysis_candles is not None else 500
        chart = args.chart_candles if args.chart_candles is not None else 80
        mode = args.mode

    from signalo.strategies.scalp.common.data_access import validate_timeframe, DataAccessError
    try:
        info = validate_timeframe(timeframe)
        timeframe = info.get("canonical") or info.get("timeframe") or timeframe
    except DataAccessError as e:
        print(f"INVALID_TIMEFRAME: {e}", file=sys.stderr)
        return 1
    if analysis < 40 or chart < 10:
        print("analysis-candles must be >= 40 and chart-candles >= 10", file=sys.stderr)
        return 1

    try:
        live_detect = mode != "backtest"
        suffix = " closed candles + current forming candle (when available)" if live_detect else " closed candles"
        print(f"\nFetching {analysis}{suffix} for {symbol} {timeframe}...")
        df, source = fetch_data(symbol, timeframe, analysis, include_current=live_detect)
        if df.empty:
            print("Empty data from API", file=sys.stderr)
            return 1
        current_note = " including current open candle" if df.attrs.get("open_candle_included") else " (closed candles only; current candle unavailable)" if live_detect else " (closed candles only)"
        print(f"Received {len(df)} candles from {source}{current_note}")

        if mode == "backtest":
            print("Running historical backtest (no look-ahead; entry=next open)...")
            res = run_backtest(
                df,
                _signal_fn_factory(None),
                fee_pct=args.fee_pct,
                slippage_pct=args.slippage_pct,
                max_hold_bars=args.max_hold_bars,
            )
            summary = res.to_dict()
            out_dir = Path(args.output_dir)
            out_dir.mkdir(parents=True, exist_ok=True)
            from datetime import datetime, timezone
            ts = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S_%f")[:-3] + "Z"
            path = out_dir / f"{symbol}_{timeframe}_support_resistance_rejection_backtest_{ts}.json"
            payload = {
                "mode": "backtest",
                "symbol": symbol,
                "timeframe": timeframe,
                "candles": len(df),
                "fee_pct": args.fee_pct,
                "slippage_pct": args.slippage_pct,
                "max_hold_bars": args.max_hold_bars,
                "result": summary,
                "disclaimer": "Simulated results only; not proof of profitability",
            }
            path.write_text(json.dumps(payload, indent=2, default=str), encoding="utf-8")
            print(f"\nBacktest summary:")
            print(f"  signals={summary.get('total_signals')} executed={summary.get('executed_trades')} closed={summary.get('closed_trades')}")
            print(f"  wins={summary.get('winning_trades')} losses={summary.get('losing_trades')} time_exits={summary.get('time_exits')} open={summary.get('open_trades')}")
            print(f"  win_rate={summary.get('win_rate')} net_pct={summary.get('net_profit_pct')} pf={summary.get('profit_factor')}")
            print(f"  max_dd={summary.get('max_drawdown_pct')}")
            for n in summary.get("notes") or []:
                print(f"  note: {n}")
            print(f"\nJSON: {path}")
            return 0

        print("Running detection...")
        result = run_strategy(
            df=df, symbol=symbol, timeframe=timeframe,
            analysis_candles=analysis, chart_candles=chart,
            write_chart=not args.fast,
            write_csv=not args.fast,
            data_source=source, output_dir=args.output_dir,
            fee_pct=args.fee_pct, slippage_pct=args.slippage_pct,
        )
        sig = result["signal"]
        manual = result["manual_signal"]
        print(f"\nSignal: {sig.get('signal')}  Status: {sig.get('status')}")
        print(f"Manual signal: {manual.get('classification')} — {manual.get('label_fa')}")
        print(f"Current price: {manual.get('current_price')}  Strategy entry reference: {manual.get('entry_reference_price')} ({manual.get('entry_reference_kind')})")
        print(f"Reason: {sig.get('reason')}")
        if manual.get("is_actionable") and sig.get("entry_price") is not None:
            print(f"Entry: {sig['entry_price']}  SL: {sig['stop_loss']}  TP: {sig['take_profit']}  RR: {sig.get('risk_reward_ratio')}")
            print(f"signal_ts={sig.get('signal_timestamp')}  entry_ts={sig.get('entry_timestamp')}")
        print(f"\nJSON:  {result['json_path']}")
        print(f"CSV:   {result['csv_path']}")
        print(f"Chart: {result['chart_path']}")
        return 0
    except Exception as exc:
        print(f"FAILED: {type(exc).__name__}: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
