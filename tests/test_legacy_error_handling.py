"""Legacy FastAPI error handling (#37).

Client-facing errors stay generic/field-level (no absolute paths, no
traceback), the full exception is logged server-side, scan-job public
payloads expose neither traceback nor absolute output_dir, invalid combined
market input is rejected before finance artifacts are written, and a broken
router import aborts startup instead of serving a partial API.
"""
import json
import sys
from dataclasses import asdict
from pathlib import Path

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

import signalo.api.fastapi_combined as combined_module
import signalo.api.fastapi_trading as trading_module
import signalo.app as app_module
import signalo.paths as paths_module
from signalo.core.public import sanitize_public
from signalo.strategies.fast_signal_finder.core import FastScanRequest, FastSignalFinderService
from signalo.strategies.personal_full_run.core import PersonalFullRunService, ScanRequest


@pytest.fixture
def roots(tmp_path, monkeypatch):
    """Point the read/write roots at tmp_path locations (same as #11 tests)."""
    samples = tmp_path / "samples"
    outputs = tmp_path / "outputs"
    samples.mkdir()
    outputs.mkdir()
    monkeypatch.setattr(paths_module, "SAMPLES_DIR", samples)
    monkeypatch.setattr(paths_module, "OUTPUTS_DIR", outputs)
    return samples, outputs


def _outside(tmp_path) -> str:
    return str(tmp_path / "outside" / "run")


def _assert_detail_has_no_path(detail) -> None:
    assert "/" not in json.dumps(detail), detail


# --- 4xx details never echo the rejected path --------------------------------

def test_main_app_bad_path_detail_has_no_path(roots, tmp_path):
    response = TestClient(app_module.app).post("/predict", json={"output_dir": _outside(tmp_path)})
    assert response.status_code == 422, response.text
    _assert_detail_has_no_path(response.json()["detail"])


def test_fasttest_bad_path_detail_has_no_path(roots, tmp_path):
    response = TestClient(app_module.app).post("/fasttest/run", json={"output_dir": _outside(tmp_path)})
    assert response.status_code == 422, response.text
    _assert_detail_has_no_path(response.json()["detail"])


def test_fast_signal_finder_bad_path_detail_has_no_path(roots, tmp_path):
    from signalo.strategies.fast_signal_finder.api import app

    client = TestClient(app)
    for payload in (
        {"model": "whatever", "output_dir": _outside(tmp_path)},
    ):
        response = client.post("/scans", json=payload)
        assert response.status_code == 422, response.text
        _assert_detail_has_no_path(response.json()["detail"])


def test_personal_full_run_bad_path_detail_has_no_path(roots, tmp_path):
    from signalo.strategies.personal_full_run.api import app

    client = TestClient(app)
    response = client.post("/scans", json={"model": "whatever", "output_dir": _outside(tmp_path)})
    assert response.status_code == 422, response.text
    _assert_detail_has_no_path(response.json()["detail"])
    response = client.post("/signals/find", json={
        "model": "whatever", "symbol": "BTCUSDT", "timeframe": "1h",
        "output_dir": _outside(tmp_path),
    })
    assert response.status_code == 422, response.text
    _assert_detail_has_no_path(response.json()["detail"])


def test_strategy_apis_bad_path_detail_has_no_path(roots, tmp_path):
    from signalo.strategies.alirezastrategy.api import app as alireza_app
    from signalo.strategies.market_predictor.api import app as predictor_app

    alireza = TestClient(alireza_app)
    predictor = TestClient(predictor_app)
    response = alireza.post("/strategy/analyze", json={"raw_csv": _outside(tmp_path)})
    assert response.status_code == 422, response.text
    _assert_detail_has_no_path(response.json()["detail"])
    response = predictor.post("/predict", json={"raw_csv": _outside(tmp_path)})
    assert response.status_code == 422, response.text
    _assert_detail_has_no_path(response.json()["detail"])


# --- unexpected failures: generic detail, full traceback in the server log --

