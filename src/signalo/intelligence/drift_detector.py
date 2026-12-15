import numpy as np

def psi(expected, actual, bins=10):
    e=np.asarray(expected,dtype=float); a=np.asarray(actual,dtype=float); edges=np.quantile(e,np.linspace(0,1,bins+1)); edges=np.unique(edges);
    if len(edges)<3: return 0.0
    pe,_=np.histogram(e,edges); pa,_=np.histogram(a,edges); pe=(pe+1)/ (len(e)+len(edges)); pa=(pa+1)/(len(a)+len(edges)); return float(np.sum((pa-pe)*np.log(pa/pe)))

def detect_drift(reference,current,warning=.1,critical=.25):
    value=psi(reference,current); return {"psi":value,"status":"MODEL_DISABLED" if value>=critical else "MODEL_WARNING" if value>=warning else "PASS"}
