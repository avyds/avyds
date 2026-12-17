"""Direct unit tests for the legacy finance package (issue #72).

tests/test_finance_honest_confidence.py (#20) covers the honesty boundaries
of engine/allocation/currency/data_sources/risk_profile/schemas/scoring.
This file covers the remaining units directly: budget, expenses, emergency
fund, market selector, scenario/sensitivity, targets, reporting, storage and
validation, plus the engine's artifact writing and the untested branches of
the already-covered units.
"""
import json

import pytest

from signalo.finance import (
    allocation,
    budget,
    currency,
    data_sources,
    emergency_fund,
    engine,
    expenses,
    market_selector,
    reporting,
    risk_profile,
    scenario_engine,
    scoring,
    storage,
    target_engine,
    validation,
)
from signalo.finance.allocation import _enforce_bounds
from signalo.finance.config import DEFAULT_EMERGENCY_MONTHS
from signalo.finance.schemas import FinanceInput


def _input(**overrides):
    data = {
        "budget": 1_000_000,
        "monthly_income": 500_000,
        "monthly_expenses": 200_000,
        "daily_expenses": 10_000,
        "annual_expenses": 1_200_000,
        "monthly_debt_payment": 50_000,
        "debt": 500_000,
        "emergency_fund": 100_000,
        "risk_tolerance": "medium",
        "investment_horizon_months": 36,
    }
    data.update(overrides)
    return FinanceInput(**data)


# --- budget / expenses / emergency fund ------------------------------------


def test_budget_analysis_aggregates_monthly_equivalents():
    result = budget.budget_analysis(_input())
    assert result == {
        "total_budget": 1_000_000,
        "monthly_income": 500_000,
        "daily_expense_equivalent": 300_000,
        "annual_expense_monthly_equivalent": 100_000.0,
        "essential_monthly_expenses": 600_000.0,
        "debt_obligations": 50_000,
        "monthly_surplus": -150_000.0,
        "currency": "IRR",
    }


def test_expense_analysis_totals_all_monthly_equivalents():
    result = expenses.expense_analysis(_input())
    assert result["total_monthly"] == 650_000.0
    assert result["fixed_monthly"] == 200_000
    assert result["daily_monthly_equivalent"] == 300_000
    assert result["annual_monthly_equivalent"] == 100_000.0
    assert result["debt_payment"] == 50_000


@pytest.mark.parametrize("label, months", sorted(DEFAULT_EMERGENCY_MONTHS.items()))
def test_emergency_fund_target_follows_risk_profile(label, months):
    item = _input(risk_tolerance=label, emergency_fund=0)
    risk = risk_profile.risk_analysis(item)
    result = emergency_fund.emergency_analysis(item, expenses.expense_analysis(item), risk)
    assert result["months_target"] == months
    assert result["target"] == pytest.approx(650_000.0 * months)
    assert result["gap"] == result["target"]
    assert result["complete"] is False
    assert result["priority"] == "complete_reserve_before_investing"


def test_emergency_fund_complete_when_reserve_is_filled():
    item = _input(emergency_fund=10**9)
    result = emergency_fund.emergency_analysis(
        item, expenses.expense_analysis(item), risk_profile.risk_analysis(item)
    )
    assert result["gap"] == 0
    assert result["complete"] is True
    assert result["priority"] == "maintain_reserve"


# --- risk profile ---------------------------------------------------------

@pytest.mark.parametrize(
    "tolerance, score, label, crypto_max, single_max",
    [
        ("very low", 10, "very_low", 0.03, 0.25),
        ("very_low", 10, "very_low", 0.03, 0.25),
        ("low", 30, "low", 0.03, 0.25),
        ("medium", 50, "medium", 0.08, 0.40),
        ("high", 70, "high", 0.20, 0.40),
        ("very high", 90, "very_high", 0.20, 0.40),
        ("very_high", 90, "very_high", 0.20, 0.40),
        ("LOW", 30, "low", 0.03, 0.25),
        ("aggressive", 50, "medium", 0.08, 0.40),  # unknown tolerance -> medium default
    ],
)
def test_risk_profile_mapping_and_bounds(tolerance, score, label, crypto_max, single_max):
    result = risk_profile.risk_analysis(FinanceInput(risk_tolerance=tolerance))
    assert result["score"] == score
    assert result["label"] == label
    assert result["max_crypto_pct"] == crypto_max
    assert result["max_single_asset_pct"] == single_max
    assert result["tolerance_input"] == tolerance


