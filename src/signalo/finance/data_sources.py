from datetime import datetime,timezone
def unknown(name,reason="not_configured"): return {"name":name,"status":"unknown","value":None,"retrieved_at":datetime.now(timezone.utc).isoformat(),"source":reason,"stale":False}
def source_registry(): return [{"name":"TGJU","type":"market_data","reliability_score":.7},{"name":"Navasan","type":"market_data","reliability_score":.6},{"name":"IMF","type":"macro","reliability_score":.9},{"name":"World Bank","type":"macro","reliability_score":.9},{"name":"Reuters/Bloomberg/AP","type":"news","reliability_score":.9}]
