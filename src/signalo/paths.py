"""Shared repository path constants (single source of truth for data/config locations)."""
from __future__ import annotations

from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
SRC_DIR = REPO_ROOT / "src"
DATA_DIR = REPO_ROOT / "data"
CONFIG_DIR = REPO_ROOT / "config"
DOCS_DIR = REPO_ROOT / "docs"

SAMPLE_CRYPTO_CSV = DATA_DIR / "samples" / "crypto_data.csv"
LEVERAGE_DATASET_CSV = DATA_DIR / "leverage_dataset.csv"
REGISTRY_JSON = CONFIG_DIR / "strategy_registry.json"
STRATEGY_CATALOG_JSON = CONFIG_DIR / "strategy_catalog.json"
OUTPUTS_DIR = DATA_DIR / "outputs"
