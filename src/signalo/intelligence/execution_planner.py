def plan_order(decision, spread=0.0, slippage=0.0, latency_ms=0):
    if decision.get("decision") not in {"LONG","SHORT"}: return {"action":"NO_TRADE","reason":"NON_ACTIONABLE_DECISION"}
    return {"action":"PAPER_ORDER","side":decision["decision"],"entry":decision.get("entry"),"stop_loss":decision.get("stop_loss"),"take_profit":decision.get("take_profit",[]),"estimated_cost":float(spread)+float(slippage),"latency_ms":int(latency_ms)}
