from __future__ import annotations
import json, os
from pathlib import Path
import pandas as pd

PATTERN_COLUMNS=["pattern_id","pattern_name","pattern_category","direction","status","start_time","end_time","confirmation_time","start_index","end_index","trigger_price","invalidation_price","confidence_score","key_points","evidence","symbol","timeframe"]

def _atomic_text(path,text):
    path=Path(path); temp=path.with_name(path.name+".tmp"); temp.write_text(text,encoding="utf-8"); os.replace(temp,path)

def save_json(path,obj): _atomic_text(path,json.dumps(obj,ensure_ascii=False,indent=2,default=str,allow_nan=False)+"\n")
def save_patterns_csv(path,patterns,symbol,timeframe):
    rows=[]
    for p in patterns:
        rows.append({**{k:p.get(k) for k in PATTERN_COLUMNS[:13]},"key_points":json.dumps(p.get("key_points",[]),ensure_ascii=False,separators=(",",":")),"evidence":json.dumps(p.get("evidence",{}),ensure_ascii=False,separators=(",",":")),"symbol":symbol,"timeframe":timeframe})
    frame=pd.DataFrame(rows,columns=PATTERN_COLUMNS); temp=Path(path).with_name(Path(path).name+".tmp"); frame.to_csv(temp,index=False); os.replace(temp,path)
