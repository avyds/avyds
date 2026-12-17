import os

import pytest
from fastapi.testclient import TestClient

import signalo.paths as paths_module
from signalo.app import app
from signalo.cli import run_prediction
from signalo.paths import SAMPLE_CRYPTO_CSV

# Whole file trains ML/MLP models end to end (>100s measured); excluded from the
# default suite via the `slow` marker.
pytestmark = pytest.mark.slow


def test_smoke_end_to_end(tmp_path, monkeypatch):
    # Client output paths must stay under OUTPUTS_DIR; point it at tmp_path.
    monkeypatch.setattr(paths_module, "OUTPUTS_DIR", tmp_path / "outputs")
    out = str(tmp_path / "outputs" / "smoke")
    r = run_prediction(raw_csv=str(SAMPLE_CRYPTO_CSV), output_dir=out, candles=500,
                       analysis="technical,indicator", method="ml", session="tokyo")
    assert len(r["models"]) == 2
    for name in ("technical.csv", "fundamental.csv", "candle_patterns.csv"):
        assert os.path.exists(os.path.join(out, f"{r['run_id']}_{name}")), name
    client = TestClient(app)
    response = client.post("/predict", json={"raw_csv": str(SAMPLE_CRYPTO_CSV), "output_dir": out,
                                             "candles": 500, "analysis": "candle", "method": "dl"})
    assert response.status_code == 200, response.text
    print("SMOKE_OK", len(r["models"]), response.status_code)
