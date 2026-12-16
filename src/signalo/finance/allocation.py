def _enforce_bounds(base, bounds):
    """Clip every asset to its risk-profile bound, then renormalise to 1.

    Redistributed mass goes to assets still below their bound (proportionally
    to their current weight, iteratively capped at each bound), so the result
    sums to 1 with every asset <= its bound whenever total bound capacity
    permits it (#20). The supplied risk profiles always have enough capacity
    (7 * single-asset bound + crypto bound > 1).
    """
    clipped = {k: min(max(float(v), 0.0), bounds[k]) for k, v in base.items()}
    for _ in range(100):
        remaining = 1.0 - sum(clipped.values())
        if remaining <= 1e-12:
            break
        eligible = [k for k in clipped if clipped[k] < bounds[k] - 1e-15]
        if not eligible:
            break
        weights = {k: clipped[k] for k in eligible}
        total_weight = sum(weights.values())
        if total_weight <= 0:
            # Every positive-weight asset is already capped; fall back to
            # capacity-proportional shares so the total can still reach 1.
            weights = {k: bounds[k] - clipped[k] for k in eligible}
            total_weight = sum(weights.values())
            if total_weight <= 0:
                break
        distributed = 0.0
        for k in eligible:
            share = remaining * weights[k] / total_weight
            added = min(share, bounds[k] - clipped[k])
            clipped[k] += added
            distributed += added
        if distributed <= 0:
            break
    # Absorb float dust (<= 1e-9) into an asset with enough headroom.
    residual = 1.0 - sum(clipped.values())
    if 0 < abs(residual) <= 1e-9:
        for k in clipped:
            if clipped[k] + residual <= bounds[k] + 1e-12:
                clipped[k] += residual
                break
    return clipped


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
    # Enforce risk-profile bounds: crypto is capped by crypto_max (and the
    # generic single-asset bound), every other asset by single_asset_max.
    crypto_bound = min(risk["max_crypto_pct"], risk["max_single_asset_pct"])
    bounds = {
        k: crypto_bound if k == "crypto" else risk["max_single_asset_pct"]
        for k in base
    }
    base = _enforce_bounds(base, bounds)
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
