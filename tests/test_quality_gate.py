import tempfile

import pytest

from signalo.cli import run_prediction
from signalo.core.models import accepted_predictions
from signalo.paths import SAMPLE_CRYPTO_CSV


def test_accepted_predictions_filter():
    sample = {"good": {"prediction": 10.0, "passed": True}, "bad": {"prediction": 20.0, "passed": False},
              "missing": {"prediction": 30.0}, "nan": {"prediction": float("nan"), "passed": True}}
    accepted = accepted_predictions(sample)
    assert list(accepted) == ["good"], accepted


@pytest.mark.slow  # full training pass, >150s measured
def test_quality_gate_integration():
    out = tempfile.mkdtemp(prefix="quality_")
    r = run_prediction(raw_csv=str(SAMPLE_CRYPTO_CSV), output_dir=out, candles=300,
                       analysis="technical,indicator", method="ml,dl")
    assert set(r["accepted_models"]).issubset(set(r["models"]))
    assert not any(k in r["accepted_models"] and r["models"][k].get("passed") is not True
                   for k in r["accepted_models"])
    print("QUALITY_GATE_OK", r["quality_gate"], "accepted", r["accepted_models"])


if __name__ == "__main__":
    test_accepted_predictions_filter()
    test_quality_gate_integration()
