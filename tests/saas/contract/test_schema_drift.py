"""Schema/model drift and import-isolation checks for the v1 contracts."""

from __future__ import annotations

import ast
import json
import os
import subprocess
import sys
from pathlib import Path

import pytest

from signalo.saas import contracts

REPO_ROOT = Path(__file__).resolve().parents[3]
CONTRACT_DIR = REPO_ROOT / "contracts" / "v1"
SRC_DIR = REPO_ROOT / "src"

SCHEMA_MODELS = [
    ("forecast-request.schema.json", contracts.ForecastRequest),
    ("job-message.schema.json", contracts.JobMessage),
    ("result-envelope.schema.json", contracts.ResultEnvelope),
    ("forecast-result.schema.json", contracts.ForecastResult),
    ("api-error.schema.json", contracts.ApiError),
    ("dlq-entry.schema.json", contracts.DlqEntry),
]
SCHEMA_IDS = [name for name, _ in SCHEMA_MODELS]


@pytest.mark.parametrize("schema_name,model", SCHEMA_MODELS, ids=SCHEMA_IDS)
def test_top_level_required_and_optional_fields_match_schema(schema_name, model) -> None:
    schema = json.loads((CONTRACT_DIR / schema_name).read_text(encoding="utf-8"))
    schema_properties = set(schema["properties"])
    schema_required = set(schema.get("required", []))
    schema_optional = schema_properties - schema_required

    model_fields = model.model_fields
    model_required = {
        name for name, field in model_fields.items() if field.is_required()
    }
    model_optional = set(model_fields) - model_required

    assert schema_properties == set(model_fields), (
        f"{schema_name}: field name drift; "
        f"schema_only={sorted(schema_properties - set(model_fields))}, "
        f"model_only={sorted(set(model_fields) - schema_properties)}"
    )
    assert schema_required == model_required, (
        f"{schema_name}: required drift; "
        f"schema_only={sorted(schema_required - model_required)}, "
        f"model_only={sorted(model_required - schema_required)}"
    )
    assert schema_optional == model_optional, (
        f"{schema_name}: optional/default drift; "
        f"schema_only={sorted(schema_optional - model_optional)}, "
        f"model_only={sorted(model_optional - schema_optional)}"
    )


@pytest.mark.parametrize("schema_name,model", SCHEMA_MODELS, ids=SCHEMA_IDS)
def test_models_forbid_extra_fields_and_schemas_are_closed(schema_name, model) -> None:
    schema = json.loads((CONTRACT_DIR / schema_name).read_text(encoding="utf-8"))

    assert schema.get("additionalProperties") is False, schema_name
    assert model.model_config.get("extra") == "forbid", schema_name


def test_contract_module_imports_only_stdlib_and_pydantic() -> None:
    source = Path(contracts.__file__).read_text(encoding="utf-8")
    tree = ast.parse(source)

    imported_roots: set[str] = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            imported_roots.update(
                alias.name.split(".", 1)[0] for alias in node.names
            )
        elif isinstance(node, ast.ImportFrom) and node.level == 0 and node.module:
            imported_roots.add(node.module.split(".", 1)[0])

    allowed = {
        "__future__",
        "datetime",
        "enum",
        "json",
        "math",
        "pydantic",
        "typing",
    }
    assert imported_roots <= allowed, (
        f"unexpected imports in contracts.py: {sorted(imported_roots - allowed)}"
    )


def test_importing_contracts_does_not_load_network_or_app_modules() -> None:
    code = "\n".join(
        [
            "import sys",
            "import signalo.saas.contracts",
            "forbidden = {'redis', 'requests', 'streamlit'}",
            "loaded = forbidden & set(sys.modules)",
            "assert not loaded, loaded",
            "for name in ('signalo.app', 'signalo.api', 'signalo.core'):",
            "    assert name not in sys.modules, name",
        ]
    )
    env = os.environ.copy()
    existing = env.get("PYTHONPATH")
    env["PYTHONPATH"] = str(SRC_DIR) + (os.pathsep + existing if existing else "")

    subprocess.run(
        [sys.executable, "-c", code],
        check=True,
        cwd=REPO_ROOT,
        env=env,
        capture_output=True,
        text=True,
    )
