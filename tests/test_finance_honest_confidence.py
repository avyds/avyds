"""Finance honesty (#20): confidence derived from actual snapshot statuses
(unknown contributes 0 / is excluded, never invented constants), unknown
snapshots report retrieved_at=None + stale=True, allocation percentages are
clipped to the risk-profile bounds and renormalised, FinanceInput rejects
invalid values at construction, invalid FX rates degrade to unknown in
currency.convert, and validation failures map to HTTP 422 in the legacy
management/combined APIs.
"""
import pytest
from fastapi.testclient import TestClient

import signalo.api.fastapi_combined as combined_module
import signalo.api.fastapi_managment as managment_module
from signalo.finance.allocation import allocation
from signalo.finance.currency import convert
from signalo.finance.data_sources import unknown
from signalo.finance.engine import analyze_finances
from signalo.finance.market_data import snapshot
from signalo.finance.risk_profile import risk_analysis
from signalo.finance.schemas import FINANCE_MONEY_FIELDS, FinanceInput
from signalo.finance.scoring import confidence, snapshot_data_quality


# --- unknown() snapshot freshness ------------------------------------------

def test_unknown_snapshot_is_not_fresh():
    entry = unknown("btc")
    assert entry["status"] == "unknown"
    assert entry["value"] is None
    assert entry["retrieved_at"] is None
    assert entry["stale"] is True


def test_snapshot_entries_are_stale_with_no_retrieval_time():
    for entry in snapshot().values():
        assert entry["status"] == "unknown"
        assert entry["retrieved_at"] is None
        assert entry["stale"] is True


# --- confidence derived from actual snapshot statuses ------------------------

def test_all_unknown_input_yields_zero_data_quality_and_conservative_mode(tmp_path):
    report = analyze_finances(
        {"budget": 1_000_000, "currency": "IRR", "risk_tolerance": "medium",
         "investment_horizon_months": 36},
        str(tmp_path),
    )
    conf = report["confidence"]
    assert conf["data_quality"] == 0
    assert conf["mode"] != "standard"
    assert conf["mode"] == "conservative"
    assert conf["overall"] < 50
    # Components the engine does not measure are excluded (None), not the
    # historical invented 0.35 / 0.40 / 0.50 constants.
    assert conf["source_agreement"] is None
    assert conf["historical_stability"] is None
    assert conf["signal_agreement"] is None


def test_snapshot_data_quality_counts_only_known_entries():
    assert snapshot_data_quality({}) == 0.0
    all_unknown = {"a": unknown("a"), "gold": {"g": unknown("g")}}
    assert snapshot_data_quality(all_unknown) == 0.0
    mixed = {
        "a": {"status": "known", "value": 12},
        "b": unknown("b"),
        "gold": {"g": {"status": "known", "value": 3}},
    }
    assert snapshot_data_quality(mixed) == pytest.approx(2 / 3)


def test_confidence_drops_none_components_and_renormalises():
    # Mirrors intelligence/confidence_engine.py None-dropping semantics.
    only_user_fit = confidence(None, None, None, 0.65, None)
    assert only_user_fit["overall"] == 65
    assert only_user_fit["data_quality"] is None
    # A measured 0 data_quality stays in the mix and holds the mode down:
    # (0*.25 + .65*.20) / (.25+.20) -> 29, i.e. conservative, not standard.
    zero_quality = confidence(0.0, None, None, 0.65, None)
    assert zero_quality["data_quality"] == 0
    assert zero_quality["overall"] == 29
    assert zero_quality["mode"] == "conservative"
    # Fully measured inputs keep the historical weighted behaviour.
    assert confidence(1, 1, 1, 1, 1)["overall"] == 100
    assert confidence(None, None, None, None, None)["overall"] == 0


# --- allocation bounds enforced (clip + renormalise) -------------------------

RISK_LABELS = ["very_low", "low", "medium", "high", "very_high"]
# Horizons the profiles branch on are <12 vs >=12 (allocation.py); 0/11/36
# are the issue's set and 12 is the branch boundary.
HORIZONS = [0, 11, 12, 36]


