import pandas as pd
import numpy as np

def build_targets(df: pd.DataFrame, horizons=(1,3,6), volatility_window=20, threshold_multiplier=.5):
    out=df.copy(); close=out["close"].astype(float); vol=close.pct_change().rolling(volatility_window).std().fillna(close.pct_change().std()).fillna(0)
    for h in horizons:
        ret=close.shift(-h)/close-1; out[f"future_return_{h}"]=ret; out[f"future_direction_{h}"]=(ret > vol*threshold_multiplier).astype("Int64")
    out["future_max_upside"]=pd.concat([close.shift(-h)/close-1 for h in range(1,max(horizons)+1)],axis=1).max(axis=1)
    out["future_max_drawdown"]=pd.concat([close.shift(-h)/close-1 for h in range(1,max(horizons)+1)],axis=1).min(axis=1)
    out["tp_before_sl"]=pd.NA
    return out
