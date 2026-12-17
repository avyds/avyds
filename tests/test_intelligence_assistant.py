"""Direct unit tests for the legacy intelligence modules (issue #72).

Before this file, tests/ had only indirect coverage of the assistant
(tests/test_intelligence_honest_status.py, issue #17): the confidence,
probability, uncertainty, sizing, data-quality, regime, structure, Monte
Carlo, walk-forward and target engines had no direct tests at all.

Every test documents which defect or edge it guards.
"""
import numpy as np
import pandas as pd
import pytest

from signalo.intelligence import (
    assistant_service,
    confidence_engine,
    data_quality,
    monte_carlo,
    position_sizing,
    probability_engine,
    regime_engine,
    structure_engine,
    target_engine,
    uncertainty_engine,
    walk_forward,
)
from signalo.intelligence.config import TradingConfig


def _ohlc(close, high=None, low=None):
    close = [float(value) for value in close]
    return pd.DataFrame(
        {
            "open_time": pd.date_range("2024-01-01", periods=len(close), freq="h", tz="UTC"),
            "open": close,
            "high": high if high is not None else [value + 1 for value in close],
            "low": low if low is not None else [value - 1 for value in close],
            "close": close,
            "volume": [1.0] * len(close),
        }
    )


def _synthetic_df(n=120):
    return _ohlc([100.0 + index for index in range(n)])


# --- assistant_service.TradingAssistant ------------------------------------


def test_assistant_returns_complete_decision_with_audit():
    decision = assistant_service.TradingAssistant().analyze(
        _synthetic_df(), "SYNTH", "1h", [220.0, 220.01, 219.99], account_equity=10_000
    )
    assert (decision.asset, decision.timeframe) == ("SYNTH", "1h")
    assert decision.decision in {"LONG", "SHORT", "WAIT", "NO_TRADE"}
    assert 0 <= decision.confidence <= 1
    assert sum(decision.probabilities.model_dump().values()) == pytest.approx(1.0)
    assert decision.audit["raw_rows"] == 120
    # #17: this path has no RiskGuard inputs, so risk stays honestly UNKNOWN.
    assert decision.audit["risk_status"] == "UNKNOWN"
    assert "RISK_GUARD" in decision.decision_reason
    assert decision.audit["structure"]["trend"] in {"BULLISH", "BEARISH", "NEUTRAL", "UNKNOWN"}
    assert decision.audit["config"]["mode"] == "PAPER"
    assert decision.signal_validity_minutes == TradingConfig().signal_validity_minutes


def test_assistant_no_trade_never_reports_actionable_levels():
    decision = assistant_service.TradingAssistant().analyze(
        _synthetic_df(), model_predictions=[220.0, 220.01, 219.99]
    )
    assert decision.decision == "NO_TRADE"
    assert decision.stop_loss is None
    assert decision.take_profit == []
    # A NO_TRADE never recommends leverage (min(max_leverage, 1)).
    assert decision.recommended_leverage == 1.0
    assert decision.position_size is None


def test_assistant_position_size_is_bounded_when_equity_is_given():
    decision = assistant_service.TradingAssistant().analyze(
        _synthetic_df(), account_equity=10_000, model_predictions=[220.0, 220.01, 219.99]
    )
    assert decision.position_size is not None
    assert 0 <= decision.position_size <= TradingConfig().max_position


def test_assistant_filters_non_finite_model_predictions():
    clean = assistant_service.TradingAssistant().analyze(
        _synthetic_df(), model_predictions=[220.0, 222.0]
    )
    dirty = assistant_service.TradingAssistant().analyze(
        _synthetic_df(), model_predictions=[float("nan"), 220.0, 222.0, float("inf")]
    )
    assert dirty.probabilities == clean.probabilities
    assert dirty.expected_return == clean.expected_return


def test_assistant_exception_is_contained_in_no_trade():
    decision = assistant_service.TradingAssistant().analyze(pd.DataFrame({"x": [1]}))
    assert decision.decision == "NO_TRADE"
    assert decision.confidence == 0
    assert decision.probabilities.model_dump() == {"long": 0, "short": 0, "flat": 1}
    assert decision.decision_reason[0] == "EXCEPTION_SAFE_NO_TRADE"
    assert decision.warnings == ["MODEL_OR_DATA_ERROR"]


def test_assistant_empty_frame_is_contained_in_no_trade():
    decision = assistant_service.TradingAssistant().analyze(pd.DataFrame())
    assert decision.decision == "NO_TRADE"
    assert decision.warnings == ["MODEL_OR_DATA_ERROR"]