# --- allocation internals -------------------------------------------------


def test_enforce_bounds_redistributes_to_assets_with_headroom():
    assert _enforce_bounds({"a": 0.8, "b": 0.2}, {"a": 0.5, "b": 0.5}) == {
        "a": 0.5, "b": pytest.approx(0.5),
    }


def test_enforce_bounds_uses_capacity_when_weights_are_zero():
    # Every eligible asset has zero current weight: redistribute by capacity.
    assert _enforce_bounds({"a": 0.0, "b": 0.5, "c": 0.5}, {"a": 0.5, "b": 0.3, "c": 0.3}) == {
        "a": pytest.approx(0.4), "b": 0.3, "c": 0.3,
    }


def test_enforce_bounds_stops_when_capacity_is_insufficient():
    result = _enforce_bounds({"a": 0.6, "b": 0.4}, {"a": 0.2, "b": 0.2})
    assert result == {"a": 0.2, "b": 0.2}
    assert sum(result.values()) < 1  # honestly under-allocated, no infinite loop


def test_allocation_high_volatility_moves_weight_to_cash():
    item = _input()
    risk = risk_profile.risk_analysis(item)
    normal = allocation.allocation(item, 1_000, risk)
    stressed = allocation.allocation(item, 1_000, risk, {"volatility": "high"})
    assert stressed["percentages"]["cash"] > normal["percentages"]["cash"]
    assert stressed["percentages"]["crypto"] < normal["percentages"]["crypto"]
    assert stressed["sum"] == pytest.approx(1.0)


def test_allocation_short_horizon_caps_risky_assets():
    item = _input(investment_horizon_months=0)
    result = allocation.allocation(item, 1_000, risk_profile.risk_analysis(item))
    percentages = result["percentages"]
    assert percentages["crypto"] <= 0.02 + 1e-12
    assert percentages["stocks"] <= 0.15 + 1e-12


def test_allocation_explanations_only_for_positive_weights():
    item = _input()
    result = allocation.allocation(item, 1_000, risk_profile.risk_analysis(item))
    assert set(result["explanations"]) == {k for k, v in result["percentages"].items() if v > 0}
    cash = result["explanations"]["cash"]
    assert cash["reasons"] == ["liquidity and safety buffer"]
    assert cash["horizon_months"] == item.investment_horizon_months
    assert cash["allocation"] == result["percentages"]["cash"]


# --- market selector ------------------------------------------------------


def test_market_selector_scores_and_ordering():
    item = _input()
    risk = risk_profile.risk_analysis(item)
    rows = market_selector.select_markets(item, risk, allocation.allocation(item, 1_000, risk))
    totals = [row["score"] + row["user_fit"] for row in rows]
    assert totals == sorted(totals, reverse=True)
    assert all(row["trend_score"] is None for row in rows)  # unmeasured -> None, never invented
    assert all(row["source"] == "rule_based_without_live_market_claim" for row in rows)
    assert {row["market"] for row in rows} == {"cash", "gold", "usd", "stocks", "crypto", "forex"}


def test_market_selector_prefers_requested_and_drops_excluded():
    item = _input(preferred_markets=["GOLD"], excluded_markets=["CASH"])
    risk = risk_profile.risk_analysis(item)
    rows = market_selector.select_markets(item, risk, allocation.allocation(item, 1_000, risk))
    by_market = {row["market"]: row for row in rows}
    assert "cash" not in by_market
    assert by_market["gold"]["user_fit"] == 90
    assert all(row["user_fit"] == 40 for name, row in by_market.items() if name != "gold")


def test_market_selector_crypto_score_depends_on_risk():
    low = FinanceInput(risk_tolerance="low")
    medium = FinanceInput(risk_tolerance="medium")
    low_rows = {r["market"]: r for r in market_selector.select_markets(
        low, risk_profile.risk_analysis(low), allocation.allocation(low, 1_000, risk_profile.risk_analysis(low)))}
    medium_rows = {r["market"]: r for r in market_selector.select_markets(
        medium, risk_profile.risk_analysis(medium), allocation.allocation(medium, 1_000, risk_profile.risk_analysis(medium)))}
    assert low_rows["crypto"]["score"] == 35
    assert medium_rows["crypto"]["score"] == 60


# --- scenarios / sensitivity / targets ------------------------------------


