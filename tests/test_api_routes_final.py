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
