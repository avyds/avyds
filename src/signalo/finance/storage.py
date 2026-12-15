import json
from pathlib import Path
def save_json(data,path): Path(path).parent.mkdir(parents=True,exist_ok=True); Path(path).write_text(json.dumps(data,ensure_ascii=False,indent=2,default=str),encoding="utf-8"); return str(path)
