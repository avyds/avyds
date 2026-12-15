"""Conservative, model-assisted leverage recommendation.

This module recommends exposure; it never opens or manages a position.
The training label is a risk-budget label derived from realized future volatility
and adverse excursion, not a claim of a universally optimal leverage.
"""
from __future__ import annotations
import numpy as np, pandas as pd
from pathlib import Path
from sklearn.ensemble import RandomForestRegressor
from sklearn.metrics import mean_absolute_error, r2_score

FEATURES=["volatility_20","atr_pct","drawdown_50","trend_strength","funding_rate","volume_z","news_score","news_confidence","signal_confidence","risk_reward"]


def _features(df, news_score=0.0, news_confidence=0.0, signal_confidence=50.0, risk_reward=2.0, funding_rate=0.0):
    x=df.copy()
    # pandas concat finalization compares DataFrame.attrs; live crawls carry a
    # non-scalar raw_unfiltered frame there and make the comparison ambiguous.
    x.attrs={}
    close=x.close.astype(float); high=x.high.astype(float); low=x.low.astype(float); ret=close.pct_change().fillna(0)
    x["volatility_20"]=ret.rolling(20).std(); tr=pd.concat([high-low,(high-close.shift()).abs(),(low-close.shift()).abs()],axis=1).max(axis=1); x["atr_pct"]=tr.rolling(14).mean()/(close.abs()+1e-12); x["drawdown_50"]=close/close.rolling(50).max()-1
    ema12=close.ewm(span=12,adjust=False).mean(); ema26=close.ewm(span=26,adjust=False).mean(); x["trend_strength"]=(ema12-ema26)/(close.abs()+1e-12); x["volume_z"]=(x.volume-x.volume.rolling(20).mean())/(x.volume.rolling(20).std()+1e-12)
    x["funding_rate"]=float(funding_rate); x["news_score"]=float(news_score); x["news_confidence"]=float(news_confidence); x["signal_confidence"]=float(signal_confidence); x["risk_reward"]=float(risk_reward)
    return x.replace([np.inf,-np.inf],np.nan).bfill().ffill().fillna(0)


def make_risk_label(df):
    x=df.copy(); close=x.close.astype(float); ret=close.pct_change().fillna(0); vol=ret.rolling(20).std(); future_vol=ret.shift(-1).rolling(6).std().shift(-5); adverse=(close.shift(-1).rolling(6).min().shift(-5)/close-1).abs(); risk_unit=(future_vol*1.5+adverse).clip(lower=0.002)
    x["target_leverage"]=(0.005/risk_unit).clip(1,5); x["target_leverage"]=x["target_leverage"].fillna(1.0); return x

class LeverageModel:
    def __init__(self, dataset_path=None, seed=42): self.dataset_path=dataset_path; self.seed=seed; self.model=None; self.metrics={}
    def fit(self):
        if not self.dataset_path or not Path(self.dataset_path).exists(): return self
        d=pd.read_csv(self.dataset_path); d=d.dropna(subset=FEATURES+["target_leverage"]); split=max(1,int(len(d)*.8)); self.model=RandomForestRegressor(n_estimators=160,max_depth=8,min_samples_leaf=4,random_state=self.seed,n_jobs=-1); self.model.fit(d[FEATURES].iloc[:split],d.target_leverage.iloc[:split]); pred=self.model.predict(d[FEATURES].iloc[split:]); true=d.target_leverage.iloc[split:]; self.metrics={"mae":float(mean_absolute_error(true,pred)),"r2":float(r2_score(true,pred)) if len(true)>1 else 0.0,"train_rows":int(split),"test_rows":int(len(true))}; return self
    def recommend(self, df, news_score=0.0, news_confidence=0.0, signal_confidence=50.0, risk_reward=2.0, funding_rate=0.0, operation="stayout", futures=False):
        x=_features(df,news_score,news_confidence,signal_confidence,risk_reward,funding_rate); latest=x[FEATURES].iloc[[-1]]
        vol=float(latest.volatility_20.iloc[0]); atr=float(latest.atr_pct.iloc[0]); dd=float(latest.drawdown_50.iloc[0]); abs_news=abs(float(news_score)); abs_funding=abs(float(funding_rate));
        rule=float(np.clip(0.005/max(vol*np.sqrt(6)*1.5,atr*1.5,0.002),1,5));
        if self.model is not None: model_value=float(self.model.predict(latest)[0])
        else: model_value=rule
        suggested=float(np.clip(.65*model_value+.35*rule,1,5)); reasons=[]
        if vol>.025 or atr>.04: suggested=min(suggested,2.0); reasons.append("high realized volatility/ATR")
        if abs_news>.35: suggested=min(suggested,2.0); reasons.append("strong news shock")
        if abs_funding>.001: suggested=min(suggested,2.0); reasons.append("elevated funding rate")
        if dd<-.10: suggested=min(suggested,1.5); reasons.append("deep drawdown")
        if operation=="stayout" or signal_confidence<50 or risk_reward<2: suggested=1.0; reasons.append("weak signal or insufficient R:R")
        return {"recommended_leverage":round(float(suggested),2),"applied_leverage":round(float(suggested if futures else 1.0),2),"futures":bool(futures),"risk_level":"high" if suggested<=1.5 else "medium" if suggested<=3 else "low","components":{"model":round(model_value,3),"rule":round(rule,3),"volatility_20":vol,"atr_pct":atr,"drawdown_50":dd,"funding_rate":float(funding_rate),"news_score":float(news_score),"news_confidence":float(news_confidence),"signal_confidence":float(signal_confidence),"risk_reward":float(risk_reward)},"reasons":reasons or ["no elevated risk factor detected"],"training_metrics":self.metrics}