def test_trading_error_is_generic_and_logged(monkeypatch, caplog, tmp_path):
    class _BrokenAssistant:
        def analyze(self, *args, **kwargs):
            raise RuntimeError(f"boom at {tmp_path}/secret.txt")

    monkeypatch.setattr(trading_module, "TradingAssistant", _BrokenAssistant)
    client = TestClient(app_module.app, raise_server_exceptions=False)
    with caplog.at_level("ERROR"):
        response = client.post("/api/v2/trading/analyze", json={"candles": [{"close": 1}]})
    assert response.status_code == 400, response.text
    assert "secret.txt" not in response.text
    assert str(tmp_path) not in response.text
    assert any(record.exc_info for record in caplog.records)


def test_fasttest_error_is_generic_and_logged(monkeypatch, caplog, tmp_path):
    import signalo.runners.fasttest_final as fasttest_runner

    def _boom(args):
        raise RuntimeError(f"boom at {tmp_path}/secret.txt")

    monkeypatch.setattr(fasttest_runner, "run", _boom)
    client = TestClient(app_module.app, raise_server_exceptions=False)
    with caplog.at_level("ERROR"):
        response = client.post("/fasttest/run", json={})
    assert response.status_code == 500, response.text
    assert response.json()["detail"] == "internal error"
    assert "secret.txt" not in response.text
    assert any(record.exc_info for record in caplog.records)
    # The status endpoint must not replay the raw exception either.
    assert "secret.txt" not in json.dumps(client.get("/fasttest/status").json())


# --- scan-job public payloads: no traceback, no absolute output_dir ----------

def test_public_payload_sanitizes_traceback_and_output_dir(tmp_path):
    payload = sanitize_public({
        "traceback": "Traceback (most recent call last): ...",
        "output_dir": str(tmp_path / "run"),
        "request": {"output_dir": str(tmp_path / "request-run")},
        "rows": [{"traceback": "secret", "output_dir": str(tmp_path / "nested")}],
    })
    assert "traceback" not in json.dumps(payload)
    for value in (payload["output_dir"], payload["request"]["output_dir"], payload["rows"][0]["output_dir"]):
        assert not Path(value).is_absolute(), value


def _failing_fast_service(monkeypatch, tmp_path):
    class _Personal:
        available_models = {"test_model": ("1h",)}

        def shutdown(self, wait=False):
            return None

    service = FastSignalFinderService(project_root=tmp_path, personal_service=_Personal())

    def _boom(request):
        raise RuntimeError(f"boom at {tmp_path}/secret.txt")

    monkeypatch.setattr(service, "scan", _boom)
    return service


def test_failed_fast_scan_job_json_has_no_traceback_or_absolute_path(monkeypatch, tmp_path):
    import signalo.strategies.fast_signal_finder.api as fast_api

    service = _failing_fast_service(monkeypatch, tmp_path)
    monkeypatch.setattr(fast_api, "service", service)
    try:
        job = service.start_scan(FastScanRequest(model="test_model", output_dir=str(tmp_path / "run")))
        service._futures[job.job_id].result(timeout=30)
        payload = job.public()
        assert "traceback" not in json.dumps(payload)
        assert str(tmp_path) not in json.dumps(payload)
        assert "traceback" not in asdict(job)
        assert not Path(asdict(job)["request"]["output_dir"]).is_absolute()
        assert job.__dict__.get("_traceback")

        response = TestClient(fast_api.app).get(f"/scans/{job.job_id}")
        assert response.status_code == 200, response.text
        body = json.dumps(response.json())
        assert "traceback" not in body
        assert str(tmp_path) not in body
    finally:
        service.shutdown(wait=True)


