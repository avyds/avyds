import argparse
import json
from pathlib import Path

from signalo.finance.engine import analyze_finances
from signalo.finance.reporting import terminal
from signalo.runners.fasttest_final2 import run_analysis, suggested_assets


def ask(label, default):
    return input(f"{label} [{default}]: ").strip() or str(default)


def choose_timeframe(horizon_months, requested=None):
    if requested and requested.lower() != "auto":
        return requested
    if horizon_months <= 1:
        return "15m"
    if horizon_months <= 3:
        return "1h"
    if horizon_months <= 12:
        return "4h"
    return "1d"


def market_bucket(market):
    market = market.lower()
    return "stocks" if market in {"stock", "stocks"} else market


def print_stage(number, title, detail=""):
    line = f"[STEP {number}] {title}"
    print(line + (f": {detail}" if detail else ""))


def build_finance_input(args):
    interactive = not args.non_interactive
    def number(name, default, cast=float):
        value = getattr(args, name, None)
        if value is not None: return cast(value)
        return cast(ask(name.replace("_", " ").title(), default)) if interactive else cast(default)
    def text(name, default):
        value = getattr(args, name, None)
        return value if value is not None else (ask(name.replace("_", " ").title(), default) if interactive else default)
    return {
        "budget": number("budget", 500000000), "currency": text("currency", "IRR"),
        "monthly_income": number("monthly_income", 60000000), "monthly_expenses": number("monthly_expenses", 30000000),
        "daily_expenses": number("daily_expenses", 0), "annual_expenses": number("annual_expenses", 0),
        "debt": number("debt", 0), "monthly_debt_payment": number("monthly_debt_payment", 0),
        "emergency_fund": number("emergency_fund", 0), "risk_tolerance": text("risk", "medium"),
        "investment_horizon_months": int(number("horizon_months", 36, int)),
        "preferred_markets": [text("preferred_market", "auto")],
    }


