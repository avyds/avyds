import numpy as np

def estimate_uncertainty(predictions, bootstrap=500, seed=42):
    x=np.asarray(predictions,dtype=float); x=x[np.isfinite(x)]
    if not len(x): return {"expected_return":None,"uncertainty":None,"interval":None}
    rng=np.random.default_rng(seed); samples=rng.choice(x,(bootstrap,len(x)),replace=True).mean(axis=1); q=np.quantile(samples,[.05,.95]); return {"expected_return":float(np.median(x)),"uncertainty":float(np.std(samples)),"interval":[float(q[0]),float(q[1])]}
