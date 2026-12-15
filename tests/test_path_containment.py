"""Path containment (#11): client-supplied raw_csv/output_dir/chart_path in the
legacy FastAPI apps must resolve (symlinks followed) under data/samples or
OUTPUTS_DIR for reads and under OUTPUTS_DIR for writes, else HTTP 422.
"""
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

import signalo.paths as paths_module
from signalo.app import app as main_app
from signalo.paths import (
    PathContainmentError,
    SAMPLE_CRYPTO_CSV,
    resolve_read_path,
    resolve_under,
    resolve_write_path,
)


@pytest.fixture
def roots(tmp_path, monkeypatch):
    """Point the read/write roots at tmp_path locations."""
    samples = tmp_path / "samples"
    outputs = tmp_path / "outputs"
    samples.mkdir()
    outputs.mkdir()
    monkeypatch.setattr(paths_module, "SAMPLES_DIR", samples)
    monkeypatch.setattr(paths_module, "OUTPUTS_DIR", outputs)
    return samples, outputs


# --- unit tests for resolve_under -------------------------------------------

def test_resolve_under_inside_absolute_and_relative(tmp_path, monkeypatch):
    base = tmp_path / "base"
    base.mkdir()
    inside = base / "sub" / "file.csv"
    assert resolve_under(base, inside) == inside.resolve(strict=False)
    monkeypatch.chdir(tmp_path)
    assert resolve_under(tmp_path, "base/sub/file.csv") == inside.resolve(strict=False)
    # trailing slash is normalized away
    assert resolve_under(base, str(base) + "/") == base.resolve(strict=False)


def test_resolve_under_base_itself_allowed(tmp_path):
    base = tmp_path / "base"
    assert resolve_under(base, base) == base.resolve(strict=False)


def test_resolve_under_rejects_dotdot_and_absolute_outside(tmp_path, monkeypatch):
    base = tmp_path / "base"
    base.mkdir()
    monkeypatch.chdir(tmp_path)
    with pytest.raises(PathContainmentError):
        resolve_under(base, "../outside.csv")
    with pytest.raises(PathContainmentError):
        resolve_under(base, str(tmp_path / "outside.csv"))
    with pytest.raises(PathContainmentError):
        resolve_under(base, base / ".." / "outside.csv")


def test_resolve_under_rejects_symlink_escape(tmp_path):
    base = tmp_path / "base"
    base.mkdir()
    outside = tmp_path / "outside"
    outside.mkdir()
    secret = outside / "secret.csv"
    secret.write_text("secret")
    # symlink to a file outside
    (base / "link.csv").symlink_to(secret)
    with pytest.raises(PathContainmentError):
        resolve_under(base, base / "link.csv")
    # symlink to a directory outside, then a child through it
    (base / "linkdir").symlink_to(outside, target_is_directory=True)
    with pytest.raises(PathContainmentError):
        resolve_under(base, base / "linkdir" / "secret.csv")


def test_resolve_under_empty_and_missing_read(tmp_path):
    with pytest.raises(PathContainmentError):
        resolve_under(tmp_path, "")
    with pytest.raises(PathContainmentError):
        resolve_under(tmp_path, None)
    # non-existent path under an allowed root is fine for writes...
    assert resolve_under(tmp_path, tmp_path / "new" / "dir").is_relative_to(tmp_path)
    # ...but not for reads that require an existing file
    with pytest.raises(PathContainmentError):
        resolve_under(tmp_path, tmp_path / "missing.csv", require_file=True)


def test_read_roots_include_samples_and_outputs(tmp_path, monkeypatch):
    samples = tmp_path / "samples"
    outputs = tmp_path / "outputs"
    samples.mkdir()
    outputs.mkdir()
    monkeypatch.setattr(paths_module, "SAMPLES_DIR", samples)
    monkeypatch.setattr(paths_module, "OUTPUTS_DIR", outputs)
    f = samples / "ok.csv"
    f.write_text("x")
    assert resolve_read_path(f) == f.resolve(strict=False)
    g = outputs / "ok.csv"
    g.write_text("x")
    assert resolve_read_path(g) == g.resolve(strict=False)
    with pytest.raises(PathContainmentError):
        resolve_write_path(samples / "ok.csv")


