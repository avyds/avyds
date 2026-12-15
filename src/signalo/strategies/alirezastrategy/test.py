from __future__ import annotations

try:
    from .core import StrategyRequest, StrategyService
except ImportError:
    from core import StrategyRequest, StrategyService


def line(label: str, value) -> None:
    print(f"{label:<22}: {value}")


def _mapping(value) -> dict:
    return value if isinstance(value, dict) else {}


def _format_number(value, digits: int = 6) -> str:
    if value is None:
        return "N/A"
    try:
        return f"{float(value):.{digits}f}"
    except (TypeError, ValueError):
        return str(value)


def _format_percent(value) -> str:
    if value is None:
        return "N/A"
    try:
        return f"{float(value):.1%}"
    except (TypeError, ValueError):
        return str(value)


def _display_market_levels(report: dict) -> None:
    market_levels = report.get("market_levels")
    if isinstance(market_levels, dict):
        items = market_levels.items()
    elif isinstance(market_levels, list):
        items = ((item.get("window", index), item) if isinstance(item, dict) else (index, item)
                 for index, item in enumerate(market_levels, 1))
    else:
        items = ()

    shown = False
    for window, item in items:
        shown = True
        if not isinstance(item, dict):
            line(f"{window}C", item)
            continue
        line(f"{window}C High", item.get("window_high", item.get("high", "N/A")))
        line(f"{window}C Low", item.get("window_low", item.get("low", "N/A")))
        line(f"{window}C Position", _format_percent(item.get("position_in_range")))
    if not shown:
        line("Rolling levels", "Not included in this report")
    line("Major High", report.get("major_high", "N/A"))
    line("Major Low", report.get("major_low", "N/A"))


