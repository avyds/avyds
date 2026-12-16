from __future__ import annotations
import argparse, json, math, time
from pathlib import Path
import numpy as np
import pandas as pd

from signalo.core.data_pipeline import CandleCrawler, MarketParser, run_stamp
from signalo.core.models import ForecastEngine, accepted_predictions
from signalo.core.indi import IndicatorPredictor
from signalo.cli import session_filter
from signalo.intelligence.data_quality import assess_data_quality
from signalo.intelligence.target_engine import build_targets
from signalo.intelligence.walk_forward import walk_forward_splits
from signalo.intelligence.probability_engine import probabilities_from_predictions
from signalo.intelligence.uncertainty_engine import estimate_uncertainty
from signalo.runners.fasttest_final import signals, backtest
from signalo.core.cost_model import CostModel
from signalo.core.strategy_registry import load_registry
from signalo.paths import REGISTRY_JSON, SAMPLE_CRYPTO_CSV

ANALYSES = ("technical", "fundamental", "candle_pattern", "indicator")
METHODS = ("ml", "dl")
# Minimum number of usable candles for model execution; the combined API
# validates against this before writing finance artifacts (#37).
MIN_ANALYSIS_CANDLES = 80


def ask(label, default):
    value = input(f"{label} [{default}]: ").strip()
    return value or str(default)


def ask_int(label, default, minimum=100, maximum=50000):
    while True:
        try:
            value = int(ask(label, default))
            if minimum <= value <= maximum:
                return value
        except ValueError:
            pass
        print(f"Enter a number between {minimum} and {maximum}.")


def normalize_focus(value):
    aliases = {"candle": "candle_pattern", "pattern": "candle_pattern", "indi": "indicator"}
    values = [aliases.get(x.strip().lower(), x.strip().lower()) for x in value.split(",") if x.strip()]
    return [x for x in values if x in ANALYSES] or list(ANALYSES)


def timeframe_hours(timeframe):
    text = str(timeframe).lower().strip()
    try:
        n, unit = int(text[:-1]), text[-1]
        return n / 60 if unit == "m" else n if unit == "h" else n * 24 if unit == "d" else 1
    except Exception:
        return 1


def model_weight(category, method, timeframe):
    """Configuration-driven prior weights; empirical performance is applied later."""
    h = timeframe_hours(timeframe)
    if category == "fundamental" and h < 4:
        return 0.0
    base = {"technical": 0.30, "candle_pattern": 0.24, "indicator": 0.16, "fundamental": 0.14}.get(category, 0.1)
    # Technical and candle pattern receive higher prior than a single indicator.
    method_factor = 1.0 if method == "ml" else 0.95
    return base * method_factor


def performance_weight(result):
    accuracy = float(result.get("direction_accuracy", 0.0) or 0.0)
    passed = 1.0 if result.get("passed") is True else 0.0
    # Accuracy is a bounded performance proxy, never the only decision criterion.
    return max(0.0, passed * (0.25 + 0.75 * min(1.0, max(0.0, accuracy))))


def strategy_weight(win_rate, passed=True):
    return (max(0.0, min(1.0, float(win_rate))) ** 2) if passed else 0.0


def load_market_data(market, symbol, timeframe, candles, output_dir, raw_csv=None):
    if raw_csv:
        return pd.read_csv(raw_csv), "local_csv"
    try:
        df = CandleCrawler().get_klines(market, symbol, timeframe, candles)
        return df, df.attrs.get("data_source", "provider")
    except Exception as exc:
        # Explicit, auditable local fallback only; no synthetic market data is created.
        fallback = SAMPLE_CRYPTO_CSV
        if market.lower() == "crypto" and fallback.exists():
            return pd.read_csv(fallback).tail(candles), f"local_fallback:{fallback.name}; provider_error:{exc}"
        raise


