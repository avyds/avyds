from datetime import datetime,timezone
def convert(amount,source,target,rates=None):
 rates=rates or {}; source=source.upper(); target=target.upper()
 if source==target:return {"amount":float(amount),"currency":target,"status":"known","source":"identity","retrieved_at":datetime.now(timezone.utc).isoformat()}
 key=f"{source}_{target}"; inv=f"{target}_{source}"
 if key in rates: rate=float(rates[key])
 elif inv in rates: rate=1/float(rates[inv])
 else:return {"amount":None,"currency":target,"status":"unknown","source":"not_provided","retrieved_at":datetime.now(timezone.utc).isoformat()}
 return {"amount":float(amount)*rate,"currency":target,"rate":rate,"status":"known","source":"user_or_configured_rate","retrieved_at":datetime.now(timezone.utc).isoformat()}
def rate_records(rates):
 now=datetime.now(timezone.utc).isoformat(); return [{"currency_pair":k,"rate":v,"source":"configured_or_user","market_type":"unspecified","timestamp":now} for k,v in rates.items()]