@pytest.mark.parametrize("risk_label", RISK_LABELS)
@pytest.mark.parametrize("horizon", HORIZONS)
@pytest.mark.parametrize("market_signal", [None, {"volatility": "high"}])
def test_allocation_never_exceeds_risk_bounds(risk_label, horizon, market_signal):
    i = FinanceInput(
        budget=1_000_000,
        risk_tolerance=risk_label,
        investment_horizon_months=horizon,
    )
    risk = risk_analysis(i)
    assert risk["label"] == risk_label
    alloc = allocation(i, 950_000, risk, market_signal)
    percentages = alloc["percentages"]
    assert alloc["bounds"] == {
        "crypto_max": risk["max_crypto_pct"],
        "single_asset_max": risk["max_single_asset_pct"],
    }
    assert sum(percentages.values()) == pytest.approx(1.0, abs=1e-9)
    assert alloc["sum"] == pytest.approx(1.0, abs=1e-9)
    for asset, pct in percentages.items():
        bound = (
            risk["max_crypto_pct"]
            if asset == "crypto"
            else risk["max_single_asset_pct"]
        )
        assert pct <= bound + 1e-12, (risk_label, horizon, asset, pct, bound)
        assert pct >= 0
    assert sum(alloc["amounts"].values()) == pytest.approx(950_000)


def test_previously_violating_allocations_are_clipped(tmp_path):
    # very_high used to execute crypto 25% > max 20%.
    report = analyze_finances(
        {"budget": 1_000_000, "risk_tolerance": "very_high",
         "investment_horizon_months": 36},
        str(tmp_path / "vh"),
    )
    alloc = report["financial_management"]["allocation"]
    assert alloc["percentages"]["crypto"] <= alloc["bounds"]["crypto_max"] + 1e-12
    assert report["validation"]["passed"]

    # very_low used to execute cash 45% > max single-asset 25%.
    report = analyze_finances(
        {"budget": 1_000_000, "risk_tolerance": "very_low",
         "investment_horizon_months": 0},
        str(tmp_path / "vl"),
    )
    alloc = report["financial_management"]["allocation"]
    assert alloc["bounds"]["single_asset_max"] == 0.25
    assert alloc["percentages"]["cash"] <= 0.25 + 1e-12
    assert report["validation"]["passed"]


# --- FinanceInput.__post_init__ validation -----------------------------------

@pytest.mark.parametrize("field_name", FINANCE_MONEY_FIELDS)
def test_negative_money_fields_rejected(field_name):
    with pytest.raises(ValueError, match=field_name):
        FinanceInput(**{field_name: -1})


@pytest.mark.parametrize("safety_buffer_pct", [-0.01, 1.5, 2])
def test_safety_buffer_pct_out_of_range_rejected(safety_buffer_pct):
    with pytest.raises(ValueError, match="safety_buffer_pct"):
        FinanceInput(safety_buffer_pct=safety_buffer_pct)


def test_negative_horizon_rejected():
    with pytest.raises(ValueError, match="investment_horizon_months"):
        FinanceInput(investment_horizon_months=-1)


def test_negative_debt_interest_rate_rejected():
    with pytest.raises(ValueError, match="debt_interest_rate"):
        FinanceInput(debt_interest_rate=-0.01)


@pytest.mark.parametrize("rate", [0, -1, -0.5])
def test_non_positive_exchange_rate_rejected_at_input_boundary(rate):
    with pytest.raises(ValueError, match="exchange_rates"):
        FinanceInput(exchange_rates={"USD_IRR": rate})


def test_boundary_valid_inputs_accepted():
    FinanceInput(safety_buffer_pct=0)
    FinanceInput(safety_buffer_pct=1)
    FinanceInput(investment_horizon_months=0)
    FinanceInput(debt_interest_rate=0)
    FinanceInput(budget=0, exchange_rates={"USD_IRR": 42000.0})
    FinanceInput()


# --- currency.convert: invalid rates degrade to unknown, never raise --------

@pytest.mark.parametrize("rates", [
    {"IRR_USD": 0},       # zero inverse rate (was ZeroDivisionError)
    {"IRR_USD": -5},      # negative inverse rate
    {"USD_IRR": 0},       # zero direct rate
    {"USD_IRR": -42000},  # negative direct rate
    {"IRR_USD": "n/a"},   # non-numeric inverse rate
])
def test_invalid_fx_rate_is_graceful_unknown(rates):
    result = convert(100, "USD", "IRR", rates)
    assert result["status"] == "unknown"
    assert result["amount"] is None
    assert result["currency"] == "IRR"


