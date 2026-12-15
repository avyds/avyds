import os
import tempfile

from fastapi.testclient import TestClient

from signalo.app import app
from signalo.cli import run_prediction
from signalo.paths import SAMPLE_CRYPTO_CSV


def test_smoke_end_to_end():
    out = tempfile.mkdtemp(prefix="smoke_")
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


if __name__ == "__main__":
    test_smoke_end_to_end()
