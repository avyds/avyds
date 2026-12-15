import json
from pathlib import Path
class ResultStore:
    def __init__(self,path="data/outputs"): self.path=Path(path); self.path.mkdir(parents=True,exist_ok=True)
    def save(self,name,data):
        p=self.path/name; p.write_text(json.dumps(data,indent=2,ensure_ascii=False,default=str),encoding="utf-8"); return str(p)
