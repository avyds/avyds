"""Issue #17: no fabricated PASS/AVAILABLE/confidence in the legacy
intelligence path (assistant_service, signal_engine, fasttest_final)."""
import pandas as pd

from signalo.intelligence.assistant_service import TradingAssistant
from signalo.intelligence.confidence_engine import confidence as weighted_confidence
from signalo.intelligence.config import TradingConfig
from signalo.intelligence.signal_engine import decide
from signalo.runners.fasttest_final import build_validation_summary


def _synthetic_df(n=120):
    close = [100.0 + i for i in range(n)]
    return pd.DataFrame({
        "open_time": pd.date_range("2024-01-01", periods=n, freq="h", tz="UTC"),
        "open": close,
        "high": [c + 1 for c in close],
        "low": [c - 1 for c in close],
        "close": close,
        "volume": [1.0] * n,
    })


# --- confidence engine already drops None components (verified, #17) -----------

def test_confidence_engine_excludes_none_components():
    weights = {"probability": 1.0, "mtf": 10.0, "historical": 10.0}
    components = {"probability": 1.0, "mtf": None, "historical": None}
    # None components are dropped and weights renormalized, not scored as 0.5.
    assert weighted_confidence(components, weights) == 1.0


# --- assistant_service: mtf/historical are None, risk is UNKNOWN -------------

def test_assistant_mtf_and_historical_confidence_are_none_when_not_computed():
    decision = TradingAssistant().analyze(_synthetic_df(), "SYNTH", "1h", [220.0, 220.01, 219.99])
    components = decision.audit["components"]
    assert components["mtf"] is None
    assert components["historical"] is None
    # Confidence must equal the renormalized value over computed components only.
    expected = weighted_confidence(components, TradingConfig().confidence_weights)
    assert decision.confidence == expected


def test_assistant_never_fabricates_passing_risk():
    decision = TradingAssistant().analyze(_synthetic_df(), "SYNTH", "1h", [220.0, 220.01, 219.99])
    # No RiskGuard inputs exist in this path, so risk stays UNKNOWN and the
    # signal engine blocks the trade with RISK_GUARD instead of defaulting PASS.
    assert decision.audit["risk_status"] == "UNKNOWN"
    assert "RISK_GUARD" in decision.decision_reason
    assert decision.decision == "NO_TRADE"


# --- signal_engine: UNKNOWN (incl. the default) blocks, explicit PASS opens --

def _decide_kwargs(**overrides):
    kwargs = dict(
        prob={"long": 0.9, "short": 0.05, "flat": 0.05},
        expected_return=0.01,
        uncertainty=0.001,
        rr=2.0,
        data_quality=1.0,
        regime="TRENDING_BULL",
        agreement=0.9,
        config=TradingConfig(),
        system_reliability=1.0,
    )
    kwargs.update(overrides)
    return kwargs


def test_decide_blocks_on_unknown_risk_status():
    decision, reasons = decide(**_decide_kwargs(risk_status="UNKNOWN"))
    assert decision == "NO_TRADE"
    assert reasons == ["RISK_GUARD"]


def test_decide_default_risk_status_is_unknown_not_pass():
    decision, reasons = decide(**_decide_kwargs())
    assert decision == "NO_TRADE"
    assert "RISK_GUARD" in reasons


def test_decide_opens_trade_only_on_explicit_pass():
    # Control: with every other gate satisfied, an explicit PASS opens the trade.
    decision, reasons = decide(**_decide_kwargs(risk_status="PASS"))
    assert decision == "LONG"
    assert reasons == []


# --- fasttest_final validation_summary: computed or honestly UNKNOWN ---------

def _complete_row(**overrides):
    row = {
        "asset": "BTCUSDT",
        "cost_rate": 0.001,
        "walk_forward_folds": 3,
        "oos_return": 0.02,
        "monte_carlo": {"simulations": 100},
        "parameter_stability": 1.0,
    }
    row.update(overrides)
    return row


def test_validation_summary_without_rows_is_all_unknown():
    summary = build_validation_summary([])
    assert set(summary.values()) == {"UNKNOWN"}
    assert "PASS" not in summary.values()


def test_validation_summary_computed_pass_from_complete_rows():
    summary = build_validation_summary([_complete_row(), _complete_row(asset="ETHUSDT")])
    assert summary["cost_model"] == "PASS"
    assert summary["walk_forward"] == "PASS"
    assert summary["monte_carlo"] == "PASS"
    assert summary["parameter_stability"] == "PASS"
    assert summary["oos"] == "PASS"
    assert summary["cross_asset"] == "PASS"
    # Checks this module does not perform are never PASS.
    assert summary["look_ahead"] == "UNKNOWN"
    assert summary["data_leakage"] == "UNKNOWN"
    assert summary["regime"] == "UNKNOWN"


def test_validation_summary_fails_without_computation_evidence():
    summary = build_validation_summary([{"asset": "BTCUSDT"}])
    assert summary["cost_model"] == "FAIL"
    assert summary["walk_forward"] == "FAIL"
    assert summary["monte_carlo"] == "FAIL"
    assert summary["parameter_stability"] == "FAIL"
    assert summary["cross_asset"] == "LIMITED"
    assert "PASS" not in summary.values()


def test_validation_summary_walk_forward_requires_actual_folds():
    summary = build_validation_summary([_complete_row(walk_forward_folds=0)])
    assert summary["walk_forward"] == "FAIL"