def test_failed_personal_scan_job_json_has_no_traceback_or_absolute_path(monkeypatch, tmp_path):
    import signalo.strategies.personal_full_run.api as personal_api
    import signalo.strategies.personal_full_run.core as personal_core

    service = PersonalFullRunService(project_root=tmp_path)
    model = next(iter(service.available_models))

    def _boom(*args, **kwargs):
        raise RuntimeError(f"boom at {tmp_path}/secret.txt")

    monkeypatch.setattr(personal_core._legacy, "run_one", _boom)
    monkeypatch.setattr(personal_api, "service", service)
    try:
        record = service.start_scan(ScanRequest(
            model=model, symbols=["BTCUSDT"], timeframes=["1h"], limit=1,
            output_dir=str(tmp_path / "run"),
        ))
        service._futures[record.job_id].result(timeout=60)
        payload = record.public()
        assert "traceback" not in json.dumps(payload)
        assert str(tmp_path) not in json.dumps(payload)
        assert "traceback" not in asdict(record)
        assert not Path(asdict(record)["request"]["output_dir"]).is_absolute()
        assert record.__dict__.get("_traceback")

        response = TestClient(personal_api.app).get(f"/scans/{record.job_id}")
        assert response.status_code == 200, response.text
        body = json.dumps(response.json())
        assert "traceback" not in body
        assert str(tmp_path) not in body
    finally:
        service.shutdown(wait=True)


def test_find_signal_error_is_generic(monkeypatch, tmp_path):
    import signalo.strategies.personal_full_run.api as personal_api

    service = PersonalFullRunService(project_root=tmp_path)
    model = next(iter(service.available_models))

    def _boom(**kwargs):
        raise RuntimeError(f"boom at {tmp_path}/secret.txt")

    monkeypatch.setattr(service, "find_signal", _boom)
    monkeypatch.setattr(personal_api, "service", service)
    response = TestClient(personal_api.app, raise_server_exceptions=False).post(
        "/signals/find", json={"model": model, "symbol": "BTCUSDT", "timeframe": "1h"})
    assert response.status_code == 502, response.text
    assert "secret.txt" not in response.text
    assert str(tmp_path) not in response.text


# --- combined analyze validates market input before writing finance files ---

def test_combined_invalid_candles_rejected_before_finance(monkeypatch, tmp_path):
    calls = []
    finance_file = tmp_path / "combined_report.json"
    finance_file.write_text("pre-existing")

    def fake_finance(data):
        calls.append(data)
        finance_file.write_text("overwritten")
        return {"financial_management": {}, "run_id": "fin-1"}

    monkeypatch.setattr(combined_module, "analyze_finances", fake_finance)
    monkeypatch.setattr(combined_module, "run_analysis", lambda *a, **k: {"ok": True})
    client = TestClient(combined_module.app, raise_server_exceptions=False)

    response = client.post("/combined/analyze", json={"candles": 10})
    assert response.status_code == 422, response.text
    assert calls == []
    assert finance_file.read_text() == "pre-existing"

    # Direct endpoint call bypasses pydantic's HTTP-layer bounds; the handler
    # itself must still reject before touching finance.
    request = combined_module.CombinedInput.model_construct(candles=10)
    with pytest.raises(HTTPException) as raised:
        combined_module.analyze(request)
    assert raised.value.status_code == 422
    assert calls == []
    assert finance_file.read_text() == "pre-existing"


def test_combined_market_failure_is_sanitized(monkeypatch, tmp_path):
    monkeypatch.setattr(
        combined_module, "analyze_finances",
        lambda data: {"financial_management": {}, "run_id": "fin-1"},
    )

    def _boom(*args, **kwargs):
        raise ValueError(f"At least 80 candles required in {tmp_path}/secret.csv")

    monkeypatch.setattr(combined_module, "run_analysis", _boom)
    client = TestClient(combined_module.app, raise_server_exceptions=False)
    response = client.post("/combined/analyze", json={"candles": 100})
    assert response.status_code == 422, response.text
    assert "secret.csv" not in response.text
    assert str(tmp_path) not in response.text


# --- startup must fail loudly when a router cannot be imported --------------

def test_broken_router_import_fails_startup(monkeypatch):
    monkeypatch.setitem(sys.modules, "signalo.api.fasttest_api", None)
    with pytest.raises(ImportError):
        app_module.create_app()
    monkeypatch.setitem(sys.modules, "signalo.api.fastapi_trading", None)
    with pytest.raises(ImportError):
        app_module.create_app()
