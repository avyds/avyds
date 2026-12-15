import json
from pathlib import Path
def load_research_sources(path="research_sources.json"):
    p=Path(path)
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else []
def research_report(registry):
    return [{"strategy_id":x["strategy_id"],"why_selected":x["hypothesis"],"source":x.get("source",[]),"implementation":x.get("implementation_status"),"external_evidence_is_not_backtest":True} for x in registry]
