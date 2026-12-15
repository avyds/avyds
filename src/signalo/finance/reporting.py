def terminal(report):
    f = report["financial_management"]
    a = f["allocation"]["percentages"]
    amounts = f["allocation"].get("amounts", {})
    r = f["risk_profile"]
    s = report.get("market_analysis", {})
    selected = s.get("selected_market", s.get("symbol", "UNKNOWN"))
    status = s.get("status", s.get("decision", "UNKNOWN"))
    confidence = report.get("confidence", {}).get("overall", "UNKNOWN")
    recommendation = report.get("recommendation", "market analysis available; review risk and validation")
    currency = f["budget"].get("currency", "BASE")
    lines = [
        "╔" + "═" * 76 + "╗",
        "║             PERSONAL FINANCE + MARKET REPORT                  ║",
        "╚" + "═" * 76 + "╝",
        f"Budget: {f['budget']['total_budget']:,.2f} {currency}",
        f"Monthly expenses: {f['expenses']['total_monthly']:,.2f} {currency}",
        f"Emergency target: {f['emergency_fund']['target']:,.2f} | gap: {f['emergency_fund']['gap']:,.2f}",
        f"Investable capital: {f['investable_capital']:,.2f} {currency}",
        "─" * 76,
        f"RISK PROFILE: {r['label']} ({r['score']}/100)",
        "RECOMMENDED ALLOCATION",
        f"{'Asset':<18}{'Percent':>12}{'Amount':>24} {currency}",
    ]
    for key, pct in a.items():
        lines.append(f"{key:<18}{pct:>11.2%}{amounts.get(key, 0):>24,.2f} {currency}")
    lines += [
        "─" * 76,
        f"Selected market / asset: {selected}",
        f"Market status / decision: {status}",
        f"Confidence: {confidence}/100",
        f"Recommendation: {recommendation}",
        "─" * 76,
        f"JSON: {report.get('json_path', 'results/combined_report.json')}",
        "WARNING: Targets, stop-loss, leverage and allocations are risk estimates, not guarantees or instructions.",
    ]
    print("\n".join(lines))
