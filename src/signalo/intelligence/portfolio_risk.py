import numpy as np
def portfolio_risk(positions, correlations=None, equity=1.0):
    exposures=np.array([abs(float(x.get("notional",0))) for x in positions],dtype=float)
    corr=np.asarray(correlations if correlations is not None else np.eye(len(exposures)),dtype=float)
    if len(exposures)==0:return {"gross_exposure":0.0,"net_exposure":0.0,"concentration":0.0,"var_proxy":0.0}
    signs=np.array([1 if x.get("side","LONG")=="LONG" else -1 for x in positions])
    net=float(np.sum(exposures*signs)); gross=float(np.sum(exposures)); concentration=float(exposures.max()/gross) if gross else 0
    var=float(np.sqrt(max(0,(exposures@corr@exposures))))/max(equity,1e-12)
    return {"gross_exposure":gross/max(equity,1e-12),"net_exposure":net/max(equity,1e-12),"concentration":concentration,"var_proxy":var}
