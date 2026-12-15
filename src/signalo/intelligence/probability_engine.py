import numpy as np
from sklearn.metrics import brier_score_loss, log_loss

def softmax3(scores):
    x=np.asarray(scores,dtype=float); x=x-np.nanmax(x); e=np.exp(x); p=e/e.sum(); return {"long":float(p[0]),"short":float(p[1]),"flat":float(p[2])}

def probabilities_from_predictions(predictions, current):
    vals=np.asarray(predictions,dtype=float); vals=vals[np.isfinite(vals)]
    if not len(vals) or not current: return {"long":1/3,"short":1/3,"flat":1/3}
    z=float(np.median((vals-current)/current)); scale=max(float(np.std(vals/current)), .001); return softmax3([z/scale,-z/scale,-abs(z)/scale])

def calibration_metrics(y_true, p):
    y=np.asarray(y_true); p=np.clip(np.asarray(p),1e-8,1-1e-8); return {"brier":float(brier_score_loss(y,p)),"log_loss":float(log_loss(y,p,labels=[0,1]))}
