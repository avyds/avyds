def targets(current_price=None,volatility=None):
 if current_price is None:return {"status":"unknown","method":"no_price_data"}
 v=float(volatility or .10); return {"bear":{"price":current_price*(1-v*2),"confidence":30},"base":{"price":current_price,"confidence":35},"bull":{"price":current_price*(1+v*2),"confidence":30},"method":"scenario_range_not_guaranteed","invalidation":current_price*(1-v*2.5)}