def test_scenarios_shock_portfolio_with_matching_investable_capital():
    item = _input()
    alloc = allocation.allocation(item, 1_000, risk_profile.risk_analysis(item))
    result = scenario_engine.scenarios({"investable_capital": 1_000}, alloc)
    assert set(result) == {"bear", "base", "bull", "stress"}
    changes = {name: row["portfolio_change"] for name, row in result.items()}
    assert changes["bear"] < 0 < changes["base"] < changes["bull"]
    assert changes["stress"] < 0
    assert all(row["method"] == "scenario_shocks" for row in result.values())


def test_sensitivity_signs_follow_asset_exposure():
    item = _input()
    alloc = allocation.allocation(item, 1_000, risk_profile.risk_analysis(item))
    result = scenario_engine.sensitivity(alloc)
    assert result["usd_plus_10"] == pytest.approx(alloc["percentages"]["usd"] * 0.10)
    assert result["gold_plus_15"] == pytest.approx(alloc["percentages"]["gold"] * 0.15)
    assert result["crypto_minus_30"] == pytest.approx(-alloc["percentages"]["crypto"] * 0.30)
    assert result["inflation_plus_10"] < 0


def test_targets_without_price_are_unknown():
    assert target_engine.targets() == {"status": "unknown", "method": "no_price_data"}


def test_targets_ordered_scenarios_with_invalidation():
    result = target_engine.targets(100, 0.1)
    assert result["bear"]["price"] < result["base"]["price"] < result["bull"]["price"]
    assert result["invalidation"] < result["bear"]["price"]
    assert result["method"] == "scenario_range_not_guaranteed"


# --- reporting / storage --------------------------------------------------


def _report():
    return {
        "financial_management": {
            "budget": {"total_budget": 1_000, "currency": "IRR"},
            "expenses": {"total_monthly": 500},
            "emergency_fund": {"target": 100, "gap": 10},
            "investable_capital": 400,
            "risk_profile": {"label": "medium", "score": 50},
            "allocation": {
                "percentages": {"cash": 0.5, "gold": 0.5},
                "amounts": {"cash": 200, "gold": 200},
            },
        },
        "market_analysis": {"selected_market": "cash", "status": "rule_based"},
        "confidence": {"overall": 42},
        "recommendation": "keep it",
        "json_path": "/tmp/report.json",
    }


def test_terminal_report_renders_allocation_and_market_lines(capsys):
    reporting.terminal(_report())
    out = capsys.readouterr().out
    assert "Budget: 1,000.00 IRR" in out
    assert "Emergency target: 100.00 | gap: 10.00" in out
    assert "RISK PROFILE: medium (50/100)" in out
    assert "cash" in out and "50.00%" in out
    assert "Selected market / asset: cash" in out
    assert "Confidence: 42/100" in out
    assert "JSON: /tmp/report.json" in out
    assert "not guarantees or instructions" in out


def test_save_json_creates_parents_and_serialises_fallbacks(tmp_path):
    target = tmp_path / "deep" / "nested" / "report.json"
    returned = storage.save_json({"value": object(), "path": tmp_path}, target)
    assert returned == str(target)
    payload = json.loads(target.read_text(encoding="utf-8"))
    assert payload["path"] == str(tmp_path)
    assert isinstance(payload["value"], str)


# --- validation -----------------------------------------------------------


def _valid_financial():
    return {"investable_capital": 10, "money_conservation": {"sum": 10}}


def _valid_allocation():
    return {
        "sum": 1.0,
        "percentages": {"cash": 0.5, "crypto": 0.5},
        "bounds": {"crypto_max": 0.5, "single_asset_max": 0.5},
    }


def test_validate_accepts_consistent_report():
    result = validation.validate(FinanceInput(budget=100), _valid_financial(), _valid_allocation())
    assert result["passed"] is True
    assert result["errors"] == []
    assert result["money_conservation"] == {"sum": 10}


def test_validate_collects_every_inconsistency():
    item = FinanceInput(budget=100)
    # Bypass construction-time checks to exercise the defensive validation.
    item.budget = -5
    item.safety_buffer_pct = 2
    item.investment_horizon_months = -1
    result = validation.validate(
        item,
        {"investable_capital": -1, "money_conservation": {}},
        {
            "sum": 0.5,
            "percentages": {"crypto": 0.6, "gold": 0.5},
            "bounds": {"crypto_max": 0.5, "single_asset_max": 0.4},
        },
    )
    assert result["passed"] is False
    assert "negative financial input: budget must be >= 0" in result["errors"]
    assert "safety_buffer_pct must be in [0, 1]" in result["errors"]
    assert "investment_horizon_months must be >= 0" in result["errors"]
    assert "allocation does not sum to 100%" in result["errors"]
    assert "crypto allocation 0.6 exceeds bound 0.5" in result["errors"]
    assert "gold allocation 0.5 exceeds bound 0.4" in result["errors"]
    assert "negative investable capital corrected to zero" in result["errors"]


