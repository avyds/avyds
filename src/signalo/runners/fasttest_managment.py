from signalo.finance.engine import analyze_finances
from signalo.finance.reporting import terminal
import argparse


def ask(label, default):
    return input(f"{label} [{default}]: ").strip() or str(default)


def build_payload(args):
    interactive = not args.non_interactive
    def val(name, default, cast=float):
        raw = getattr(args, name, None)
        if raw is not None:
            return cast(raw)
        return cast(ask(name.replace('_', ' ').title(), default)) if interactive else cast(default)
    def text(name, default):
        raw = getattr(args, name, None)
        return raw if raw is not None else (ask(name.replace('_', ' ').title(), default) if interactive else default)
    return {
        "budget": val("budget", 500000000), "currency": text("currency", "IRR"),
        "monthly_income": val("monthly_income", 60000000), "monthly_expenses": val("monthly_expenses", 30000000),
        "daily_expenses": val("daily_expenses", 0), "annual_expenses": val("annual_expenses", 0),
        "debt": val("debt", 0), "monthly_debt_payment": val("monthly_debt_payment", 0),
        "debt_interest_rate": val("debt_interest_rate", 0), "emergency_fund": val("emergency_fund", 0),
        "financial_goal": text("financial_goal", "preserve capital"),
        "risk_tolerance": text("risk", "medium"), "investment_horizon_months": int(val("horizon", 36, int)),
        "preferred_markets": text("preferred_markets", "auto").split(","),
    }


def main():
    p = argparse.ArgumentParser(description="Interactive personal finance management runner")
    p.add_argument("--non-interactive", action="store_true")
    for name, typ in [("budget", float), ("monthly_income", float), ("monthly_expenses", float), ("daily_expenses", float), ("annual_expenses", float), ("debt", float), ("monthly_debt_payment", float), ("debt_interest_rate", float), ("emergency_fund", float), ("horizon", int)]:
        p.add_argument("--" + name, type=typ)
    p.add_argument("--currency"); p.add_argument("--risk"); p.add_argument("--financial-goal"); p.add_argument("--preferred-markets"); p.add_argument("--output-dir", default="data/outputs")
    args = p.parse_args()
    if args.financial_goal is not None: args.financial_goal = args.financial_goal
    if args.preferred_markets is not None: args.preferred_markets = args.preferred_markets
    report = analyze_finances(build_payload(args), args.output_dir)
    report["json_path"] = args.output_dir + "/combined_report.json"
    terminal(report)


if __name__ == "__main__": main()
