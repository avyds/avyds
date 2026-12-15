"""Legacy input bounds (#15): negative/oversized numeric and list inputs on
legacy endpoints are rejected with 422 (scheduler profiles: ValueError)
instead of misleading 200s. Boundary-valid and default requests stay accepted.
Heavy work is mocked, following tests/test_path_containment.py conventions.
"""
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

import signalo.api.fastapi_combined as combined_module
import signalo.api.fastapi_managment as managment_module
import signalo.api.fastapi_trading as trading_module
from signalo.api.fastapi_combined import CombinedInput
from signalo.api.fasttest_api import FastTestRunRequest
from signalo.app import app as main_app


# --- combined finance + market (api/fastapi_combined.py) --------------------

@pytest.fixture
def combined_client(monkeypatch):
    monkeypatch.setattr(
        combined_module, "analyze_finances",
        lambda data: {"financial_management": {}, "run_id": "fin-1"},
    )
    monkeypatch.setattr(combined_module, "run_analysis", lambda *a, **k: {"ok": True})
    return TestClient(combined_module.app, raise_server_exceptions=False)


@pytest.mark.parametrize("candles", [-5, 0, 99, 20_001, 10**9])
def test_combined_rejects_out_of_range_candles(combined_client, candles):
    r = combined_client.post("/combined/analyze", json={"candles": candles})
    assert r.status_code == 422, (candles, r.text)


@pytest.mark.parametrize("payload", [
    {"monthly_income": -1},
    {"debt": -0.01},
    {"monthly_debt_payment": -5},
    {"investment_horizon_months": -1},
    {"investment_horizon_months": 1201},
])
def test_combined_rejects_negative_finance_fields(combined_client, payload):
    r = combined_client.post("/combined/analyze", json=payload)
    assert r.status_code == 422, (payload, r.text)


@pytest.mark.parametrize("candles", [100, 300, 20_000])
def test_combined_accepts_boundary_candles(combined_client, candles):
    r = combined_client.post("/combined/analyze", json={"candles": candles})
    assert r.status_code == 200, (candles, r.text)


def test_combined_defaults_unchanged(combined_client):
    body = CombinedInput()
    assert (body.candles, body.budget, body.investment_horizon_months) == (300, 0, 36)
    assert combined_client.post("/combined/analyze", json={}).status_code == 200


# --- personal financial management (api/fastapi_managment.py) ---------------

@pytest.fixture
def managment_client(monkeypatch):
    monkeypatch.setattr(managment_module, "analyze_finances", lambda data: {"ok": True})
    return TestClient(managment_module.app, raise_server_exceptions=False)


@pytest.mark.parametrize("payload", [
    {"investment_horizon_months": -1},
    {"investment_horizon_months": 1201},
    {"preferred_markets": ["crypto"] * 101},
    {"excluded_markets": ["crypto"] * 101},
])
def test_management_rejects_out_of_range(managment_client, payload):
    r = managment_client.post("/management/analyze", json=payload)
    assert r.status_code == 422, (payload, r.text)


def test_management_defaults_unchanged(managment_client):
    assert managment_client.post("/management/analyze", json={}).status_code == 200
    ok = managment_client.post(
        "/management/analyze",
        json={"investment_horizon_months": 1200, "preferred_markets": ["crypto"] * 100},
    )
    assert ok.status_code == 200, ok.text


# --- trading intelligence (api/fastapi_trading.py, mounted on signalo.app) --

@pytest.fixture
def trading_client(monkeypatch):
    class _Result:
        def model_dump(self):
            return {"ok": True}

    class _FakeAssistant:
        def analyze(self, *args, **kwargs):
            return _Result()

    monkeypatch.setattr(trading_module, "TradingAssistant", _FakeAssistant)
    return TestClient(main_app, raise_server_exceptions=False)


def test_trading_rejects_oversized_candles_list(trading_client):
    r = trading_client.post(
        "/api/v2/trading/analyze", json={"candles": [{"close": 1}] * 20_001})
    assert r.status_code == 422, r.text[:300]


def test_trading_rejects_oversized_predictions_list(trading_client):
    r = trading_client.post(
        "/api/v2/trading/analyze",
        json={"candles": [{"close": 1}], "model_predictions": [0.5] * 20_001},
    )
    assert r.status_code == 422, r.text[:300]


def test_trading_rejects_negative_account_equity(trading_client):
    r = trading_client.post(
        "/api/v2/trading/analyze",
        json={"candles": [{"close": 1}], "account_equity": -1},
    )
    assert r.status_code == 422, r.text[:300]


def test_trading_accepts_boundary_list_lengths(trading_client):
    r = trading_client.post(
        "/api/v2/trading/analyze",
        json={"candles": [{"close": 1}] * 20_000, "model_predictions": [], "account_equity": 0},
    )
    assert r.status_code == 200, r.text[:300]
    r = trading_client.post("/api/v2/trading/analyze", json={"candles": [{"close": 1}]})
    assert r.status_code == 200, r.text[:300]


# --- fasttest runner (api/fasttest_api.py, mounted on signalo.app) ----------

@pytest.mark.parametrize("payload", [
    {"max_rows": -5},
    {"max_rows": 0},
    {"max_rows": 20_001},
    {"simulations": -1},
    {"simulations": 10_001},
])
def test_fasttest_rejects_out_of_range(payload):
    r = TestClient(main_app, raise_server_exceptions=False).post("/fasttest/run", json=payload)
    assert r.status_code == 422, (payload, r.text)


