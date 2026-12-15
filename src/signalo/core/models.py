"""Leakage-safe, fast ML/DL-style forecasting components."""
from __future__ import annotations
import numpy as np, pandas as pd
from sklearn.ensemble import HistGradientBoostingRegressor
from sklearn.neural_network import MLPRegressor
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import RobustScaler
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score
from signalo.core.data_pipeline import MarketParser
from signalo.core.indi import indicators


def is_accepted(result):
    """Only explicitly passed models with finite predictions may enter ensemble."""
    try:
        return result.get("passed") is True and np.isfinite(float(result.get("prediction")))
    except (TypeError, ValueError):
        return False


def accepted_predictions(results):
    return {name: result for name, result in results.items() if is_accepted(result)}

class ForecastEngine:
    def __init__(self, raw_csv, technical_csv=None, fundamental_csv=None, candle_csv=None, window=32, seed=42):
        self.raw_csv=raw_csv; self.window=int(window); self.seed=seed; self.raw=pd.read_csv(raw_csv) if isinstance(raw_csv,str) else raw_csv.copy(); self.df=indicators(self.raw)
    def _features(self):
        df=self.df; cols=[c for c in df.columns if c not in {"open_time","close_time","open","high","low","close"} and pd.api.types.is_numeric_dtype(df[c])]; X=[]; y=[]; refs=[]
        for i in range(self.window,len(df)): X.append(df[cols].iloc[i-self.window:i].to_numpy(float).ravel()); y.append(float(df.close.iloc[i])); refs.append(float(df.close.iloc[i-1]))
        return np.asarray(X),np.asarray(y),np.asarray(refs),cols
    def _pattern(self):
        df=self.df; morph=["body_pct","upper_wick","lower_wick","range_pct","close_position","money_flow"]; X=[]; y=[]; refs=[]
        for i in range(self.window,len(df)): X.append(df[morph].iloc[i-self.window:i].to_numpy(float).ravel()); y.append(float(df.close.iloc[i])); refs.append(float(df.close.iloc[i-1]))
        return np.asarray(X),np.asarray(y),np.asarray(refs),morph
    @staticmethod
    def _metrics(true,pred,refs):
        return {"r2":float(r2_score(true,pred)) if len(true)>1 else 0.0,"mae":float(mean_absolute_error(true,pred)),"rmse":float(np.sqrt(mean_squared_error(true,pred))),"direction_accuracy":float(np.mean(np.sign(true-refs)==np.sign(pred-refs)))}
    def _fit(self,X,y,refs,kind,method):
        split=max(1,int(len(X)*.8));
        if method=="ml": model=HistGradientBoostingRegressor(max_iter=220,max_leaf_nodes=31,learning_rate=.04,l2_regularization=.01,random_state=self.seed)
        else: model=make_pipeline(RobustScaler(),MLPRegressor(hidden_layer_sizes=(96,48),activation="relu",early_stopping=True,validation_fraction=.15,n_iter_no_change=18,max_iter=260,batch_size=64,random_state=self.seed))
        model.fit(X[:split],y[:split]); test_pred=model.predict(X[split:]) if split<len(X) else np.array([y[-1]]); true=y[split:] if split<len(X) else y[-1:]; r=refs[split:] if split<len(X) else refs[-1:]; latest=float(model.predict(X[-1:])[0]); out={"method":method,"kind":kind,"prediction":latest,"current":float(self.df.close.iloc[-1]),**self._metrics(true,test_pred,r)}; out["passed"]=bool(out["direction_accuracy"]>=.5 and out["rmse"]/(abs(np.mean(true))+1e-9)<.08); return out
    def technical(self, method):
        X,y,r,_=self._features(); return self._fit(X,y,r,"technical",method)
    def fundamental(self, method):
        df=self.df; cols=[c for c in ["volume","quote_volume","num_trades","taker_buy_base_volume","taker_buy_quote_volume","buy_volume","sell_volume","money_flow","volume_z","volatility","return","close"] if c in df]; X=[]; y=[]; refs=[]
        for i in range(self.window,len(df)): X.append(df[cols].iloc[i-self.window:i].to_numpy(float).ravel()); y.append(float(df.close.iloc[i])); refs.append(float(df.close.iloc[i-1]))
        return self._fit(np.asarray(X),np.asarray(y),np.asarray(refs),"fundamental",method)
    def candle_pattern(self, method):
        X,y,r,morph=self._pattern(); base=self._fit(X,y,r,"candle_pattern",method); seq=self.df[morph].iloc[-self.window:].to_numpy(float); distances=np.linalg.norm((X-seq.ravel()),axis=1); idx=np.argsort(distances)[:min(5,len(distances))]; base["similar_patterns"]=[{"distance":float(distances[i]),"historical_target":float(y[i]),"historical_direction":"up" if y[i]>=r[i] else "down"} for i in idx]; base["pattern_similarity"] = float(1/(1+np.mean(distances[idx]))) if len(idx) else 0.0; return base
    def all(self, methods=("ml","dl"), analyses=("technical","fundamental","candle_pattern")):
        return {f"{m}_{a}":getattr(self,a)(m) for m in methods for a in analyses}

def build_datasets(raw_csv,out_dir=".",window=30): return MarketParser(raw_csv,window).build_all(out_dir)
