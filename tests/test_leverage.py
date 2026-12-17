import tempfile

import pytest

from signalo.cli import run_prediction
from signalo.paths import LEVERAGE_DATASET_CSV, SAMPLE_CRYPTO_CSV

# Whole file trains ML/MLP models (>150s measured); excluded from the default
# suite via the `slow` marker.
pytestmark = pytest.mark.slow


def test_leverage_integration():
    import os

    out = tempfile.mkdtemp(prefix="leverage_")
    r = run_prediction(raw_csv=str(SAMPLE_CRYPTO_CSV), output_dir=out, candles=300,
                       analysis="technical,indicator", method="ml,dl", futures=True)
    assert "leverage_analysis" in r
    assert r["leverage_analysis"]["recommended_leverage"] >= 1
    assert r["risk"]["leverage"] == r["leverage_analysis"]["applied_leverage"]
    assert os.path.exists(str(LEVERAGE_DATASET_CSV))
    print("LEVERAGE_INTEGRATION_OK", r["leverage_analysis"]["recommended_leverage"], r["risk"]["leverage"])


if __name__ == "__main__":
    test_leverage_integration()