def validate_model(result):
    try:
        return bool(result.get("passed") is True and np.isfinite(float(result.get("prediction"))) and np.isfinite(float(result.get("direction_accuracy", 0))))
    except Exception:
        return False


def risk_levels(df, decision, expected_return, capital=None, risk_profile="medium"):
    close = pd.to_numeric(df["close"], errors="coerce").dropna()
    current = float(close.iloc[-1])
    high = pd.to_numeric(df.get("high", df["close"]), errors="coerce")
    low = pd.to_numeric(df.get("low", df["close"]), errors="coerce")
    prev = close.shift(1)
    true_range = pd.concat([(high - low).abs(), (high - prev).abs(), (low - prev).abs()], axis=1).max(axis=1).dropna()
    atr = float(true_range.tail(14).mean()) if len(true_range) else current * .02
    atr = max(atr, current * .002)
    risk_multiplier = {"very_low": 1.0, "low": 1.25, "medium": 1.5, "high": 1.8, "very_high": 2.2}.get(str(risk_profile).lower(), 1.5)
    stop_distance = atr * risk_multiplier
    stop = current - stop_distance if decision == "LONG" else current + stop_distance if decision == "SHORT" else current - stop_distance
    move = abs(float(expected_return or 0.0))
    move = max(move, atr / current * 1.5)
    if decision == "LONG": targets = [current * (1 + move), current * (1 + move * 1.75), current * (1 + move * 2.5)]
    elif decision == "SHORT": targets = [current * (1 - move), current * (1 - move * 1.75), current * (1 - move * 2.5)]
    else: targets = [current, current, current]
    max_risk_fraction = {"very_low": .005, "low": .0075, "medium": .01, "high": .0125, "very_high": .015}.get(str(risk_profile).lower(), .01)
    leverage_cap = {"very_low": 1.0, "low": 1.0, "medium": 2.0, "high": 3.0, "very_high": 5.0}.get(str(risk_profile).lower(), 2.0)
    notional = float(capital or 0.0)
    risk_budget = notional * max_risk_fraction
    suggested_leverage = 1.0 if risk_budget <= 0 else min(leverage_cap, max(1.0, risk_budget / max(stop_distance / current * notional, 1e-12)))
    return {"current_price": current, "atr": atr, "stop_loss": stop, "targets": {"target_1": targets[0], "target_2": targets[1], "target_3": targets[2]}, "risk_reward_reference": move / max(stop_distance / current, 1e-12), "risk_profile": risk_profile, "risk_budget_fraction": max_risk_fraction, "risk_budget_amount": risk_budget, "position_notional": notional, "suggested_leverage": suggested_leverage, "leverage_cap": leverage_cap, "method": "ATR-based risk sizing; leverage is capped and never a guarantee", "status": "actionable_only_after_user_review"}


def suggested_assets(market):
    market = str(market).lower()
    if market == "crypto": return ["BTCUSDT", "ETHUSDT", "BNBUSDT", "SOLUSDT", "XRPUSDT"]
    if market == "forex": return ["EURUSD=X", "GBPUSD=X", "USDJPY=X", "USDCHF=X", "AUDUSD=X"]
    return ["SPY", "QQQ", "GLD", "IWM", "DIA"]