def test_assistant_uses_supplied_config():
    config = TradingConfig(max_leverage=1, atr_multiplier=2.5)
    decision = assistant_service.TradingAssistant(config).analyze(
        _synthetic_df(), model_predictions=[220.0, 220.01, 219.99]
    )
    assert decision.audit["config"]["atr_multiplier"] == 2.5
    assert decision.recommended_leverage <= config.max_leverage


# --- confidence_engine.confidence ------------------------------------------


def test_confidence_with_no_available_component_is_zero():
    assert confidence_engine.confidence({"a": None}, {"a": 1.0}) == 0


def test_confidence_clamps_components_to_unit_interval():
    assert confidence_engine.confidence({"a": 2.0}, {"a": 1.0}) == 1.0
    assert confidence_engine.confidence({"a": -1.0}, {"a": 1.0}) == 0.0


def test_confidence_renormalises_over_supplied_weights():
    value = confidence_engine.confidence({"a": 0.5, "b": 1.0}, {"a": 1.0, "b": 3.0})
    assert value == pytest.approx((0.5 * 1 + 1.0 * 3) / 4)


def test_confidence_unknown_component_weight_defaults_to_zero():
    assert confidence_engine.confidence({"a": 0.5}, {}) == 0


# --- probability_engine ----------------------------------------------------


def test_softmax3_is_stable_and_normalised():
    huge = probability_engine.softmax3([10_000, 10_000, 10_000])
    assert sum(huge.values()) == pytest.approx(1.0)
    assert huge == pytest.approx({"long": 1 / 3, "short": 1 / 3, "flat": 1 / 3})

    ordered = probability_engine.softmax3([2.0, 1.0, 0.0])
    assert ordered["long"] > ordered["short"] > ordered["flat"]
    assert sum(ordered.values()) == pytest.approx(1.0)


@pytest.mark.parametrize(
    "predictions, current",
    [([], 100.0), ([1.0, 2.0], 0.0), ([100.0, 100.0], 100.0)],
)
def test_probabilities_degenerate_inputs_are_uniform(predictions, current):
    probs = probability_engine.probabilities_from_predictions(predictions, current)
    assert probs == pytest.approx({"long": 1 / 3, "short": 1 / 3, "flat": 1 / 3})


def test_probabilities_prefer_direction_of_predictions():
    upward = probability_engine.probabilities_from_predictions([101.0, 102.0, 103.0], 100.0)
    downward = probability_engine.probabilities_from_predictions([99.0, 98.0, 97.0], 100.0)
    assert max(upward, key=upward.get) == "long"
    assert max(downward, key=downward.get) == "short"
    assert sum(upward.values()) == pytest.approx(1.0)


def test_calibration_metrics_reward_better_calibrated_probabilities():
    y_true = [0, 1, 1, 0]
    good = probability_engine.calibration_metrics(y_true, [0.01, 0.99, 0.99, 0.01])
    bad = probability_engine.calibration_metrics(y_true, [0.5, 0.5, 0.5, 0.5])
    assert set(good) == {"brier", "log_loss"}
    assert good["brier"] < bad["brier"]
    assert good["log_loss"] < bad["log_loss"]
    assert good["brier"] >= 0 and good["log_loss"] >= 0


# --- uncertainty_engine ----------------------------------------------------


def test_uncertainty_of_empty_or_non_finite_predictions_is_unknown():
    assert uncertainty_engine.estimate_uncertainty([]) == {
        "expected_return": None, "uncertainty": None, "interval": None,
    }
    assert uncertainty_engine.estimate_uncertainty([np.nan, np.inf])["expected_return"] is None


def test_uncertainty_is_deterministic_and_filtered():
    values = [1.0, 2.0, np.nan, 3.0, 4.0]
    first = uncertainty_engine.estimate_uncertainty(values, bootstrap=50)
    second = uncertainty_engine.estimate_uncertainty(values, bootstrap=50)
    assert first == second
    assert first == uncertainty_engine.estimate_uncertainty([1.0, 2.0, 3.0, 4.0], bootstrap=50)
    assert first["expected_return"] == pytest.approx(2.5)
    assert first["uncertainty"] >= 0
    low, high = first["interval"]
    assert low <= high


# --- position_sizing -------------------------------------------------------


def test_position_size_is_zero_without_risk_distance_or_equity():
    assert position_sizing.calculate_position_size(1000, 100, 100) == 0
    assert position_sizing.calculate_position_size(0, 100, 90) == 0
    assert position_sizing.calculate_position_size(-5, 100, 90) == 0


