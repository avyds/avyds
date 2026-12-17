"""HTTP-level tests for the four legacy strategy FastAPI apps (issue #72).

tests/test_path_containment.py (#11) already covers the contained-path 422s
and tests/test_legacy_input_bounds.py (#15) the numeric bounds.  This file adds
the missing happy-path 200/202 responses (with tmp_path roots), catalog and
status/chart/error endpoints, and proves client paths reach the services
resolved under OUTPUTS_DIR.
"""
import importlib

import pytest
from fastapi.testclient import TestClient

import signalo.paths as paths_module
from signalo.strategies.fast_signal_finder.core import FastScanJob
from signalo.strategies.personal_full_run.core import JobRecord

PNG = b"\x89PNG\r\n\x1a\n" + b"test-chart"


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


def _api(name):
    return importlib.import_module(f"signalo.strategies.{name}.api")


# --- health / catalog ------------------------------------------------------

@pytest.mark.parametrize("name", [
    "alirezastrategy", "market_predictor", "fast_signal_finder", "personal_full_run",
])
def test_health_endpoint(name):
    response = TestClient(_api(name).app).get("/health")
    assert response.status_code == 200
    assert response.json()["status"] == "ok"


def test_fast_signal_catalog():
    body = TestClient(_api("fast_signal_finder").app).get("/models").json()
    assert body["max_signals"] == 3
    assert body["models"]
    assert all({"name", "timeframes"} <= set(row) for row in body["models"])


def test_personal_full_run_catalog():
    body = TestClient(_api("personal_full_run").app).get("/models").json()
    assert body["universe_size"] > 0
    assert body["models"]


# --- alireza / market predictor happy paths --------------------------------

def test_alireza_analyze_resolves_contained_paths(roots, monkeypatch):
    samples, outputs = roots
    csv = samples / "candles.csv"
    csv.write_text("open_time,open,high,low,close\n", encoding="utf-8")
    api = _api("alirezastrategy")
    captured = {}

    class FakeService:
        def analyze(self, payload):
            captured["payload"] = payload
            return {"ok": True, "symbol": payload.symbol}

    monkeypatch.setattr(api, "_service", FakeService())
    response = TestClient(api.app).post("/strategy/analyze", json={
        "symbol": "BTCUSDT",
        "candle_count": 120,
        "raw_csv": str(csv),
        "output_dir": str(outputs / "run"),
        "chart_path": str(outputs / "run" / "chart.png"),
    })
    assert response.status_code == 200, response.text
    assert response.json()["ok"] is True
    payload = captured["payload"]
    assert payload.raw_csv == str(csv.resolve())
    assert payload.output_dir == str((outputs / "run").resolve())
    assert payload.chart_path == str((outputs / "run" / "chart.png").resolve())
    assert payload.candle_count == 120


def test_market_predictor_predict_resolves_contained_paths(roots, monkeypatch):
    samples, outputs = roots
    csv = samples / "candles.csv"
    csv.write_text("open_time,open,high,low,close\n", encoding="utf-8")
    api = _api("market_predictor")
    captured = {}

    class FakeEngine:
        def predict(self, payload):
            captured["payload"] = payload
            return {"ok": True, "candle_count": payload.candle_count}

    monkeypatch.setattr(api, "_engine", FakeEngine())
    response = TestClient(api.app).post("/predict", json={
        "raw_csv": str(csv),
        "output_dir": str(outputs / "prediction"),
        "candle_count": 200,
    })
    assert response.status_code == 200, response.text
    payload = captured["payload"]
    assert payload.raw_csv == str(csv.resolve())
    assert payload.output_dir == str((outputs / "prediction").resolve())
    assert payload.candle_count == 200


# --- fast signal finder ----------------------------------------------------

def _fast_job(output_root, signals=None):
    job = FastScanJob(job_id="job-1")
    job.output_root = str(output_root) if output_root else None
    job.signals = list(signals or [])
    return job