def run_combined(args):
    output_dir = Path(args.output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)
    print_stage(1, "Collecting financial and market inputs")
    finance_input = build_finance_input(args)
    market = args.market if args.market else (ask("Market (auto/crypto/forex/stocks)", "auto") if not args.non_interactive else "crypto")
    market = market.lower()
    if market == "auto":
        market = "crypto" if finance_input["risk_tolerance"].lower() not in {"very_low", "low"} else "forex"
        print(f"Automatic market selection: {market}")
    requested_asset = args.asset if args.asset else (ask("Target asset (blank means shortlist)", "") if not args.non_interactive else "")
    timeframe = choose_timeframe(finance_input["investment_horizon_months"], args.timeframe or (ask("Timeframe or auto", "auto") if not args.non_interactive else "auto"))
    candles = args.candles if args.candles else int(ask("Number of candles", 500) if not args.non_interactive else 500)
    focus = (args.focus or (ask("Analysis focus", "technical,candle_pattern,indicator,fundamental") if not args.non_interactive else "technical,candle_pattern,indicator,fundamental")).split(",")
    risk_profile = finance_input["risk_tolerance"]

    print_stage(2, "Running financial profile and budget engine")
    finance_report = analyze_finances(finance_input, str(output_dir))
    investable = float(finance_report["financial_management"]["investable_capital"])
    allocation = finance_report["financial_management"]["allocation"]["percentages"]
    print_stage(3, "Checking emergency reserve, debt, and investable capital", f"investable={investable:,.2f} {finance_input['currency']}")
    print_stage(4, "Selecting market and shortlist")
    candidates = [requested_asset] if requested_asset else suggested_assets(market)
    candidates = candidates[:7]
    if len(candidates) < 3:
        candidates = (candidates + suggested_assets(market))[:3]
    asset_budget = investable * allocation.get(market_bucket(market), allocation.get("cash", 0))
    per_asset = asset_budget / max(len(candidates), 1)
    print(f"Shortlist ({len(candidates)} assets): {', '.join(candidates)}")
    print(f"Market allocation budget: {asset_budget:,.2f}; per-asset research capital: {per_asset:,.2f}")

    asset_reports = []
    for index, asset in enumerate(candidates, 1):
        print_stage(4 + index, f"Running models and strategies for {asset}", f"timeframe={timeframe}, candles={candles}")
        try:
            result = run_analysis(market, asset, timeframe, candles, focus, output_dir=str(output_dir / asset.replace("/", "_")), capital=per_asset, risk_profile=risk_profile)
            result["allocation_percent_of_investable"] = asset_budget / max(investable, 1) / len(candidates)
            result["allocation_amount"] = per_asset
            result["status"] = "validated"
            asset_reports.append(result)
            plan = result.get("risk_plan", {})
            print(f"  decision={result.get('decision')} | expected_return={result.get('expected_return')} | stop={plan.get('stop_loss')} | T1={plan.get('targets', {}).get('target_1')} | leverage={plan.get('suggested_leverage')}x")
        except Exception as exc:
            asset_reports.append({"symbol": asset, "market": market, "timeframe": timeframe, "status": "unavailable", "error": str(exc), "allocation_amount": per_asset, "allocation_percent_of_investable": asset_budget / max(investable, 1) / len(candidates)})
            print(f"  unavailable: {exc}")

    print_stage(5 + len(candidates), "Combining financial allocation with market predictions")
    valid = [x for x in asset_reports if x.get("status") == "validated"]
    combined = {
        "run_id": finance_report["run_id"], "market": market, "timeframe": timeframe, "candles": candles,
        "financial_management": finance_report["financial_management"],
        "market_analysis": {"selected_market": market, "status": "validated_assets" if valid else "no_valid_assets", "selection_mode": "user_asset" if requested_asset else "shortlist", "candidate_count": len(candidates), "suggested_assets": candidates, "asset_reports": asset_reports, "validated_assets": [x["symbol"] for x in valid]},
        "pipeline_steps": ["input", "financial_profile", "budget", "expenses", "debt", "emergency_fund", "investable_capital", "risk_profile", "market_selection", "asset_shortlist", "model_execution", "strategy_execution", "target_stop_leverage", "combined_report"],
        "summary": {"investable_capital": investable, "market_allocation_amount": asset_budget, "market_allocation_percent": asset_budget / max(investable, 1), "validated_asset_count": len(valid), "recommendation": "Review validated assets, use staged entries, and do not treat targets or leverage as guarantees."},
        "warnings": ["Leverage is a capped ATR-based risk-sizing estimate, not a trade instruction.", "Targets and stop-loss levels are scenario outputs derived from historical data and volatility.", "Unavailable live data is not replaced with invented values.", "This is not guaranteed investment advice."],
    }
    json_path = output_dir / "FINAL_COMBINED_REPORT.json"
    json_path.write_text(json.dumps(combined, ensure_ascii=False, indent=2, default=str), encoding="utf-8")
    finance_report["market_analysis"] = combined["market_analysis"]
    finance_report["confidence"] = {"overall": 50 if valid else 20}
    finance_report["recommendation"] = combined["summary"]["recommendation"]
    finance_report["json_path"] = str(json_path)
    print_stage(6 + len(candidates), "Writing JSON and terminal summary", str(json_path))
    terminal(finance_report)
    print("\nASSET SUMMARY")
    for item in asset_reports:
        plan = item.get("risk_plan", {})
        print(f"{item.get('symbol', 'UNKNOWN'):<12} {item.get('status', 'UNKNOWN'):<12} amount={item.get('allocation_amount', 0):,.2f} | decision={item.get('decision', 'UNKNOWN')} | stop={plan.get('stop_loss', 'UNKNOWN')} | T1={plan.get('targets', {}).get('target_1', 'UNKNOWN')} | leverage={plan.get('suggested_leverage', 'UNKNOWN')}x")
    return combined


def main():
    parser = argparse.ArgumentParser(description="Combined personal finance and market prediction runner")
    parser.add_argument("--non-interactive", action="store_true")
    parser.add_argument("--market", default=None); parser.add_argument("--asset", default=None); parser.add_argument("--timeframe", default=None); parser.add_argument("--candles", type=int, default=None); parser.add_argument("--focus", default=None); parser.add_argument("--output-dir", default="data/outputs")
    for name, typ in [("budget", float), ("monthly_income", float), ("monthly_expenses", float), ("daily_expenses", float), ("annual_expenses", float), ("debt", float), ("monthly_debt_payment", float), ("emergency_fund", float), ("horizon_months", int)]: parser.add_argument("--" + name, type=typ)
    parser.add_argument("--currency", default=None); parser.add_argument("--risk", default=None); parser.add_argument("--preferred-market", default=None)
    args = parser.parse_args()
    run_combined(args)


if __name__ == "__main__": main()
