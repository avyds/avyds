import math
from datetime import datetime, timezone


def _unknown(target, source):
    return {
        "amount": None,
        "currency": target,
        "status": "unknown",
        "source": source,
        "retrieved_at": datetime.now(timezone.utc).isoformat(),
    }


def convert(amount, source, target, rates=None):
    rates = rates or {}
    source = source.upper()
    target = target.upper()
    if source == target:
        return {
            "amount": float(amount),
            "currency": target,
            "status": "known",
            "source": "identity",
            "retrieved_at": datetime.now(timezone.utc).isoformat(),
        }
    key = f"{source}_{target}"
    inv = f"{target}_{source}"
    raw_rate = None
    inverted = False
    if key in rates:
        raw_rate = rates[key]
    elif inv in rates:
        raw_rate = rates[inv]
        inverted = True
    else:
        return _unknown(target, "not_provided")
    # Zero/negative/non-numeric/non-finite rates are unusable data, not a
    # reason to raise (ZeroDivisionError on a zero inverse rate, #20):
    # report the conversion honestly as unknown.
    try:
        supplied = float(raw_rate)
    except (TypeError, ValueError):
        return _unknown(target, "invalid_rate")
    if not math.isfinite(supplied) or supplied <= 0:
        return _unknown(target, "invalid_rate")
    rate = 1 / supplied if inverted else supplied
    return {
        "amount": float(amount) * rate,
        "currency": target,
        "rate": rate,
        "status": "known",
        "source": "user_or_configured_rate",
        "retrieved_at": datetime.now(timezone.utc).isoformat(),
    }


def rate_records(rates):
    now = datetime.now(timezone.utc).isoformat()
    return [
        {
            "currency_pair": k,
            "rate": v,
            "source": "configured_or_user",
            "market_type": "unspecified",
            "timestamp": now,
        }
        for k, v in rates.items()
    ]