# --- currency -------------------------------------------------------------


def test_currency_identity_conversion_is_known():
    result = currency.convert(10, "usd", "USD")
    assert result["amount"] == 10.0
    assert result["status"] == "known"
    assert result["source"] == "identity"


def test_currency_direct_and_inverse_rates():
    direct = currency.convert(10, "USD", "IRR", {"USD_IRR": 60_000})
    assert direct["amount"] == pytest.approx(600_000)
    assert direct["rate"] == pytest.approx(60_000)
    inverse = currency.convert(60_000, "IRR", "USD", {"USD_IRR": 60_000})
    assert inverse["amount"] == pytest.approx(1.0)
    assert inverse["rate"] == pytest.approx(1 / 60_000)


def test_currency_missing_rate_is_unknown_not_invented():
    result = currency.convert(10, "USD", "EUR")
    assert result["status"] == "unknown"
    assert result["amount"] is None
    assert result["source"] == "not_provided"


@pytest.mark.parametrize("bad_rate", [0, -1, "x", None, float("inf"), float("nan")])
def test_currency_invalid_rate_degrades_to_unknown(bad_rate):
    result = currency.convert(10, "USD", "IRR", {"USD_IRR": bad_rate})
    assert result["status"] == "unknown"
    assert result["amount"] is None
    assert result["source"] == "invalid_rate"


def test_rate_records_describe_configured_rates():
    records = currency.rate_records({"USD_IRR": 60_000})
    assert len(records) == 1
    assert records[0]["currency_pair"] == "USD_IRR"
    assert records[0]["rate"] == 60_000
    assert records[0]["source"] == "configured_or_user"
    assert records[0]["timestamp"]


# --- scoring --------------------------------------------------------------


def test_confidence_all_unknown_is_zero_and_conservative():
    result = scoring.confidence(None, None, None, None, None)
    assert result["overall"] == 0
    assert result["mode"] == "conservative"
    assert all(result[name] is None for name in (
        "data_quality", "source_agreement", "historical_stability", "user_fit", "signal_agreement"))


def test_confidence_clamps_components_before_weighting():
    result = scoring.confidence(2, -1, None, 0.5, None)
    assert result["data_quality"] == 100
    assert result["source_agreement"] == 0
    assert result["user_fit"] == 50
    assert result["overall"] == 54


def test_confidence_single_component_keeps_its_value():
    assert scoring.confidence(None, None, None, 0.5, None)["overall"] == 50


def test_confidence_below_fifty_switches_mode():
    assert scoring.confidence(0.4, None, None, None, None)["mode"] == "conservative"
    assert scoring.confidence(0.4, None, None, None, None)["overall"] == 40


def test_snapshot_data_quality_counts_nested_known_entries():
    market = {
        "a": {"status": "known", "value": 1},
        "b": {"status": "unknown", "value": None},
        "gold": {"g": {"status": "known", "value": 2}},
        "ignored": 5,
    }
    assert scoring.snapshot_data_quality(market) == pytest.approx(2 / 3)
    assert scoring.snapshot_data_quality({}) == 0.0


# --- data sources / schemas ------------------------------------------------


def test_unknown_source_defaults_and_reason():
    default = data_sources.unknown("x")
    assert (default["status"], default["value"], default["retrieved_at"], default["stale"]) == (
        "unknown", None, None, True)
    assert default["source"] == "not_configured"
    assert data_sources.unknown("y", "timeout")["source"] == "timeout"


def test_source_registry_entries_have_reliability_scores():
    registry = data_sources.source_registry()
    assert {row["name"] for row in registry} >= {"TGJU", "IMF", "World Bank"}
    assert all(0 <= row["reliability_score"] <= 1 for row in registry)


def test_finance_input_defaults_and_to_dict():
    item = FinanceInput()
    payload = item.to_dict()
    assert payload["currency"] == "IRR"
    assert payload["investment_horizon_months"] == 36
    assert payload["risk_tolerance"] == "medium"
    assert payload["safety_buffer_pct"] == 0.05
    assert payload is not item.__dict__


# --- engine ---------------------------------------------------------------


