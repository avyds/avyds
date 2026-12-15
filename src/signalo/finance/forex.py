from .data_sources import unknown
def forex_snapshot(): return {k:unknown(k) for k in ["eurusd","gbpusd","usdjpy","usdchf","audusd","usdcad"]}
