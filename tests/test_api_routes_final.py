from pathlib import Path
from fastapi.testclient import TestClient
from signalo.app import app


def test_required_routes_are_present():
    client = TestClient(app)
    assert client.get('/health').status_code == 200
    assert client.get('/api/v2/trading/health').status_code == 200
    assert client.get('/fasttest/status').status_code == 200


def test_legacy_health_still_works():
    assert TestClient(app).get('/health').json()['status'] == 'ok'


def test_trading_health_makes_no_fabricated_claims():
    # #17: no persisted model is loaded and no RiskGuard check runs here,
    # so the endpoint must not claim AVAILABLE/PASS.
    body = TestClient(app).get('/api/v2/trading/health').json()
    assert body['api_status'] == 'ok'
    assert body['model_status'] == 'UNKNOWN'
    assert body['risk_status'] == 'UNKNOWN'
    assert body['drift_status'] == 'UNKNOWN'


def test_trading_health_reports_unavailable_when_assistant_unconstructible(monkeypatch):
    import signalo.api.fastapi_trading as trading_module

    class _BrokenAssistant:
        def __init__(self):
            raise RuntimeError("assistant unavailable")

    monkeypatch.setattr(trading_module, "TradingAssistant", _BrokenAssistant)
    body = TestClient(app).get('/api/v2/trading/health').json()
    assert body['model_status'] == 'UNAVAILABLE'
    assert body['risk_status'] == 'UNKNOWN'