def test_position_size_uses_risk_budget_over_stop_distance():
    size = position_sizing.calculate_position_size(
        10_000, 100, 90, risk_per_trade=0.01, max_position=100
    )
    assert size == pytest.approx(10.0)


def test_position_size_respects_notional_and_leverage_caps():
    notional_capped = position_sizing.calculate_position_size(
        10**9, 1000, 999, max_position=10**9, max_notional=1000
    )
    assert notional_capped == pytest.approx(1.0)
    leverage_capped = position_sizing.calculate_position_size(
        10**9, 100, 99, risk_per_trade=1.0, max_position=10**9, max_notional=10**12, leverage=1
    )
    assert leverage_capped == pytest.approx(10**9 / 100)
    assert position_sizing.calculate_position_size(10**9, 100, 99) <= 1.0  # default max_position


# --- data_quality ----------------------------------------------------------


def test_data_quality_empty_frame_is_zero_with_warning():
    report = data_quality.assess_data_quality(pd.DataFrame())
    assert report.score == 0.0
    assert report.checks["nonempty"] is False
    assert report.warnings == ["EMPTY_DATA"]
    assert report.to_dict() == {"score": 0.0, "checks": report.checks, "warnings": ["EMPTY_DATA"]}


def test_data_quality_clean_frame_scores_one():
    report = data_quality.assess_data_quality(_ohlc(range(1, 6)))
    assert report.score == 1.0
    assert report.warnings == []
    assert all(report.checks.values())


def test_data_quality_flags_every_detected_problem():
    frame = pd.DataFrame(
        {
            # out of order, duplicated, future timestamp
            "open_time": [
                pd.Timestamp("2024-01-02", tz="UTC"),
                pd.Timestamp("2024-01-01", tz="UTC"),
                pd.Timestamp("2099-01-01", tz="UTC"),
                pd.Timestamp("2024-01-01", tz="UTC"),
            ],
            "open": [1, 1, 1, 1],
            "high": [0, 2, 2, 2],  # high < low on the first row
            "low": [1, 0, 0, 0],
            "close": [np.nan, 1, 1, 1],
        }
    )
    report = data_quality.assess_data_quality(frame)
    assert report.checks["timestamp_order"] is False
    assert report.checks["duplicates"] is False
    assert report.checks["bad_ohlc"] is False
    assert report.checks["future_timestamps"] is False
    assert report.checks["missing_values"] is False
    assert report.warnings == [
        "TIMESTAMP_ORDER", "DUPLICATES", "BAD_OHLC", "FUTURE_TIMESTAMPS", "MISSING_VALUES",
    ]
    assert 0 < report.score < 1


def test_data_quality_reports_missing_required_columns():
    report = data_quality.assess_data_quality(pd.DataFrame({"close": [1.0, 2.0]}))
    assert report.checks["required_columns"] is False
    assert "REQUIRED_COLUMNS" in report.warnings
    assert report.checks["nonempty"] is True


# --- regime_engine ---------------------------------------------------------


def test_regime_needs_enough_rows():
    report = regime_engine.detect_regime(pd.DataFrame({"close": [1, 2], "high": [1, 2], "low": [0, 1]}))
    assert report == {"regime": "UNKNOWN", "confidence": 0.0, "features": {}}


def test_regime_detects_bull_and_bear_trends():
    rising = regime_engine.detect_regime(_ohlc([100 + index for index in range(60)]))
    falling = regime_engine.detect_regime(_ohlc([100 - index for index in range(60)]))
    assert rising["regime"] == "TRENDING_BULL"
    assert falling["regime"] == "TRENDING_BEAR"
    assert rising["features"]["trend_slope"] > 0 > falling["features"]["trend_slope"]
    assert 0 <= rising["confidence"] <= 1


def test_regime_detects_high_volatility_before_trend():
    close = [100 * (1.2 if index % 2 else 0.8) for index in range(60)]
    report = regime_engine.detect_regime(_ohlc(close))
    assert report["regime"] == "HIGH_VOLATILITY"
    assert report["features"]["realized_volatility"] > 0.03


def test_regime_is_ranging_for_flat_prices():
    report = regime_engine.detect_regime(_ohlc([100.0] * 60))
    assert report["regime"] == "RANGING"
    assert report["confidence"] == 0.0


# --- structure_engine ------------------------------------------------------


def _structure_frame(direction=1):
    x = np.arange(60)
    wave = np.sin(x / 3) * 5 + (x * 0.5 * direction)
    high = wave + 10
    low = wave + 5
    return pd.DataFrame({"high": high, "low": low})


