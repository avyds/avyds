"""Technical indicators, price channels and next-close predictors."""
from __future__ import annotations
import numpy as np, pandas as pd
from sklearn.ensemble import HistGradientBoostingRegressor
from sklearn.neural_network import MLPRegressor
from sklearn.preprocessing import RobustScaler
from sklearn.pipeline import make_pipeline
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score

def indicators(raw):
    df=pd.read_csv(raw) if isinstance(raw,str) else raw.copy()
    # DataFrame.attrs may contain non-scalar objects (e.g. raw_unfiltered).
    # pandas' concat finalizer compares attrs and raises unless they are clear.
    df.attrs={}
    c=df.close.astype(float); h=df.high.astype(float); l=df.low.astype(float); o=df.open.astype(float); v=df.volume.astype(float)
    r=c.pct_change().fillna(0); delta=c.diff(); gain=delta.clip(lower=0).rolling(14).mean(); loss=(-delta.clip(upper=0)).rolling(14).mean(); rs=gain/(loss+1e-12)
    df["ema12"]=c.ewm(span=12,adjust=False).mean(); df["ema26"]=c.ewm(span=26,adjust=False).mean(); df["macd"]=df.ema12-df.ema26; df["macd_signal"]=df.macd.ewm(span=9,adjust=False).mean(); df["rsi14"]=100-(100/(1+rs))
    mid=c.rolling(20).mean(); sd=c.rolling(20).std(); df["bb_mid"]=mid; df["bb_upper"]=mid+2*sd; df["bb_lower"]=mid-2*sd; df["bb_width"]=(4*sd)/(mid.abs()+1e-12)
    tr=pd.concat([h-l,(h-c.shift()).abs(),(l-c.shift()).abs()],axis=1).max(axis=1); df["atr14"]=tr.rolling(14).mean(); df["stoch14"]=100*(c-l.rolling(14).min())/(h.rolling(14).max()-l.rolling(14).min()+1e-12)
    df["body_pct"]=(c-o)/(o.replace(0,np.nan)); df["range_pct"]=(h-l)/(o.replace(0,np.nan)); df["upper_wick"]=(h-np.maximum(o,c))/(o.replace(0,np.nan)); df["lower_wick"]=(np.minimum(o,c)-l)/(o.replace(0,np.nan)); df["close_position"]=(c-l)/(h-l).replace(0,np.nan); df["obv"]=(np.sign(r)*v).cumsum(); df["buy_volume"]=v*(1+(c-o)/(h-l).replace(0,np.nan))/2; df["sell_volume"]=v-df.buy_volume; df["money_flow"]=(df.buy_volume-df.sell_volume)/(v+1e-12)
    df["channel_high"]=h.rolling(20).max(); df["channel_low"]=l.rolling(20).min(); df["channel_pos"]=(c-df.channel_low)/(df.channel_high-df.channel_low+1e-12); df["return"]=r; df["volatility"]=r.rolling(20).std(); df["trend_strength"]=(df.ema12-df.ema26)/(c.abs()+1e-12)
    return df.replace([np.inf,-np.inf],np.nan).bfill().ffill().fillna(0)

class IndicatorPredictor:
    def __init__(self, window=32): self.window=int(window)
    def _data(self, raw):
        df=indicators(raw); cols=[c for c in df.columns if c not in {"open_time","close_time","open","high","low","close"} and pd.api.types.is_numeric_dtype(df[c])]; X=[]; y=[]; ref=[]
        for i in range(self.window,len(df)): X.append(df[cols].iloc[i-self.window:i].to_numpy().ravel()); y.append(float(df.close.iloc[i])); ref.append(float(df.close.iloc[i-1]))
        return df,np.asarray(X,float),np.asarray(y,float),np.asarray(ref,float),float(df.close.iloc[-1]),cols
    def predict(self, raw, method="both"):
        df,X,y,ref,current,cols=self._data(raw); split=max(1,int(len(X)*.8)); results={}
        for name,est in [("ml",HistGradientBoostingRegressor(max_iter=180,max_leaf_nodes=31,learning_rate=.05,l2_regularization=1e-3,random_state=42)),("dl",make_pipeline(RobustScaler(),MLPRegressor(hidden_layer_sizes=(96,48),early_stopping=True,max_iter=250,random_state=42,batch_size=64)))]:
            if method not in {"both",name}: continue
            est.fit(X[:split],y[:split]); yp=est.predict(X[split:]) if split<len(X) else np.array([y[-1]]); pred=float(est.predict(X[-1:])[0]); true=y[split:] if split<len(X) else y[-1:]; refs=ref[split:] if split<len(X) else ref[-1:]
            da=float(np.mean(np.sign(true-refs)==np.sign(yp-refs))); results[name]={"prediction":pred,"current":current,"r2":float(r2_score(true,yp)) if len(true)>1 else 0.0,"mae":float(mean_absolute_error(true,yp)),"rmse":float(np.sqrt(mean_squared_error(true,yp))),"direction_accuracy":da,"passed":bool(da>=.5 and float(np.sqrt(mean_squared_error(true,yp)))/(abs(float(np.mean(true)))+1e-9)<.08),"features":cols,"channel":{"high":float(df.channel_high.iloc[-1]),"low":float(df.channel_low.iloc[-1]),"position":float(df.channel_pos.iloc[-1])}}
        return results
