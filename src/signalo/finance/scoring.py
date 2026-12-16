# Component weights mirror the historical finance confidence mix (#20).
_WEIGHTS = {
    "data_quality": .25,
    "source_agreement": .20,
    "historical_stability": .20,
    "user_fit": .20,
    "signal_agreement": .15,
}


def _is_known(entry):
    return entry.get("status") not in (None, "unknown") and entry.get("value") is not None


def snapshot_data_quality(market_data):
    """Fraction of snapshot entries with an actual known value.

    Unknown entries (the only kind the unconfigured legacy snapshots can
    currently produce) count in the denominator and never in the numerator,
    so an all-unknown market snapshot yields exactly 0.0 (#20).
    """
    entries = []
    for section in (market_data or {}).values():
        if not isinstance(section, dict):
            continue
        if "status" in section:
            entries.append(section)
        for entry in section.values():
            if isinstance(entry, dict) and "status" in entry:
                entries.append(entry)
    if not entries:
        return 0.0
    return sum(1 for entry in entries if _is_known(entry)) / len(entries)


def confidence(data_quality, source_agreement, historical_stability, user_fit, signal_agreement):
    components = {
        "data_quality": data_quality,
        "source_agreement": source_agreement,
        "historical_stability": historical_stability,
        "user_fit": user_fit,
        "signal_agreement": signal_agreement,
    }
    # Mirror intelligence/confidence_engine.py: components that were not
    # actually measured are None and are dropped, renormalising the weights
    # over the measured ones only, instead of inventing a value (#20).
    available = {
        name: max(0.0, min(1.0, float(value)))
        for name, value in components.items()
        if value is not None
    }
    total_weight = sum(_WEIGHTS[name] for name in available)
    if total_weight:
        value = round(
            100 * sum(available[name] * _WEIGHTS[name] for name in available) / total_weight
        )
    else:
        value = 0

    def pct(component_value):
        if component_value is None:
            return None
        return round(100 * max(0.0, min(1.0, float(component_value))))

    return {
        "overall": value,
        "data_quality": pct(data_quality),
        "source_agreement": pct(source_agreement),
        "historical_stability": pct(historical_stability),
        "user_fit": pct(user_fit),
        "signal_agreement": pct(signal_agreement),
        "mode": "conservative" if value < 50 else "standard",
    }
