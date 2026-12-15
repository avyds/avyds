def allocation(i, investable, risk, market_signal=None):
    r = risk["label"]
    base = {"cash": .25, "emergency": 0, "gold": .25, "usd": .25, "crypto": .05, "forex": 0, "stocks": .20, "other": 0}
    if r == "very_low":
        base.update(cash=.45, gold=.30, usd=.20, stocks=.05, crypto=0)
    elif r == "low":
        base.update(cash=.35, gold=.30, usd=.22, stocks=.10, crypto=.03)
    elif r == "high":
        base.update(cash=.15, gold=.20, usd=.15, stocks=.35, crypto=.15)
    elif r == "very_high":
        base.update(cash=.10, gold=.15, usd=.10, stocks=.40, crypto=.25)
    if i.investment_horizon_months < 12:
        base.update(cash=max(base["cash"], .55), crypto=min(base["crypto"], .02), stocks=min(base["stocks"], .15))
        base["gold"] += .05
    if market_signal and market_signal.get("volatility", "normal") == "high":
        base["cash"] += .10
        base["crypto"] *= .5
        base["stocks"] *= .8
    total = sum(base.values()) or 1
    base = {k: v / total for k, v in base.items()}
    amounts = {k: investable * v for k, v in base.items()}
    return {
        "percentages": base,
        "amounts": amounts,
        "sum": sum(base.values()),
        "bounds": {"crypto_max": risk["max_crypto_pct"], "single_asset_max": risk["max_single_asset_pct"]},
        "explanations": {k: explain(k, v, r, i.investment_horizon_months) for k, v in base.items() if v > 0},
    }


def explain(asset, pct, risk, horizon):
    reasons = {
        "cash": ["liquidity and safety buffer"],
        "emergency": ["protects near-term obligations"],
        "gold": ["diversification and inflation/geopolitical hedge; not guaranteed"],
        "usd": ["currency diversification subject to rate and access risk"],
        "crypto": ["high volatility allocation capped by risk profile"],
        "stocks": ["productive-asset exposure subject to market drawdown"],
        "forex": ["leverage and broker risk require expertise"],
        "other": ["residual diversified allocation"],
    }
    return {"allocation": pct, "reasons": reasons.get(asset, []), "risks": ["historical/structural uncertainty", "not a guaranteed return"], "horizon_months": horizon}