def show(report: dict) -> None:
    report = _mapping(report)
    print("=" * 68)
    print("                    STRATEGY RESULT")
    print("=" * 68)
    line("Pair", report.get("symbol", "N/A"))
    line("Timeframe", report.get("timeframe", "N/A"))
    line("HTF", report.get("higher_timeframe", report.get("htf", "N/A")))
    line("HTF Trend", report.get("trend", report.get("htf_trend", "N/A")))
    line("Direction", report.get("direction", "N/A"))
    print("-" * 68)
    print("MARKET LEVELS")
    _display_market_levels(report)
    print("-" * 68)
    print("STRUCTURE")
    line("Timeframe trend", report.get("timeframe_trend", report.get("trend", "N/A")))
    bos = _mapping(report.get("bos"))
    line("BOS", bos.get("reason", "Not included in this report"))
    line("BOS breaks", bos.get("breaks", "N/A"))
    swings = _mapping(report.get("swings"))
    swing_highs = report.get("swing_highs", swings.get("swing_highs"))
    swing_lows = report.get("swing_lows", swings.get("swing_lows"))
    line("Swing highs", len(swing_highs) if isinstance(swing_highs, (list, tuple)) else "N/A")
    line("Swing lows", len(swing_lows) if isinstance(swing_lows, (list, tuple)) else "N/A")
    leg_search = _mapping(report.get("leg_search"))
    line("LEG found", leg_search.get("found", report.get("no_leg_found", "N/A")))
    qualification = _mapping(report.get("leg_qualification"))
    line("LEG qualification", qualification.get("status", "N/A"))
    contact = _mapping(qualification.get("primary_contact"))
    if contact:
        line("LEG interaction", f"{contact.get('reference_type', 'reference')} {contact.get('event', 'contact')} @ {_format_number(contact.get('reference_price'))}")
    elif qualification.get("reason"):
        line("LEG interaction", qualification.get("reason"))
    print("-" * 68)
    print("STRATEGY")
    fibonacci = _mapping(report.get("fibonacci"))
    anchor = fibonacci.get("anchor")
    line("Fibonacci", f"{fibonacci.get('status', 'N/A')} | anchor: {anchor if anchor is not None else 'N/A'}")
    fib_levels = fibonacci.get("levels", [])
    if isinstance(fib_levels, list):
        for item in fib_levels:
            if isinstance(item, dict):
                line(f"Fib {item.get('level', 'level')}", _format_number(item.get("price")))
    line("Order Block", report.get("custom_ob") or report.get("order_block") or report.get("spinning_top") or "N/A")
    entries = report.get("entries") or []
    if isinstance(entries, list):
        for i, entry in enumerate(entries, 1):
            if isinstance(entry, dict):
                line(f"Entry {i}", f"{_format_number(entry.get('price'))} ({entry.get('level', 'N/A')})")
    if not entries:
        line("Entries", "N/A")
    line("Stop Loss", _format_number(report.get("stop_loss")))
    targets = report.get("targets") or []
    if isinstance(targets, list):
        for i, target in enumerate(targets, 1):
            if isinstance(target, dict):
                target = target.get("price")
            line(f"TP{i}", _format_number(target))
    if not targets:
        line("Targets", "N/A")
    line("RR1", _format_number(report.get("rr1")))
    line("RR2", _format_number(report.get("rr2")))
    print("-" * 68)
    print("ML RISK / DOUBLE CHECK")
    ml = _mapping(report.get("ml_prediction"))
    line("ML status", ml.get("status", "N/A"))
    line("ML Price", _format_number(ml.get("future_price")))
    line("ML High", _format_number(ml.get("future_high")))
    line("ML Low", _format_number(ml.get("future_low")))
    line("Confidence", _format_percent(report.get("ml_confidence", ml.get("confidence"))))
    line("Risk Score", _format_number(report.get("risk_score"), 3))
    line("Risk Level", report.get("risk_level", "N/A"))
    line("Capital", _format_percent(report.get("capital_allocation")))
    line("Leverage", f"{_format_number(report.get('leverage'), 2)}x")
    print("-" * 68)
    print("VERIFICATION")
    verification = _mapping(report.get("verification"))
    line("Status", report.get("verification_status", verification.get("status", "N/A")))
    line("Entry Diff", _format_number(verification.get("entry_deviation")))
    line("Target Diff", _format_number(verification.get("target_deviation")))
    sanity = report.get("sanity")
    if isinstance(sanity, dict):
        sanity_text = "PASS" if sanity.get("passed") else (sanity.get("errors") or "NOT AVAILABLE")
    elif isinstance(sanity, bool):
        sanity_text = "PASS" if sanity else "FAIL"
    else:
        sanity_text = "N/A"
    line("Sanity", sanity_text)
    news = _mapping(report.get("news"))
    line("News", report.get("news_status", news.get("status", "N/A")))
    print("-" * 68)
    print("FINAL")
    line("Direction", report.get("direction", "N/A"))
    line("Allocation", _format_percent(report.get("capital_allocation")))
    line("Leverage", f"{_format_number(report.get('leverage'), 2)}x")
    line("Status", report.get("status", "N/A"))
    line("Candles", report.get("candles_used", "N/A"))
    line("Latency", f"{_format_number(report.get('latency_ms'), 2)} ms")
    warnings = report.get("warnings") or []
    if warnings:
        print("Warnings:")
        for warning in warnings if isinstance(warnings, list) else [warnings]:
            print(f"  - {warning}")
    print("SAVED FILES")
    files = _mapping(report.get("saved_files"))
    line("Candles CSV", files.get("candles_csv") or "-")
    line("HTF candles CSV", files.get("higher_timeframe_csv") or "-")
    line("Final chart", files.get("chart") or report.get("chart_path") or "-")
    line("Report JSON", files.get("report_json") or "-")
    print("=" * 68)


def main() -> None:
    symbol = input("Pair / Symbol [BTCUSDT]: ").strip() or "BTCUSDT"
    market = input("Market (crypto/forex/stock) [crypto]: ").strip().lower() or "crypto"
    timeframe = input("Timeframe [1h]: ").strip() or "1h"
    count = int(input("Candle Count [1000]: ").strip() or "1000")
    # Candles (timeframe + higher timeframe) are downloaded from the project's API layer,
    # saved as <SYMBOL>_<TF>_<UTC date_time>.csv, and the final chart is saved next to them.
    # A local CSV is optional and only used for offline runs.
    raw_csv = input("Local CSV path (empty = fetch from API) []: ").strip() or None
    report = StrategyService().analyze(StrategyRequest(symbol=symbol, market_type=market, timeframe=timeframe, candle_count=count, raw_csv=raw_csv))
    show(report)


if __name__ == "__main__":
    main()