def run_analysis(market, symbol, timeframe, candles, focus, output_dir="fasttest_final2_output", raw_csv=None, session="utc", capital=None, risk_profile="medium"):

    started = time.time()
    out = Path(output_dir); out.mkdir(parents=True, exist_ok=True)
    df, source = load_market_data(market, symbol, timeframe, candles, out, raw_csv)
    df = session_filter(df, session)
    quality = assess_data_quality(df)
    if len(df) < MIN_ANALYSIS_CANDLES:
        raise ValueError(f"At least {MIN_ANALYSIS_CANDLES} candles are required for model execution.")
    run_id = run_stamp(symbol)
    parser = MarketParser(df, window=min(32, max(10, len(df) // 10)), symbol=symbol, run_id=run_id)
    datasets = parser.build_all(out)
    engine = ForecastEngine(df, window=parser.window)
    model_results = {}
    for method in METHODS:
        for category in focus:
            key = f"{method}_{category}"
            try:
                if category == "indicator":
                    result = IndicatorPredictor(parser.window).predict(df, method)[method]
                else:
                    result = getattr(engine, category)(method)
                result = dict(result)
                result["accepted"] = validate_model(result)
                result["prior_weight"] = model_weight(category, method, timeframe)
                result["performance_weight"] = performance_weight(result)
                result["final_weight_raw"] = result["prior_weight"] * result["performance_weight"]
                model_results[key] = result
            except Exception as exc:
                model_results[key] = {"accepted": False, "passed": False, "error": str(exc), "prior_weight": 0.0, "performance_weight": 0.0, "final_weight_raw": 0.0}
    current = float(df.close.iloc[-1])
    accepted = {k: v for k, v in model_results.items() if v.get("accepted")}
    model_denominator = sum(v["final_weight_raw"] for v in accepted.values())
    model_pred = float(sum(float(v["prediction"]) * v["final_weight_raw"] for v in accepted.values()) / model_denominator) if model_denominator else None
    model_direction_return = (model_pred - current) / current if model_pred is not None and current else None
    model_probs = probabilities_from_predictions([v["prediction"] for v in accepted.values()], current) if accepted else {"long": 1/3, "short": 1/3, "flat": 1/3}
    model_uncertainty = estimate_uncertainty([v["prediction"] for v in accepted.values()]) if accepted else {"expected_return": None, "uncertainty": None, "interval": None}

    strategy_rows = []
    registry = load_registry(REGISTRY_JSON)
    cost = CostModel()
    for strategy in registry:
        try:
            sig = signals(df, strategy)
            bt = backtest(df, sig, cost)
            win_rate = float(bt.get("win_rate", 0.0))
            last_signal = int(sig[-1]) if len(sig) else 0
            row = {"strategy_id": strategy["strategy_id"], "strategy": strategy["name"], "family": strategy["family"], "prediction": float(current * (1 + last_signal * max(abs(bt.get("average_trade", 0.0)), 0.0001))), "signal": last_signal, "win_rate": win_rate, "return": float(bt["return"]), "sharpe": float(bt["sharpe"]), "max_drawdown": float(bt["max_drawdown"]), "trades": int(bt["trades"]), "passed": bool(bt["trades"] >= 5 and np.isfinite(bt["return"])), "weight_raw": strategy_weight(win_rate, bt["trades"] >= 5), "source": strategy.get("source", [])}
            strategy_rows.append(row)
        except Exception as exc:
            strategy_rows.append({"strategy_id": strategy.get("strategy_id"), "strategy": strategy.get("name"), "passed": False, "error": str(exc), "weight_raw": 0.0})
    # Optional legacy research charts for the best passed strategies. These are
    # PNG artifacts for local/CLI use only; the SaaS worker never imports them.
    charts_dir = out / "charts"
    chart_candidates = sorted(
        (row for row in strategy_rows if row.get("passed")),
        key=lambda row: (float(row.get("win_rate") or 0), float(row.get("return") or 0)),
        reverse=True,
    )[:5]
    for row in chart_candidates:
        strategy = next((item for item in registry if item.get("strategy_id") == row.get("strategy_id")), None)
        if strategy is None:
            continue
        try:
            from signalo.core.strategy_charts import render_strategy_backtest_chart

            sig = signals(df, strategy)
            bt = backtest(df, sig, cost)
            chart_path = charts_dir / f"{strategy['strategy_id']}_{symbol}_{timeframe}.png"
            row["chart_path"] = render_strategy_backtest_chart(
                df, sig, bt, chart_path,
                title=f"{strategy['name']} · {symbol} · {timeframe}",
            )
        except Exception:
            row["chart_path"] = ""
    strategy_denominator = sum(x["weight_raw"] for x in strategy_rows if x.get("passed"))
    strategy_pred = float(sum(x["prediction"] * x["weight_raw"] for x in strategy_rows if x.get("passed")) / strategy_denominator) if strategy_denominator else None
    strategy_direction_return = (strategy_pred - current) / current if strategy_pred is not None else None

    # Ensemble uses only explicitly accepted models and strategies, then normalizes weights.
    components = []
    for key, value in accepted.items():
        components.append({"source": key, "kind": "model", "category": value.get("kind", key.split("_", 1)[-1]), "method": value.get("method", key.split("_", 1)[0]), "prediction": float(value["prediction"]), "weight_raw": float(value["final_weight_raw"]), "direction_accuracy": float(value.get("direction_accuracy", 0.0))})
    for value in strategy_rows:
        if value.get("passed"):
            components.append({"source": value["strategy_id"], "kind": "strategy", "category": value["family"], "prediction": value["prediction"], "weight_raw": value["weight_raw"], "win_rate": value["win_rate"]})
    total_weight = sum(x["weight_raw"] for x in components)
    for x in components:
        x["weight"] = x["weight_raw"] / total_weight if total_weight else 0.0
    ensemble_prediction = float(sum(x["prediction"] * x["weight"] for x in components)) if total_weight else None
    ensemble_return = (ensemble_prediction - current) / current if ensemble_prediction is not None and current else None
    probs = probabilities_from_predictions([x["prediction"] for x in components], current) if components else model_probs
    direction = "LONG" if probs["long"] > max(probs["short"], probs["flat"]) else "SHORT" if probs["short"] > probs["flat"] else "WAIT"
    final_decision = direction if components and quality.score >= .8 else "NO_TRADE"
    risk_plan = risk_levels(df, final_decision, ensemble_return, capital=capital, risk_profile=risk_profile)
    report = {"run_id": run_id, "market": market, "symbol": symbol, "timeframe": timeframe, "focus": focus, "data_source": source, "candles": len(df), "data_quality": quality.to_dict(), "models": model_results, "accepted_models": list(accepted), "strategies": strategy_rows, "accepted_strategies": [x["strategy_id"] for x in strategy_rows if x.get("passed")], "weights": components, "model_ensemble_prediction": model_pred, "strategy_ensemble_prediction": strategy_pred, "ensemble_prediction": ensemble_prediction, "decision": final_decision, "probabilities": probs, "expected_return": ensemble_return, "uncertainty": model_uncertainty.get("uncertainty"), "risk_plan": risk_plan, "validation": {"data_quality": quality.score, "walk_forward_folds": len(walk_forward_splits(len(df), max(40, len(df)//2), max(10, len(df)//10))), "leakage_policy": "past-only features and next-bar execution", "accepted_model_count": len(accepted), "accepted_strategy_count": len([x for x in strategy_rows if x.get("passed")])}, "warnings": ["Fundamental prior weight is zero below 4h; available fields are market-data proxies, not audited fundamentals.", "Backtest is historical evidence, not a guarantee of future profit.", "Leverage is a capped risk-sizing estimate, not a recommendation to use leverage."], "duration_seconds": time.time() - started}
    (out / "fasttest_final2_result.json").write_text(json.dumps(report, ensure_ascii=False, indent=2, default=str), encoding="utf-8")
    return report


def print_report(report):
    print("=" * 76)
    print("FASTTEST FINAL2 | INTERACTIVE MODEL + STRATEGY ENSEMBLE")
    print("=" * 76)
    print(f"Run: {report['run_id']} | {report['market']} | {report['symbol']} | {report['timeframe']} | candles={report['candles']}")
    print(f"Data quality: {report['data_quality']['score']:.2f} | accepted models: {len(report['accepted_models'])} | accepted strategies: {len(report['accepted_strategies'])}")
    print("-" * 76)
    print(f"Decision: {report['decision']} | ensemble prediction: {report['ensemble_prediction']} | expected return: {report['expected_return']}")
    risk = report.get("risk_plan", {})
    if risk:
        print(f"Current: {risk.get('current_price')} | ATR: {risk.get('atr')} | Stop-loss: {risk.get('stop_loss')}")
        targets = risk.get("targets", {})
        print(f"Targets: T1={targets.get('target_1')} T2={targets.get('target_2')} T3={targets.get('target_3')} | Suggested leverage: {risk.get('suggested_leverage')}x | position notional: {risk.get('position_notional')}")
    print(f"Probabilities: LONG={report['probabilities']['long']:.3f} SHORT={report['probabilities']['short']:.3f} FLAT={report['probabilities']['flat']:.3f}")
    print("-" * 76)
    print(f"{'Component':<28}{'Kind':<10}{'Raw weight':>12}{'Weight':>12}")
    for x in sorted(report['weights'], key=lambda z: z['weight'], reverse=True):
        print(f"{x['source']:<28}{x['kind']:<10}{x['weight_raw']:>12.4f}{x['weight']:>12.2%}")
    print("-" * 76)
    print("Accepted strategies:", ", ".join(report.get("accepted_strategies", [])) or "none")
    print("Validation:", report["validation"])
    print("Warnings:")
    for warning in report["warnings"]:
        print("  -", warning)
    print(f"JSON: {Path(report.get('output_dir', 'fasttest_final2_output')) / 'fasttest_final2_result.json'}")


def run_interactive():
    print("\nFastTest Final 2 input. Press Enter to use the default.\n")
    market = ask("Market (crypto/forex/stock)", "crypto").lower()
    default_symbol = "BTCUSDT" if market == "crypto" else "EURUSD=X" if market == "forex" else "SPY"
    symbol = ask("Coin or stock symbol", default_symbol)
    timeframe = ask("Timeframe (for example 15m, 1h, 4h, 1d)", "4h")
    candles = ask_int("Number of candles", 1000)
    focus = normalize_focus(ask("Analysis focus (technical,fundamental,candle_pattern,indicator)", ",".join(ANALYSES)))
    session = ask("Trading session (utc/new_york/london/tokyo)", "utc")
    output_dir = ask("Output directory", "fasttest_final2_output")
    print("Fetching data and running validated models and strategies...\n")
    risk_profile = ask("Risk profile (very_low/low/medium/high/very_high)", "medium")
    capital = float(ask("Trading capital (optional)", "0"))
    report = run_analysis(market, symbol, timeframe, candles, focus, output_dir=output_dir, session=session, capital=capital, risk_profile=risk_profile)
    report["output_dir"] = output_dir
    print_report(report)
    return report


def main():
    parser = argparse.ArgumentParser(description="Interactive ML/DL and strategy ensemble validator")
    parser.add_argument("--non-interactive", action="store_true")
    parser.add_argument("--risk-profile", default="medium")
    parser.add_argument("--capital", type=float, default=0.0)
    parser.add_argument("--market", default="crypto"); parser.add_argument("--symbol", default="BTCUSDT"); parser.add_argument("--timeframe", default="4h"); parser.add_argument("--candles", type=int, default=1000); parser.add_argument("--focus", default=",".join(ANALYSES)); parser.add_argument("--output-dir", default="fasttest_final2_output"); parser.add_argument("--raw-csv")
    args = parser.parse_args()
    if args.non_interactive:
        report = run_analysis(args.market, args.symbol, args.timeframe, args.candles, normalize_focus(args.focus), args.output_dir, args.raw_csv, capital=args.capital, risk_profile=args.risk_profile)
        report["output_dir"] = args.output_dir; print_report(report)
    else:
        run_interactive()

if __name__ == "__main__":
    main()
