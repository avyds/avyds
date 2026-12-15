import numpy as np

def run_backtest(returns, fee_bps=5, slippage_bps=2, funding_bps=0):
    r=np.asarray(returns,dtype=float); costs=(fee_bps+slippage_bps+funding_bps)/10000; net=r-costs; equity=np.cumprod(1+net); peak=np.maximum.accumulate(equity); dd=equity/peak-1
    wins=net[net>0]; losses=net[net<0]; return {"total_return":float(equity[-1]-1) if len(equity) else 0,"win_rate":float(np.mean(net>0)) if len(net) else 0,"profit_factor":float(wins.sum()/abs(losses.sum())) if len(losses) and losses.sum() else None,"max_drawdown":float(abs(dd.min())) if len(dd) else 0,"expectancy":float(net.mean()) if len(net) else 0,"fees_bps":fee_bps,"slippage_bps":slippage_bps,"funding_bps":funding_bps}
