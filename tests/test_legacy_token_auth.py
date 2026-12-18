"""Optional token auth for the legacy FastAPI apps (#3).

With ``SIGNALO_API_TOKEN`` set, every non-health route of ``app.py``,
``api/*.py`` and ``strategies/*/api.py`` (including chart serving) requires
``Authorization: Bearer <token>`` or ``X-API-Token: <token>``, compares it
with :func:`hmac.compare_digest` and rejects with a generic 401. With the
variable unset, behaviour is unchanged and startup logs a loopback warning.
"""
from __future__ import annotations

import hmac
import importlib
import inspect
import logging

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

import signalo.api.auth as auth_module

TOKEN = "test-token-not-a-secret"

# (id, module, method, path, json body) -- one representative protected route
# per legacy app; heavy handlers are replaced in ``light_endpoints``.
APP_CASES = [
    ("signalo-app", "signalo.app", "GET", "/fasttest/status", None),
    ("management", "signalo.api.fastapi_managment", "GET", "/management/sources", None),
    ("combined", "signalo.api.fastapi_combined", "POST", "/combined/analyze", {"candles": 300}),
    ("alireza", "signalo.strategies.alirezastrategy.api", "POST", "/strategy/analyze", {"candle_count": 120}),
    ("market-predictor", "signalo.strategies.market_predictor.api", "POST", "/predict", {"candle_count": 200}),
    ("fast-signal-finder", "signalo.strategies.fast_signal_finder.api", "GET", "/models", None),
    ("personal-full-run", "signalo.strategies.personal_full_run.api", "GET", "/models", None),
]
CASE_IDS = [case[0] for case in APP_CASES]

HEALTH_CASES = [
    ("signalo.app", "/health"),
    ("signalo.app", "/api/v2/trading/health"),
    ("signalo.api.fastapi_managment", "/health"),
    ("signalo.api.fastapi_combined", "/health"),
    ("signalo.strategies.alirezastrategy.api", "/health"),
    ("signalo.strategies.market_predictor.api", "/health"),
    ("signalo.strategies.fast_signal_finder.api", "/health"),
    ("signalo.strategies.personal_full_run.api", "/health"),
]

CHART_CASES = [
    ("signalo.strategies.fast_signal_finder.api", "/scans/job-1/signals/1/chart"),
    ("signalo.strategies.personal_full_run.api", "/scans/job-1/top-signals/1/chart"),
    ("signalo.strategies.personal_full_run.api", "/charts/unknown"),
]


class _FakeService:
    def analyze(self, payload):
        return {"ok": True, "symbol": payload.symbol}


class _FakeEngine:
    def predict(self, payload):
        return {"ok": True}


@pytest.fixture
def token(monkeypatch):
    monkeypatch.setenv(auth_module.API_TOKEN_ENV, TOKEN)
    return TOKEN


@pytest.fixture
def light_endpoints(monkeypatch):
    """Replace heavy strategy/finance work behind the representative routes."""
    combined = importlib.import_module("signalo.api.fastapi_combined")
    alireza = importlib.import_module("signalo.strategies.alirezastrategy.api")
    predictor = importlib.import_module("signalo.strategies.market_predictor.api")
    monkeypatch.setattr(combined, "analyze_finances",
                        lambda data: {"financial_management": {}, "run_id": "test-run"})
    monkeypatch.setattr(combined, "run_analysis", lambda *args, **kwargs: {"ok": True})
    monkeypatch.setattr(alireza, "_service", _FakeService())
    monkeypatch.setattr(predictor, "_engine", _FakeEngine())


def _app(module_name: str):
    return importlib.import_module(module_name).app


def _request(client: TestClient, method: str, path: str, body, headers=None):
    if method == "GET":
        return client.get(path, headers=headers)
    return client.post(path, json=body, headers=headers)


# --- token set: protected routes -------------------------------------------

@pytest.mark.parametrize("case_id,module,method,path,body", APP_CASES, ids=CASE_IDS)
def test_missing_token_is_rejected(token, case_id, module, method, path, body):
    response = _request(TestClient(_app(module)), method, path, body)
    assert response.status_code == 401, response.text
    assert response.json() == {"detail": auth_module.UNAUTHORIZED}
    assert response.headers["www-authenticate"] == "Bearer"
    # The rejection never echoes the configured token.
    assert token not in response.text


