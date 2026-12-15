from pathlib import Path
from fastapi.testclient import TestClient
from signalo.api.fastapi_managment import app as management_app
from signalo.api.fastapi_combined import app as combined_app


def test_management_health_and_sources():
    client = TestClient(management_app)
    assert client.get('/health').json()['status'] == 'ok'
    assert client.get('/management/sources').status_code == 200


def test_combined_health():
    client = TestClient(combined_app)
    assert client.get('/health').json()['status'] == 'ok'
