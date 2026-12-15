def render(report, quiet=False):
    if quiet:
        print(f"FASTTEST FINAL | run={report['run_id']} | trials={report['summary']['total_trials']} | status={report['deployment_status']}")
        return
    s = report['summary']
    lines = [
        '=' * 64,
        'FASTTEST FINAL',
        '=' * 64,
        f"Run ID: {report['run_id']}",
        f"Duration: {report['duration_seconds']:.2f}s",
        f"Markets: {', '.join(report['markets'])}",
        f"Assets: {', '.join(report['assets'])}",
        f"Timeframes: {', '.join(report['timeframes'])}",
        '-' * 64,
        f"Strategies discovered: {s['strategies_discovered']} | executed: {s['strategies_executed']}",
        f"Total backtests: {s['total_trials']} | successful: {s['successful_trials']} | failed: {s['failed_trials']}",
        '-' * 64,
        'TOP STRATEGIES',
        f"{'Rank':<5}{'Strategy':<24}{'Asset':<15}{'Return':>10}{'Sharpe':>10}{'MaxDD':>10}{'Status':>18}",
    ]
    for i, x in enumerate(report['top_strategies'][:10], 1):
        lines.append(f"{i:<5}{x.get('strategy','')[:23]:<24}{x.get('asset',''):<15}{x.get('return',0):>9.2%}{x.get('sharpe',0):>10.2f}{x.get('max_drawdown',0):>10.2%}{x.get('classification',''):>18}")
    lines.extend(['-' * 64, 'VALIDATION', str(report['validation_summary']), f"FINAL VERDICT: {report['deployment_status']}", 'Results saved to: results/'])
    print('\n'.join(lines))
