def unknown(name, reason="not_configured"):
    # Nothing was retrieved, so there is no retrieval time and the (absent)
    # value cannot be fresh (#20).
    return {
        "name": name,
        "status": "unknown",
        "value": None,
        "retrieved_at": None,
        "source": reason,
        "stale": True,
    }


def source_registry():
    return [
        {"name": "TGJU", "type": "market_data", "reliability_score": .7},
        {"name": "Navasan", "type": "market_data", "reliability_score": .6},
        {"name": "IMF", "type": "macro", "reliability_score": .9},
        {"name": "World Bank", "type": "macro", "reliability_score": .9},
        {"name": "Reuters/Bloomberg/AP", "type": "news", "reliability_score": .9},
    ]