def test_valid_fx_rates_still_convert():
    direct = convert(2, "USD", "IRR", {"USD_IRR": 42000})
    assert direct["status"] == "known"
    assert direct["amount"] == pytest.approx(84000)
    inverse = convert(100, "USD", "IRR", {"IRR_USD": 0.00002})
    assert inverse["status"] == "known"
    assert inverse["amount"] == pytest.approx(5_000_000)
    assert convert(100, "USD", "IRR", {})["status"] == "unknown"


# --- API mapping: validation failures -> HTTP 422 ----------------------------

def test_management_api_maps_validation_failure_to_422(monkeypatch):
    monkeypatch.setattr(
        managment_module, "analyze_finances",
        lambda data: {"validation": {"passed": False, "errors": ["boom"]}},
    )
    client = TestClient(managment_module.app, raise_server_exceptions=False)
    response = client.post("/management/analyze", json={"budget": 1000})
    assert response.status_code == 422, response.text


def test_combined_api_maps_validation_failure_to_422(monkeypatch):
    calls = []
    monkeypatch.setattr(
        combined_module, "analyze_finances",
        lambda data: {"validation": {"passed": False, "errors": ["boom"]}},
    )
    monkeypatch.setattr(
        combined_module, "run_analysis",
        lambda *a, **k: calls.append(True) or {"ok": True},
    )
    client = TestClient(combined_module.app, raise_server_exceptions=False)
    response = client.post("/combined/analyze", json={"budget": 1000})
    assert response.status_code == 422, response.text
    assert calls == []  # market analysis must not run on a rejected finance input


def test_management_api_success_response_unchanged(monkeypatch):
    monkeypatch.setattr(
        managment_module, "analyze_finances",
        lambda data: {"validation": {"passed": True, "errors": []}, "ok": True},
    )
    client = TestClient(managment_module.app, raise_server_exceptions=False)
    response = client.post("/management/analyze", json={"budget": 1000})
    assert response.status_code == 200
    assert response.json() == {"validation": {"passed": True, "errors": []}, "ok": True}


def test_combined_api_success_response_unchanged(monkeypatch):
    monkeypatch.setattr(
        combined_module, "analyze_finances",
        lambda data: {
            "validation": {"passed": True, "errors": []},
            "financial_management": {"x": 1},
            "run_id": "fin-1",
        },
    )
    monkeypatch.setattr(combined_module, "run_analysis", lambda *a, **k: {"ok": True})
    client = TestClient(combined_module.app, raise_server_exceptions=False)
    response = client.post("/combined/analyze", json={"budget": 1000})
    assert response.status_code == 200
    assert response.json() == {
        "financial_management": {"x": 1},
        "market_analysis": {"ok": True},
        "run_id": "fin-1",
    }


@pytest.mark.parametrize("payload", [
    {"safety_buffer_pct": 1.5},
    {"safety_buffer_pct": -0.1},
    {"exchange_rates": {"USD_IRR": 0}},
    {"exchange_rates": {"USD_IRR": -1}},
])
def test_apis_reject_invalid_finance_inputs_with_422(payload):
    management = TestClient(managment_module.app, raise_server_exceptions=False)
    assert management.post("/management/analyze", json=payload).status_code == 422
    combined = TestClient(combined_module.app, raise_server_exceptions=False)
    assert combined.post("/combined/analyze", json=payload).status_code == 422


def test_management_api_real_all_unknown_report_is_consistent(tmp_path, monkeypatch):
    # End-to-end through the real engine (output redirected to tmp_path via
    # a thin wrapper that only changes output_dir).
    real_analyze = managment_module.analyze_finances
    monkeypatch.setattr(
        managment_module, "analyze_finances",
        lambda data: real_analyze(data, str(tmp_path)),
    )
    client = TestClient(managment_module.app, raise_server_exceptions=False)
    response = client.post(
        "/management/analyze",
        json={"budget": 1_000_000, "currency": "IRR", "risk_tolerance": "very_high"},
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["validation"]["passed"]
    assert body["confidence"]["data_quality"] == 0
    assert body["confidence"]["mode"] == "conservative"
    alloc = body["financial_management"]["allocation"]
    assert alloc["percentages"]["crypto"] <= alloc["bounds"]["crypto_max"] + 1e-12
