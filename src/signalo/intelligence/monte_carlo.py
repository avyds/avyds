import numpy as np

def simulate_trade_sequence(returns, simulations=1000, seed=42):
    x=np.asarray(returns,dtype=float); rng=np.random.default_rng(seed); paths=rng.choice(x,(simulations,len(x)),replace=True) if len(x) else np.zeros((simulations,1)); eq=np.cumprod(1+paths,axis=1); peaks=np.maximum.accumulate(eq,axis=1); dd=(eq/peaks-1).min(axis=1); final=eq[:,-1]-1; return {"simulations":simulations,"probability_of_ruin":float(np.mean(final<=-.5)),"expected_drawdown":float(abs(dd.mean())),"worst_percentile_drawdown":float(abs(np.quantile(dd,.05))),"return_p05":float(np.quantile(final,.05)),"return_p50":float(np.quantile(final,.5)),"return_p95":float(np.quantile(final,.95))}