def test_fasttest_accepts_boundaries_and_defaults(monkeypatch):
    import signalo.runners.fasttest_final as fasttest_runner

    monkeypatch.setattr(
        fasttest_runner, "run",
        lambda args: {"run_id": "run-1", "summary": {"max_rows": args.max_rows, "simulations": args.simulations}},
    )
    client = TestClient(main_app, raise_server_exceptions=False)
    for payload in ({}, {"max_rows": 1, "simulations": 0}, {"max_rows": 20_000, "simulations": 10_000}):
        r = client.post("/fasttest/run", json=payload)
        assert r.status_code == 200, (payload, r.text)
    body = FastTestRunRequest()
    assert (body.max_rows, body.simulations) == (2000, 1000)


# --- strategy APIs: alireza + market_predictor -------------------------------

def test_alirezastrategy_candle_count_bounds(monkeypatch):
    import signalo.strategies.alirezastrategy.api as alireza_api

    class _FakeService:
        def analyze(self, payload):
            return {"ok": True, "candle_count": payload.candle_count}

    monkeypatch.setattr(alireza_api, "_service", _FakeService())
    client = TestClient(alireza_api.app, raise_server_exceptions=False)
    for bad in (0, -1, 20_001):
        r = client.post("/strategy/analyze", json={"candle_count": bad})
        assert r.status_code == 422, (bad, r.text)
    for good in (1, 1000, 20_000):
        r = client.post("/strategy/analyze", json={"candle_count": good})
        assert r.status_code == 200 and r.json()["candle_count"] == good, (good, r.text)
    assert alireza_api.AnalyzeRequest().candle_count == 1000


def test_market_predictor_candle_count_bounds(monkeypatch):
    import signalo.strategies.market_predictor.api as predictor_api

    class _FakeEngine:
        def predict(self, payload):
            return {"ok": True, "candle_count": payload.candle_count}

    monkeypatch.setattr(predictor_api, "_engine", _FakeEngine())
    client = TestClient(predictor_api.app, raise_server_exceptions=False)
    for bad in (0, -1, 20_001):
        r = client.post("/predict", json={"candle_count": bad})
        assert r.status_code == 422, (bad, r.text)
    for good in (1, 1000, 20_000):
        r = client.post("/predict", json={"candle_count": good})
        assert r.status_code == 200 and r.json()["candle_count"] == good, (good, r.text)
    assert predictor_api.PredictRequest().candle_count == 1000


# --- already-bounded strategy APIs: regression + list caps -------------------

def test_personal_and_fast_signal_bounds_still_enforced():
    import signalo.strategies.fast_signal_finder.api as fast_api
    import signalo.strategies.personal_full_run.api as personal_api

    personal = TestClient(personal_api.app, raise_server_exceptions=False)
    for payload in (
        {"model": "x", "analysis_candles": 79},
        {"model": "x", "analysis_candles": 20_001},
        {"model": "x", "chart_candles": 14},
        {"model": "x", "symbols": ["BTCUSDT"] * 1001},
        {"model": "x", "timeframes": ["1h"] * 101},
    ):
        r = personal.post("/scans", json=payload)
        assert r.status_code == 422, (payload, r.text)

    fast = TestClient(fast_api.app, raise_server_exceptions=False)
    for payload in ({"model": "x", "analysis_candles": -1}, {"model": "x", "analysis_candles": 20_001}):
        r = fast.post("/scans", json=payload)
        assert r.status_code == 422, (payload, r.text)


# --- scheduler profiles (scheduler/cycle_runner.py) --------------------------

def _profile(**overrides):
    from signalo.scheduler.cycle_runner import CycleProfile

    data = {"name": "t", "symbols": ["BTCUSDT"]}
    data.update(overrides)
    return CycleProfile.from_dict(data)


@pytest.mark.parametrize("overrides,field", [
    ({"interval_minutes": 0}, "interval_minutes"),
    ({"interval_minutes": -5}, "interval_minutes"),
    ({"analysis_candles": -5}, "analysis_candles"),
    ({"analysis_candles": 79}, "analysis_candles"),
    ({"analysis_candles": 20_001}, "analysis_candles"),
    ({"analysis_candles": "many"}, "analysis_candles"),
    ({"chart_candles": -1}, "chart_candles"),
    ({"chart_candles": 14}, "chart_candles"),
    ({"chart_candles": 301}, "chart_candles"),
    ({"target_signals": -1}, "target_signals"),
    ({"target_signals": 10_001}, "target_signals"),
    ({"target_signals": True}, "target_signals"),
    ({"symbols": [], "universe": {"source": "fixed", "limit": -1}}, "universe.limit"),
    ({"symbols": [], "universe": {"source": "fixed", "limit": 10_001}}, "universe.limit"),
])
def test_scheduler_profile_rejects_out_of_range(overrides, field):
    with pytest.raises(ValueError, match=field):
        _profile(**overrides)


def test_scheduler_profile_defaults_and_boundaries_unchanged():
    profile = _profile()
    assert (profile.interval_minutes, profile.target_signals,
            profile.analysis_candles, profile.chart_candles) == (60, 10, 500, 70)
    low = _profile(analysis_candles=80, chart_candles=15, target_signals=0)
    assert (low.analysis_candles, low.chart_candles, low.target_signals) == (80, 15, 0)
    high = _profile(analysis_candles=20_000, chart_candles=300, target_signals=10_000)
    assert (high.analysis_candles, high.chart_candles, high.target_signals) == (20_000, 300, 10_000)


def test_shipped_scheduler_profiles_still_load():
    from signalo.scheduler.cycle_runner import load_profiles

    path = Path(__file__).resolve().parents[1] / "src" / "signalo" / "scheduler" / "profiles.json"
    profiles = load_profiles(path)
    assert [p.name for p in profiles] == ["full_scalp_scan", "major_pairs_watchlist"]
    assert [(p.analysis_candles, p.chart_candles, p.target_signals) for p in profiles] == [
        (500, 70, 10), (300, 70, 0)]
