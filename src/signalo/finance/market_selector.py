def select_markets(i,risk,allocation,market_data=None):
 preferred=[x.lower() for x in (i.preferred_markets or [])]; excluded={x.lower() for x in (i.excluded_markets or [])}; candidates={"cash":90,"gold":78,"usd":72,"stocks":65,"crypto":35 if risk["label"] in {"low","very_low"} else 60,"forex":30}
 for x in excluded:candidates.pop(x,None)
 rows=[]
 for name,score in candidates.items(): rows.append({"market":name,"score":score,"risk_score":100-score,"user_fit":90 if name in preferred else 65 if not preferred else 40,"trend_score":None,"momentum_score":None,"volatility_score":None,"macro_score":None,"news_score":None,"liquidity_score":80 if name in {"cash","usd","stocks"} else 60,"valuation_score":None,"geopolitical_score":None,"source":"rule_based_without_live_market_claim"})
 return sorted(rows,key=lambda x:x["score"]+x["user_fit"],reverse=True)
