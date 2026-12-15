def scenarios(financial,alloc):
 a=alloc["amounts"]; total=max(financial["investable_capital"],1); shock=lambda changes: sum(a.get(k,0)*changes.get(k,0) for k in a)/total
 specs={"bear":{"gold":-.15,"usd":-.10,"crypto":-.50,"stocks":-.30,"cash":0},"base":{"gold":.08,"usd":.05,"crypto":.10,"stocks":.10,"cash":0},"bull":{"gold":.15,"usd":.10,"crypto":.35,"stocks":.25,"cash":0},"stress":{"gold":-.15,"usd":.20,"crypto":-.50,"stocks":-.45,"cash":0}}
 return {n:{"portfolio_change":shock(c),"method":"scenario_shocks","factors":c,"confidence":35 if n in {"bear","stress"} else 30} for n,c in specs.items()}
def sensitivity(alloc):
 a=alloc["percentages"]; return {"usd_plus_10":a.get("usd",0)*.10,"gold_plus_15":a.get("gold",0)*.15,"crypto_minus_30":-a.get("crypto",0)*.30,"inflation_plus_10":-(a.get("cash",0)+a.get("usd",0))*.10}
