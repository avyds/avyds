import numpy as np
def classify_metrics(metrics):
    if metrics.get("trades",0)<5:return "INSUFFICIENT_DATA"
    if metrics.get("oos_return",0)<0 and metrics.get("return",0)>0:return "OVERFIT"
    if metrics.get("return",0)<=0:return "UNPROFITABLE"
    if metrics.get("robustness_score",0)>=70:return "ROBUST"
    if metrics.get("robustness_score",0)>=50:return "PROMISING"
    return "FRAGILE"
def robustness_score(metrics):
    vals=[max(0,min(1,(metrics.get("return",0)+.2)/.4)),max(0,min(1,(metrics.get("sharpe",0)+1)/3)),max(0,min(1,1-metrics.get("max_drawdown",1))),max(0,min(1,metrics.get("oos_return",0)+.5)),max(0,min(1,metrics.get("cost_survival",0))),max(0,min(1,metrics.get("parameter_stability",0)))]
    return round(100*float(np.mean(vals)),2)
