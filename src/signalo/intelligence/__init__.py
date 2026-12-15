"""Modular Trading Intelligence & Reliability Layer.

The optional assistant stack is imported lazily so rule-based/chart-only
consumers do not require scikit-learn just to analyze OHLCV structure.
"""
from .schemas import TradingDecision

__all__ = ["TradingAssistant", "TradingDecision"]


def __getattr__(name):
    if name == "TradingAssistant":
        from .assistant_service import TradingAssistant
        return TradingAssistant
    raise AttributeError(name)
