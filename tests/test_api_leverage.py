import tempfile

from fastapi.testclient import TestClient

from signalo.app import app
from signalo.paths import SAMPLE_CRYPTO_CSV


def test_fastapi_auto_leverage():
    client = TestClient(app)
    r = client.post("/predict", json={"market": "crypto", "symbol": "BTCUSDT", "timeframe": "4h",
                                       "candles": 300, "analysis": "technical,indicator", "method": "ml",
                                       "futures": True, "raw_csv": str(SAMPLE_CRYPTO_CSV),
                                       "output_dir": tempfile.mkdtemp(prefix="api_leverage_")})
    assert r.status_code == 200, r.text
    x = r.json()
    assert "leverage_analysis" in x
    assert x["risk"]["leverage"] == x["leverage_analysis"]["applied_leverage"]
    print("FASTAPI_AUTO_LEVERAGE_OK", x["risk"]["leverage"])


if __name__ == "__main__":
    test_fastapi_auto_leverage()