def test_structure_needs_enough_rows():
    report = structure_engine.analyze_structure(pd.DataFrame({"high": [1, 2], "low": [0, 1]}))
    assert report == {"trend": "UNKNOWN", "events": [], "support": None, "resistance": None}


def test_structure_detects_bullish_and_bearish_trends():
    bullish = structure_engine.analyze_structure(_structure_frame(1))
    bearish = structure_engine.analyze_structure(_structure_frame(-1))
    assert bullish["trend"] == "BULLISH"
    assert "HH" in bullish["events"] and "HL" in bullish["events"]
    assert bearish["trend"] == "BEARISH"
    assert "LL" in bearish["events"]
    assert bullish["support"] is not None and bullish["resistance"] > bullish["support"]


def test_structure_single_swing_is_neutral():
    # One swing high and one swing low: no HH/HL or LH/LL pair to compare.
    frame = pd.DataFrame({"high": [0, 0, 0, 9, 0, 0, 0], "low": [0, 0, 0, 1, 0, 0, 0]})
    report = structure_engine.analyze_structure(frame)
    assert report["trend"] == "NEUTRAL"
    assert report["events"] == []
    assert report["resistance"] == 9.0


# --- monte_carlo -----------------------------------------------------------


def test_monte_carlo_empty_returns_are_zero():
    report = monte_carlo.simulate_trade_sequence([])
    assert report["simulations"] == 1000
    assert report["probability_of_ruin"] == 0
    assert report["expected_drawdown"] == 0
    assert report["return_p50"] == 0


def test_monte_carlo_ruin_on_losing_sequence():
    report = monte_carlo.simulate_trade_sequence([-0.9] * 5, simulations=10)
    assert report["probability_of_ruin"] == 1.0
    assert report["return_p95"] < 0


def test_monte_carlo_is_seeded_and_ordered():
    returns = [0.01, -0.02, 0.03]
    first = monte_carlo.simulate_trade_sequence(returns, simulations=100)
    assert first == monte_carlo.simulate_trade_sequence(returns, simulations=100)
    assert first["return_p05"] <= first["return_p50"] <= first["return_p95"]
    assert 0 <= first["probability_of_ruin"] <= 1
    assert first["worst_percentile_drawdown"] >= first["expected_drawdown"]


# --- walk_forward ----------------------------------------------------------


def test_walk_forward_expanding_folds_share_train_start():
    folds = walk_forward.walk_forward_splits(100, 40, 10)
    assert len(folds) == 6
    assert {fold.train_start for fold in folds} == {0}
    assert folds[0] == walk_forward.Fold(0, 40, 40, 50)
    assert folds[-1].test_end == 100


def test_walk_forward_rolling_folds_advance_train_start():
    folds = walk_forward.walk_forward_splits(100, 40, 10, expanding=False, step=20)
    assert [fold.train_start for fold in folds] == [0, 20, 40]
    assert folds[1] == walk_forward.Fold(20, 60, 60, 70)


def test_walk_forward_purge_and_embargo_gap():
    folds = walk_forward.walk_forward_splits(100, 40, 10, purge=3, embargo=2)
    for fold in folds:
        assert fold.test_start - fold.train_end == 5


def test_walk_forward_returns_no_fold_when_data_is_too_short():
    assert walk_forward.walk_forward_splits(10, 40, 10) == []


def test_walk_forward_validator_delegates_to_splits():
    validator = walk_forward.WalkForwardValidator(40, 10, step=20)
    assert validator.split(list(range(100))) == walk_forward.walk_forward_splits(100, 40, 10, step=20)


# --- target_engine ---------------------------------------------------------


def test_targets_add_future_columns_per_horizon():
    frame = pd.DataFrame({"close": [float(value) for value in range(10, 31)]})
    out = target_engine.build_targets(frame, horizons=(1, 3))
    assert list(frame.columns) == ["close"]  # input is not mutated
    for horizon in (1, 3):
        assert f"future_return_{horizon}" in out
        assert f"future_direction_{horizon}" in out
    assert out["future_return_1"].iloc[0] == pytest.approx(11 / 10 - 1)
    assert out["future_return_1"].iloc[-1] != out["future_return_1"].iloc[-1]  # NaN
    assert out["future_direction_1"].dtype == "Int64"
    assert out["tp_before_sl"].isna().all()
    assert out["future_max_upside"].iloc[0] == pytest.approx(13 / 10 - 1)
    assert out["future_max_drawdown"].iloc[0] == pytest.approx(11 / 10 - 1)
