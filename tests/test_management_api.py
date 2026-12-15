from pathlib import Path
from fastapi.testclient import TestClient
from signalo.api.fastapi_managment import app as management_app
from signalo.api.fastapi_combined import app as combined_app


def test_management_api():
    client = TestClient(management_app)
    assert client.get('/health').status_code == 200
    response = client.post('/management/analyze', json={'budget': 1000000, 'currency': 'IRR', 'risk_tolerance': 'low'})
    assert response.status_code == 200
    assert 'financial_management' in response.json()


def test_combined_api_health():
    assert TestClient(combined_app).get('/health').json()['status'] == 'ok'