def test_fast_signal_scan_resolves_output_dir(roots, monkeypatch):
    _, outputs = roots
    api = _api("fast_signal_finder")
    captured = {}

    def fake_start(request):
        captured["request"] = request
        return _fast_job(request.output_dir)

    monkeypatch.setattr(api.service, "start_scan", fake_start)
    response = TestClient(api.app).post("/scans", json={
        "model": "scalp_vwap_pullback",
        "output_dir": str(outputs / "fast"),
    })
    assert response.status_code == 202, response.text
    assert captured["request"].output_dir == str((outputs / "fast").resolve())
    assert response.json()["job"]["job_id"] == "job-1"


def test_fast_signal_status_signals_and_missing_jobs(roots, monkeypatch):
    _, outputs = roots
    api = _api("fast_signal_finder")
    job = _fast_job(outputs)
    monkeypatch.setattr(api.service, "get_job", lambda job_id: job if job_id == "job-1" else None)
    client = TestClient(api.app)

    assert client.get("/scans/job-1").json()["job"]["job_id"] == "job-1"
    signals = client.get("/scans/job-1/signals").json()
    assert signals["job_id"] == "job-1"
    assert signals["signals_found"] == 0
    assert client.get("/scans/missing").status_code == 404
    assert client.get("/scans/missing/signals").status_code == 404
    assert client.get("/scans/missing/signals/1/chart").status_code == 404
    assert client.get("/scans/job-1/signals/1/chart").status_code == 404  # no signals


def test_fast_signal_chart_is_served_only_for_contained_png(roots, monkeypatch):
    _, outputs = roots
    run_dir = outputs / "fast-run"
    run_dir.mkdir()
    png = run_dir / "chart.png"
    png.write_bytes(PNG)
    api = _api("fast_signal_finder")
    job = _fast_job(run_dir, [{"chart_path": "chart.png", "signal_rank": 1}])
    monkeypatch.setattr(api.service, "get_job", lambda job_id: job)
    client = TestClient(api.app)

    response = client.get("/scans/job-1/signals/1/chart")
    assert response.status_code == 200
    assert response.headers["content-type"] == "image/png"
    assert response.content == PNG

    # A chart outside the run root is not served even if the file exists.
    outside = outputs / "outside.png"
    outside.write_bytes(PNG)
    job.signals = [{"chart_path": str(outside), "signal_rank": 1}]
    assert client.get("/scans/job-1/signals/1/chart").status_code == 404


def test_fast_signal_cancel_outcomes(monkeypatch):
    api = _api("fast_signal_finder")
    client = TestClient(api.app)
    monkeypatch.setattr(api.service, "cancel", lambda job_id: False)
    assert client.delete("/scans/job-1").status_code == 409
    monkeypatch.setattr(api.service, "cancel", lambda job_id: True)
    monkeypatch.setattr(api.service, "get_job", lambda job_id: None)
    response = client.delete("/scans/job-1")
    assert response.status_code == 200
    assert response.json()["job"] == {"job_id": "job-1", "status": "CANCELLED"}


# --- personal full run -----------------------------------------------------

def _personal_job(output_root, top_signals=None):
    job = JobRecord(job_id="p-1")
    job.output_root = str(output_root) if output_root else None
    job.top_signals = list(top_signals or [])
    return job


def test_personal_scan_resolves_output_dir_and_serves_status(roots, monkeypatch):
    _, outputs = roots
    api = _api("personal_full_run")
    job = _personal_job(outputs)
    captured = {}

    def fake_start(request):
        captured["request"] = request
        return job

    monkeypatch.setattr(api.service, "start_scan", fake_start)
    monkeypatch.setattr(api.service, "get_job", lambda job_id: job if job_id == "p-1" else None)
    client = TestClient(api.app)

    response = client.post("/scans", json={
        "model": "scalp_vwap_pullback",
        "output_dir": str(outputs / "personal"),
    })
    assert response.status_code == 202, response.text
    assert captured["request"].output_dir == str((outputs / "personal").resolve())
    assert client.get("/scans/p-1").json()["job"]["job_id"] == "p-1"
    assert client.get("/scans/p-1/top-signals").json()["job_id"] == "p-1"
    assert client.get("/scans/missing").status_code == 404
    assert client.get("/scans/missing/top-signals").status_code == 404
    assert client.get("/scans/missing/top-signals/1/chart").status_code == 404
    assert client.get("/scans/p-1/top-signals/1/chart").status_code == 404  # no signals


