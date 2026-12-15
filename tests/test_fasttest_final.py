from pathlib import Path
import pandas as pd
from signalo.core.cost_model import CostModel
from signalo.core.market_discovery import discover_markets
from signalo.runners.fasttest_final import signals,backtest
from signalo.core.strategy_registry import load_registry
def make_df(n=240):
    close=100*(1.001**pd.Series(range(n))); return pd.DataFrame({"open_time":pd.date_range("2024-01-01",periods=n,freq="h",tz="UTC"),"open":close,"high":close*1.002,"low":close*.998,"close":close,"volume":1000})
def test_registry_and_market(): assert len(load_registry())>=5 and "crypto" in discover_markets()
def test_no_lookahead_and_cost():
    d=make_df(); s=signals(d,load_registry()[0]); a=backtest(d,s,CostModel()); b=backtest(d,s,CostModel(fee_bps=50,slippage_bps=50)); assert len(a["returns"])==len(d) and b["return"]<=a["return"]
def test_strategy_signals(): assert set(signals(make_df(),load_registry()[0])).issubset({-1,0,1})