# --- TestClient tests: every path-bearing legacy endpoint --------------------

def _escape_payloads(tmp_path):
    outside_dir = str(tmp_path / "outside")
    return ["../escape", outside_dir]


def test_main_predict_rejects_escapes(roots, tmp_path):
    samples, outputs = roots
    client = TestClient(main_app)
    for bad in _escape_payloads(tmp_path):
        r = client.post("/predict", json={"raw_csv": bad})
        assert r.status_code == 422, (bad, r.text)
        r = client.post("/predict", json={"output_dir": bad})
        assert r.status_code == 422, (bad, r.text)
    # symlink inside the samples root pointing outside
    secret = tmp_path / "secret.csv"
    secret.write_text("not,csv")
    link = samples / "link.csv"
    link.symlink_to(secret)
    r = client.post("/predict", json={"raw_csv": str(link)})
    assert r.status_code == 422, r.text
    # symlink dir inside outputs pointing outside, used as output_dir
    (outputs / "linkdir").symlink_to(tmp_path, target_is_directory=True)
    r = client.post("/predict", json={"output_dir": str(outputs / "linkdir" / "run")})
    assert r.status_code == 422, r.text


def test_real_sample_csv_is_readable():
    # The shipped sample under data/samples stays inside the read roots
    # (full 200 flow through /predict is covered by test_api_leverage.py).
    assert resolve_read_path(SAMPLE_CRYPTO_CSV) == SAMPLE_CRYPTO_CSV.resolve(strict=False)


def test_fasttest_run_rejects_escapes(roots, tmp_path):
    client = TestClient(main_app)  # fasttest router is mounted on signalo.app
    for bad in _escape_payloads(tmp_path):
        r = client.post("/fasttest/run", json={"output_dir": bad})
        assert r.status_code == 422, (bad, r.text)


def test_alireza_rejects_escapes(roots, tmp_path):
    from signalo.strategies.alirezastrategy.api import app

    client = TestClient(app)
    for bad in _escape_payloads(tmp_path):
        r = client.post("/strategy/analyze", json={"raw_csv": bad})
        assert r.status_code == 422, (bad, r.text)
        r = client.post("/strategy/analyze", json={"output_dir": bad})
        assert r.status_code == 422, (bad, r.text)
        r = client.post("/strategy/analyze", json={"chart_path": bad + "/chart.png"})
        assert r.status_code == 422, (bad, r.text)


def test_market_predictor_rejects_escapes(roots, tmp_path):
    from signalo.strategies.market_predictor.api import app

    client = TestClient(app)
    for bad in _escape_payloads(tmp_path):
        r = client.post("/predict", json={"raw_csv": bad})
        assert r.status_code == 422, (bad, r.text)
        r = client.post("/predict", json={"output_dir": bad})
        assert r.status_code == 422, (bad, r.text)


def test_fast_signal_finder_rejects_escapes(roots, tmp_path):
    from signalo.strategies.fast_signal_finder.api import app

    client = TestClient(app)
    for bad in _escape_payloads(tmp_path):
        r = client.post("/scans", json={"model": "whatever", "output_dir": bad})
        assert r.status_code == 422, (bad, r.text)


def test_personal_full_run_rejects_escapes(roots, tmp_path):
    from signalo.strategies.personal_full_run.api import app

    client = TestClient(app)
    for bad in _escape_payloads(tmp_path):
        r = client.post("/scans", json={"model": "whatever", "output_dir": bad})
        assert r.status_code == 422, (bad, r.text)
        r = client.post("/signals/find", json={"model": "whatever", "symbol": "BTCUSDT",
                                                "timeframe": "1h", "output_dir": bad})
        assert r.status_code == 422, (bad, r.text)
