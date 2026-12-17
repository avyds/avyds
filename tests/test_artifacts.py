import os
import tempfile

import pytest

from signalo.cli import run_prediction
from signalo.paths import SAMPLE_CRYPTO_CSV

# Whole file runs two full training passes (>80s measured); excluded from the
# default suite via the `slow` marker.
pytestmark = pytest.mark.slow


def test_artifact_naming_unique():
    out = tempfile.mkdtemp(prefix="artifact_test_")
    r1 = run_prediction(raw_csv=str(SAMPLE_CRYPTO_CSV), output_dir=out, candles=300,
                        analysis="technical", method="ml")
    r2 = run_prediction(raw_csv=str(SAMPLE_CRYPTO_CSV), output_dir=out, candles=300,
                        analysis="technical", method="ml")
    assert r1["run_id"] != r2["run_id"]
    assert os.path.exists(r1["summary_txt"]) and os.path.exists(r1["summary_json"])
    assert len([x for x in os.listdir(out) if x.endswith(".csv")]) >= 6
    assert len([x for x in os.listdir(out) if x.endswith(".txt")]) == 2
    assert len([x for x in os.listdir(out) if x.endswith(".json")]) == 2
    print("ARTIFACT_NAMING_OK", len(os.listdir(out)))


if __name__ == "__main__":
    test_artifact_naming_unique()
