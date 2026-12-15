from .data_sources import unknown
def snapshot(): return {k:unknown(k) for k in ["usd_irr","gold_iran_18k","gold_global_xauusd","btc","eth","eurusd","inflation","interest_rate","oil","dollar_index"]}
