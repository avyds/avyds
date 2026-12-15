from pathlib import Path
import pandas as pd
def discover_assets(data_dir=".", manual=None, mode="AUTO", max_assets=5):
    if manual: return list(manual)
    p=Path(data_dir); found=[]
    for f in p.glob("*.csv"):
        if f.name.startswith(("output_","candle_","leverage","report_")): continue
        try:
            d=pd.read_csv(f,nrows=2)
            if {"open","high","low","close"}.issubset(d.columns): found.append(f.stem.upper())
        except Exception: pass
    return found[:max_assets] or ["LOCAL_DATA"]
