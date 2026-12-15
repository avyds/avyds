import json
from pathlib import Path

class ModelRegistry:
    def __init__(self,path="model_registry.json"): self.path=Path(path)
    def register(self,record):
        data=self.list(); data.append(dict(record)); self.path.write_text(json.dumps(data,indent=2,default=str),encoding="utf-8"); return record
    def list(self):
        if not self.path.exists(): return []
        return json.loads(self.path.read_text(encoding="utf-8"))
