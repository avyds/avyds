from pathlib import Path
def discover_markets(mode="AUTO", configured=None):
    configured=configured or ["crypto"]
    available=[m for m in configured if m in {"crypto","forex","stocks","indices","commodities","futures"}]
    return available or ["crypto"]
