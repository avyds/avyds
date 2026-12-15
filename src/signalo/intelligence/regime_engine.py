import numpy as np
import pandas as pd

def detect_regime(df):
    if len(df)<30: return {"regime":"UNKNOWN","confidence":0.0,"features":{}}
    c=df.close.astype(float); ret=c.pct_change(); vol=float(ret.rolling(20).std().iloc[-1] or 0); slope=float(c.pct_change(20).iloc[-1] or 0); atr=float((df.high-df.low).rolling(14).mean().iloc[-1] or 0)/float(c.iloc[-1])
    if vol > max(.03, ret.rolling(100).std().iloc[-1]*2 if len(ret)>100 else .03): regime="HIGH_VOLATILITY"
    elif slope>.03: regime="TRENDING_BULL"
    elif slope<-.03: regime="TRENDING_BEAR"
    else: regime="RANGING"
    return {"regime":regime,"confidence":float(min(1,max(0,abs(slope)*10+vol*5))),"features":{"realized_volatility":vol,"trend_slope":slope,"atr_pct":atr}}