@pytest.mark.parametrize("case_id,module,method,path,body", APP_CASES, ids=CASE_IDS)
def test_wrong_token_is_rejected(token, case_id, module, method, path, body):
    client = TestClient(_app(module))
    for headers in (
        {"Authorization": "Bearer wrong-token"},
        {"X-API-Token": "wrong-token"},
        {"Authorization": f"Basic {TOKEN}"},  # right value, wrong scheme
        {"Authorization": "Bearer "},
    ):
        response = _request(client, method, path, body, headers)
        assert response.status_code == 401, (headers, response.text)
        assert response.json() == {"detail": auth_module.UNAUTHORIZED}
        assert token not in response.text


@pytest.mark.parametrize("case_id,module,method,path,body", APP_CASES, ids=CASE_IDS)
def test_both_header_forms_are_accepted(token, light_endpoints, case_id, module, method, path, body):
    client = TestClient(_app(module))
    for headers in (
        {"Authorization": f"Bearer {TOKEN}"},
        {"Authorization": f"bearer {TOKEN}"},  # scheme is case-insensitive
        {"X-API-Token": TOKEN},
        {"x-api-token": TOKEN},  # header names are case-insensitive
    ):
        response = _request(client, method, path, body, headers)
        assert response.status_code == 200, (headers, response.text)


@pytest.mark.parametrize("case_id,module,method,path,body", APP_CASES, ids=CASE_IDS)
def test_token_unset_keeps_current_behaviour(monkeypatch, light_endpoints, case_id, module, method, path, body):
    monkeypatch.delenv(auth_module.API_TOKEN_ENV, raising=False)
    response = _request(TestClient(_app(module)), method, path, body)
    assert response.status_code == 200, response.text


# --- health is a liveness probe and stays open -----------------------------

@pytest.mark.parametrize("module,path", HEALTH_CASES, ids=[f"{m}-{p}" for m, p in HEALTH_CASES])
def test_health_endpoints_stay_open(token, module, path):
    response = TestClient(_app(module)).get(path)
    assert response.status_code == 200, response.text


# --- chart serving is covered too ------------------------------------------

@pytest.mark.parametrize("module,path", CHART_CASES, ids=[f"{m}-{p}" for m, p in CHART_CASES])
def test_chart_routes_require_token(token, module, path):
    client = TestClient(_app(module))
    assert client.get(path).status_code == 401
    # An authorized request reaches the route: 404 means unknown job/chart,
    # not a rejected credential.
    assert client.get(path, headers={"X-API-Token": TOKEN}).status_code == 404


# --- comparison primitive and startup warning ------------------------------

def test_token_comparison_uses_hmac_compare_digest(token, monkeypatch):
    assert "hmac.compare_digest" in inspect.getsource(auth_module)
    calls = []
    real = hmac.compare_digest

    def recording_compare(left, right):
        calls.append((left, right))
        return real(left, right)

    monkeypatch.setattr(auth_module.hmac, "compare_digest", recording_compare)
    response = TestClient(_app("signalo.app")).get("/fasttest/status", headers={"X-API-Token": TOKEN})
    assert response.status_code == 200
    assert calls


def test_blank_token_is_treated_as_unset(monkeypatch):
    monkeypatch.setenv(auth_module.API_TOKEN_ENV, "   ")
    assert auth_module.configured_token() is None


def test_install_warns_when_token_is_unset(monkeypatch, caplog):
    monkeypatch.delenv(auth_module.API_TOKEN_ENV, raising=False)
    with caplog.at_level(logging.WARNING, logger=auth_module.LOG.name):
        auth_module.install_token_auth(FastAPI(title="warning-test"))
    assert auth_module.API_TOKEN_ENV in caplog.text
    assert "UNAUTHENTICATED" in caplog.text
    assert "loopback" in caplog.text


def test_install_does_not_warn_when_token_is_set(token, caplog):
    with caplog.at_level(logging.WARNING, logger=auth_module.LOG.name):
        auth_module.install_token_auth(FastAPI(title="quiet-test"))
    assert "is not set" not in caplog.text
