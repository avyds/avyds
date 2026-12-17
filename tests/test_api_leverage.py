import pytest
from fastapi.testclient import TestClient

import signalo.paths as paths_module
from signalo.app import app
from signalo.paths import SAMPLE_CRYPTO_CSV

# Whole file trains models through the FastAPI /predict endpoint (>50s
# measured); excluded from the default suite via the `slow` marker.
pytestmark = pytest.mark.slow


def test_fastapi_auto_leverage(tmp_path, monkeypatch):
    # Client output paths must stay under OUTPUTS_DIR; point it at tmp_path.
    monkeypatch.setattr(paths_module, "OUTPUTS_DIR", tmp_path / "outputs")
    client = TestClient(app)
    r = client.post("/predict", json={"market": "crypto", "symbol": "BTCUSDT", "timeframe": "4h",
                                       "candles": 300, "analysis": "technical,indicator", "method": "ml",
                                       "futures": True, "raw_csv": str(SAMPLE_CRYPTO_CSV),
                                       "output_dir": str(tmp_path / "outputs" / "run")})
    assert r.status_code == 200, r.text
    x = r.json()
    assert "leverage_analysis" in x
    assert x["risk"]["leverage"] == x["leverage_analysis"]["applied_leverage"]
    print("FASTAPI_AUTO_LEVERAGE_OK", x["risk"]["leverage"])
