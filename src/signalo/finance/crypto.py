from .data_sources import unknown
def crypto_snapshot(): return {k:unknown(k) for k in ["btc","eth","sol","bnb","xrp"]}
