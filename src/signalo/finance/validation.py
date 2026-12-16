from .schemas import FINANCE_MONEY_FIELDS


def validate(i, financial, alloc):
    errors = []
    for field_name in FINANCE_MONEY_FIELDS:
        if getattr(i, field_name) < 0:
            errors.append(f"negative financial input: {field_name} must be >= 0")
    if not 0 <= i.safety_buffer_pct <= 1:
        errors.append("safety_buffer_pct must be in [0, 1]")
    if i.investment_horizon_months < 0:
        errors.append("investment_horizon_months must be >= 0")
    if abs(alloc.get("sum", 0) - 1) > 1e-6:
        errors.append("allocation does not sum to 100%")
    # allocation() clips to the risk-profile bounds; flag (never silently
    # pass) any residual bound violation here as a second line of defence.
    bounds = alloc.get("bounds") or {}
    crypto_max = bounds.get("crypto_max")
    single_asset_max = bounds.get("single_asset_max")
    for asset, pct in (alloc.get("percentages") or {}).items():
        bound = crypto_max if asset == "crypto" else single_asset_max
        if bound is not None and pct > bound + 1e-12:
            errors.append(f"{asset} allocation {pct} exceeds bound {bound}")
    if financial["investable_capital"] < 0:
        errors.append("negative investable capital corrected to zero")
    return {
        "passed": not errors,
        "errors": errors,
        "money_conservation": financial["money_conservation"],
    }
