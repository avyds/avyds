import numpy as np
def rolling_metrics(returns, windows=(20,50,100,250)):
    x=np.asarray(returns,dtype=float); return {str(w):{"mean":float(x[-w:].mean()) if len(x) else 0,"count":int(min(w,len(x)))} for w in windows}