def test_personal_top_signal_chart_is_served_only_for_contained_png(roots, monkeypatch):
    _, outputs = roots
    run_dir = outputs / "personal-run"
    run_dir.mkdir()
    png = run_dir / "chart.png"
    png.write_bytes(PNG)
    api = _api("personal_full_run")
    job = _personal_job(run_dir, [{"chart_path": "chart.png"}])
    monkeypatch.setattr(api.service, "get_job", lambda job_id: job)
    client = TestClient(api.app)

    response = client.get("/scans/p-1/top-signals/1/chart")
    assert response.status_code == 200
    assert response.headers["content-type"] == "image/png"

    outside = outputs / "outside.png"
    outside.write_bytes(PNG)
    job.top_signals = [{"chart_path": str(outside)}]
    assert client.get("/scans/p-1/top-signals/1/chart").status_code == 404


def test_personal_find_signal_registers_served_chart(roots, monkeypatch):
    _, outputs = roots
    run_dir = outputs / "signal-run"
    run_dir.mkdir()
    png = run_dir / "chart.png"
    png.write_bytes(PNG)
    api = _api("personal_full_run")
    monkeypatch.setattr(api.service, "find_signal", lambda **kwargs: {
        "ok": True, "chart_path": str(png), "output_dir": str(run_dir),
    })
    client = TestClient(api.app)

    response = client.post("/signals/find", json={
        "model": "scalp_vwap_pullback", "symbol": "BTCUSDT", "timeframe": "1h",
    })
    assert response.status_code == 200, response.text
    result = response.json()["result"]
    assert result["chart_status"] == "available"
    assert result["chart_url"].startswith("/charts/")

    chart = client.get(result["chart_url"])
    assert chart.status_code == 200
    assert chart.headers["content-type"] == "image/png"
    assert chart.content == PNG
    assert client.get("/charts/unknown").status_code == 404


def test_personal_find_signal_without_chart_reports_missing(monkeypatch):
    api = _api("personal_full_run")
    monkeypatch.setattr(api.service, "find_signal", lambda **kwargs: {"ok": True, "output_dir": None})
    response = TestClient(api.app).post("/signals/find", json={
        "model": "scalp_vwap_pullback", "symbol": "BTCUSDT", "timeframe": "1h",
    })
    assert response.status_code == 200
    result = response.json()["result"]
    assert result["chart_status"] == "missing"
    assert result["chart_url"] is None


def test_personal_find_signal_error_mapping_is_sanitized(tmp_path, monkeypatch):
    api = _api("personal_full_run")
    client = TestClient(api.app, raise_server_exceptions=False)
    payload = {"model": "scalp_vwap_pullback", "symbol": "BTCUSDT", "timeframe": "1h"}

    def raise_value(**kwargs):
        raise ValueError(f"bad input at {tmp_path}/secret")

    monkeypatch.setattr(api.service, "find_signal", raise_value)
    response = client.post("/signals/find", json=payload)
    assert response.status_code == 422
    assert response.json()["detail"] == "invalid input"
    assert str(tmp_path) not in response.text

    def raise_runtime(**kwargs):
        raise RuntimeError(f"boom at {tmp_path}/secret")

    monkeypatch.setattr(api.service, "find_signal", raise_runtime)
    response = client.post("/signals/find", json=payload)
    assert response.status_code == 502
    assert response.json()["detail"] == "signal analysis failed"
    assert str(tmp_path) not in response.text


def test_personal_cancel_outcomes(monkeypatch):
    api = _api("personal_full_run")
    client = TestClient(api.app)
    monkeypatch.setattr(api.service, "cancel", lambda job_id: False)
    assert client.delete("/scans/p-1").status_code == 409
    monkeypatch.setattr(api.service, "cancel", lambda job_id: True)
    monkeypatch.setattr(api.service, "get_job", lambda job_id: None)
    response = client.delete("/scans/p-1")
    assert response.status_code == 200
    assert response.json()["job"] == {"job_id": "p-1", "status": "CANCELLED"}
