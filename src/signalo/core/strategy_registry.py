import json
from pathlib import Path
from signalo.paths import REGISTRY_JSON


def load_registry(path=None):
    return json.loads(Path(path or REGISTRY_JSON).read_text(encoding="utf-8"))