def test_engine_writes_all_artifacts_under_output_dir(tmp_path):
    report = engine.analyze_finances(
        {"budget": 1_000_000, "currency": "IRR", "risk_tolerance": "high",
         "investment_horizon_months": 36},
        str(tmp_path),
    )
    assert report["json_path"] == str(tmp_path / "combined_report.json")
    written = sorted(path.name for path in tmp_path.iterdir())
    assert written == [
        "audit_log.json", "combined_report.json", "financial_report.json", "market_report.json",
    ]
    combined = json.loads((tmp_path / "combined_report.json").read_text(encoding="utf-8"))
    assert combined["recommendation_id"] == report["recommendation_id"]
    assert combined["engine_version"] == report["engine_version"]
    assert "market_analysis" not in json.loads(
        (tmp_path / "financial_report.json").read_text(encoding="utf-8"))
    assert report["validation"]["passed"] is True


def test_engine_accepts_finance_input_and_ignores_unknown_keys(tmp_path):
    report = engine.analyze_finances(
        FinanceInput(budget=100, currency="USD"), str(tmp_path / "a")
    )
    assert report["financial_management"]["financial_profile"]["currency"] == "USD"
    report = engine.analyze_finances({"budget": 100, "unknown_key": object()}, str(tmp_path / "b"))
    assert report["financial_management"]["financial_profile"]["budget"] == 100


def test_engine_money_conservation_reserves_buffer_and_emergency_gap(tmp_path):
    payload = {
        "budget": 1_000_000,
        "monthly_expenses": 50_000,
        "emergency_fund": 0,
        "safety_buffer_pct": 0.05,
        "investment_horizon_months": 36,
    }
    report = engine.analyze_finances(payload, str(tmp_path))
    financial = report["financial_management"]
    conservation = financial["money_conservation"]
    assert conservation["buffer"] == pytest.approx(50_000)
    assert conservation["reserved"] == financial["emergency_fund"]["gap"]
    assert conservation["investments"] == financial["investable_capital"]
    assert conservation["sum"] == pytest.approx(
        conservation["reserved"] + conservation["buffer"] + conservation["investments"])
    assert report["recommendation"].startswith("prioritize emergency reserve")


def test_engine_short_horizon_reserves_near_term_debt_payment(tmp_path):
    payload = {
        "budget": 1_000_000,
        "monthly_debt_payment": 120_000,
        "investment_horizon_months": 6,
        "safety_buffer_pct": 0.05,
        "emergency_fund": 10**9,
    }
    report = engine.analyze_finances(payload, str(tmp_path))
    financial = report["financial_management"]
    near = 120_000 * (12 - 6) / 12
    expected = max(0, 1_000_000 - financial["emergency_fund"]["gap"] - near - 50_000)
    assert financial["investable_capital"] == pytest.approx(expected)
    assert report["recommendation"].startswith("use strategic allocation")


def test_engine_uses_only_explicit_valid_signal_agreement(tmp_path):
    valid = engine.analyze_finances(
        {"budget": 100, "market_signal": {"signal_agreement": 0.8}}, str(tmp_path / "valid"))
    assert valid["confidence"]["signal_agreement"] == 80

    for bad in (2, -0.1, "x", None):
        report = engine.analyze_finances(
            {"budget": 100, "market_signal": {"signal_agreement": bad}}, str(tmp_path / str(bad)))
        assert report["confidence"]["signal_agreement"] is None


def test_engine_derives_market_targets_from_supplied_signal(tmp_path):
    report = engine.analyze_finances(
        {"budget": 100, "market_signal": {"current_price": 100, "volatility_value": 0.2}},
        str(tmp_path),
    )
    targets = report["market_analysis"]["targets"]
    assert targets["base"]["price"] == 100
    assert targets["bear"]["price"] < targets["base"]["price"] < targets["bull"]["price"]
    assert report["market_analysis"]["status"] == "rule_based_with_unknown_dynamic_data"


def test_engine_market_snapshot_is_honestly_unknown(tmp_path):
    report = engine.analyze_finances({"budget": 100}, str(tmp_path))
    market = report["market_analysis"]["data"]
    for entry in (market["btc"], market["gold"]["gold_iran"], market["crypto"]["btc"]):
        assert entry["status"] == "unknown"
        assert entry["value"] is None
        assert entry["stale"] is True
    assert market["news"]["status"] == "unknown"
    assert market["geopolitical"]["geopolitical_risk_score"] is None
    assert report["market_analysis"]["selected_market"] == "cash"
