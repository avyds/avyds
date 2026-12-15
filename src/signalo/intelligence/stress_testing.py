def stress_scenarios(): return ["FLASH_CRASH","HIGH_VOLATILITY","LIQUIDITY_COLLAPSE","SPREAD_EXPANSION","SLIPPAGE_SPIKE","NEWS_SHOCK","FUNDING_SPIKE","API_DELAY","MISSING_CANDLES"]
def apply_stress(result, scenario):
    out=dict(result); out["scenario"]=scenario; out["stressed"] = True; return out
