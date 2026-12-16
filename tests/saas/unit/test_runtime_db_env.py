"""Issue #21: ensure-runtime-db-env.sh staging-upgrade behaviour.

Simulates the pre-#21 staging infra/.env (owner DATABASE_URL, no
RUNTIME_DB_* / DIRECT_URL keys) and asserts the upgrade:
- appends a generated RUNTIME_DB_PASSWORD,
- rewrites DATABASE_URL to the runtime role and DIRECT_URL to the owner
  using the EXISTING owner password (never rotated),
- preserves every unmanaged line byte-for-byte,
- is idempotent on a second run.

Uses only dummy test secrets in a temp file; never prints values.
"""

import re
import subprocess
from pathlib import Path

import pytest

REPO_ROOT = Path(__file__).resolve().parents[3]
ENSURE_SCRIPT = REPO_ROOT / "scripts" / "ensure-runtime-db-env.sh"

OWNER_PASSWORD = "testonly-owner-password-0123456789abcdef"
JWT_SECRET = "testonly-jwt-secret-0123456789abcdef0123456789"

OLD_ENV = f"""# old staging env (pre-#21)
NODE_ENV=production
POSTGRES_DB=signalo
POSTGRES_TEST_DB=signalo_test
POSTGRES_USER=signalo
POSTGRES_PASSWORD={OWNER_PASSWORD}
REDIS_PASSWORD=testonly-redis-pw
JWT_ACCESS_SECRET={JWT_SECRET}
SMTP_PASSWORD=testonly-smtp-pw
DATABASE_URL=postgresql://signalo:{OWNER_PASSWORD}@postgres:5432/signalo?schema=public
TEST_DATABASE_URL=postgresql://signalo:{OWNER_PASSWORD}@postgres:5432/signalo_test?schema=public
REDIS_URL=redis://:testonly-redis-pw@redis:6379/0
"""


def _run_ensure(env_file: Path) -> subprocess.CompletedProcess:
    return subprocess.run(
        [str(ENSURE_SCRIPT), str(env_file)],
        cwd=REPO_ROOT,
        capture_output=True,
        text=True,
        timeout=60,
        check=False,
    )


def _parse(text: str) -> dict:
    values = {}
    for line in text.splitlines():
        if "=" in line and not line.startswith("#"):
            key, value = line.split("=", 1)
            values[key] = value
    return values


@pytest.fixture()
def old_env_file(tmp_path: Path) -> Path:
    env_file = tmp_path / ".env"
    env_file.write_text(OLD_ENV)
    return env_file


def test_ensure_upgrades_old_env_and_preserves_other_secrets(old_env_file):
    result = _run_ensure(old_env_file)
    assert result.returncode == 0, result.stderr
    # Secret values must never be printed.
    assert OWNER_PASSWORD not in result.stdout + result.stderr
    assert JWT_SECRET not in result.stdout + result.stderr

    upgraded = old_env_file.read_text()
    values = _parse(upgraded)

    # New runtime keys present and well-formed.
    runtime_password = values["RUNTIME_DB_PASSWORD"]
    assert re.fullmatch(r"[0-9a-f]{48}", runtime_password)
    assert values["RUNTIME_DB_USER"] == "signalo_runtime"

    # DATABASE_URL now targets the runtime role with the generated
    # password; DIRECT_URL targets the owner with the UNCHANGED owner
    # password from the old file.
    assert values["DATABASE_URL"] == (
        f"postgresql://signalo_runtime:{runtime_password}"
        "@postgres:5432/signalo?schema=public"
    )
    assert values["DIRECT_URL"] == (
        f"postgresql://signalo:{OWNER_PASSWORD}"
        "@postgres:5432/signalo?schema=public"
    )

    # Owner password line and every unmanaged line survive byte-for-byte:
    # rebuilding the expected file is just the old lines with the old
    # DATABASE_URL line swapped and the appended block at the end.
    old_lines = OLD_ENV.splitlines()
    new_lines = upgraded.splitlines()
    managed = {"DATABASE_URL", "DIRECT_URL", "RUNTIME_DB_USER", "RUNTIME_DB_PASSWORD"}
    old_unmanaged = [l for l in old_lines if l.split("=", 1)[0] not in managed]
    new_unmanaged = [l for l in new_lines if l.split("=", 1)[0] not in managed]
    # The appended header comment is unmanaged but new; it must be the
    # only unmanaged addition, and all original unmanaged lines keep
    # their exact bytes and relative order.
    additions = [l for l in new_unmanaged if l not in old_unmanaged]
    assert additions == [
        "# --- appended by scripts/ensure-runtime-db-env.sh (issue #21 runtime DB role) ---"
    ]
    assert [l for l in new_unmanaged if l in old_unmanaged] == old_unmanaged
    assert f"POSTGRES_PASSWORD={OWNER_PASSWORD}" in new_lines
    assert f"JWT_ACCESS_SECRET={JWT_SECRET}" in new_lines
    assert f"REDIS_URL=redis://:testonly-redis-pw@redis:6379/0" in new_lines


def test_ensure_is_idempotent(old_env_file):
    first = _run_ensure(old_env_file)
    assert first.returncode == 0, first.stderr
    after_first = old_env_file.read_bytes()

    second = _run_ensure(old_env_file)
    assert second.returncode == 0, second.stderr
    assert old_env_file.read_bytes() == after_first
    assert "no changes" in second.stdout


def test_ensure_never_rotates_existing_runtime_password(old_env_file):
    first = _run_ensure(old_env_file)
    assert first.returncode == 0, first.stderr
    password_after_first = _parse(old_env_file.read_text())["RUNTIME_DB_PASSWORD"]

    # Simulate an operator-managed runtime password already present:
    # ensure must keep it (bootstrap rotation is a separate, explicit
    # path via RUNTIME_DB_PASSWORD env + migrate, not this script).
    text = old_env_file.read_text()
    old_env_file.write_text(text.replace(password_after_first, "operator-set-runtime-pw"))
    result = _run_ensure(old_env_file)
    assert result.returncode == 0, result.stderr
    values = _parse(old_env_file.read_text())
    assert values["RUNTIME_DB_PASSWORD"] == "operator-set-runtime-pw"
    assert values["DATABASE_URL"].startswith(
        "postgresql://signalo_runtime:operator-set-runtime-pw@"
    )


def test_ensure_refuses_missing_owner_password(tmp_path: Path):
    env_file = tmp_path / ".env"
    env_file.write_text("POSTGRES_USER=signalo\nDATABASE_URL=postgresql://x@y/db\n")
    result = _run_ensure(env_file)
    assert result.returncode != 0
    assert "POSTGRES_PASSWORD is missing" in result.stderr
