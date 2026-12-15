from __future__ import annotations
import time
from pathlib import Path
import pandas as pd, requests
from signalo.core.data_pipeline import _normalise_ohlcv
from signalo.core.leverage import _features, make_risk_label, FEATURES

KLINE_URL="https://fapi.binance.com/fapi/v1/klines"
FUNDING_URL="https://fapi.binance.com/fapi/v1/fundingRate"

def fetch_klines(symbol="BTCUSDT", interval="4h", total=1500):
    rows=[]; end=None
    while len(rows)<total:
        limit=min(1500,total-len(rows)); p={"symbol":symbol,"interval":interval,"limit":limit}
        if end is not None:p["endTime"]=end
        r=requests.get(KLINE_URL,params=p,timeout=30); r.raise_for_status(); batch=r.json();
        if not batch:break
        rows=batch+rows; end=batch[0][0]-1
        if len(batch)<limit:break
    cols=["open_time","open","high","low","close","volume","close_time","quote_volume","num_trades","taker_buy_base_volume","taker_buy_quote_volume","ignore"]
    return _normalise_ohlcv(pd.DataFrame(rows,columns=cols).drop(columns=["ignore"]))

def build(symbol="BTCUSDT", interval="4h", total=1500, output="leverage_dataset.csv"):
    candles=fetch_klines(symbol,interval,total); x=_features(candles); y=make_risk_label(x); y["funding_rate"]=0.0
    # Preserve only model inputs and the forward-risk label.
    out=y[FEATURES+["target_leverage"]].replace([float("inf"),-float("inf")],0).dropna().reset_index(drop=True)
    Path(output).parent.mkdir(parents=True,exist_ok=True); out.to_csv(output,index=False); return output,len(out)

if __name__=="__main__":
    path,n=build(); print(f"LEVERAGE_DATASET_CREATED path={path} rows={n} source=Binance_USDS_M_Futures_public_API")
