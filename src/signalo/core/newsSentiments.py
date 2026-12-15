"""Asset + cross-market news sentiment with graceful offline fallbacks."""
from __future__ import annotations
import re, xml.etree.ElementTree as ET
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
import numpy as np, pandas as pd, requests

class MarketNewsAnalyzer:
    FEEDS={
      "crypto": {"asset":"https://www.coindesk.com/arc/outboundfeeds/rss/","market":"https://cointelegraph.com/rss"},
      "macro": {"economic":"https://feeds.reuters.com/reuters/businessNews","central_banks":"https://www.federalreserve.gov/feeds/press_all.xml"},
      "geopolitical": {"world":"https://feeds.bbci.co.uk/news/world/rss.xml"},
    }
    POS={"beat","growth","surge","bullish","approval","adoption","strong","rally","inflow","cut","peace","ceasefire","recovery","record"}
    NEG={"fall","drop","crash","bearish","hack","war","attack","sanction","inflation","recession","hawkish","outflow","ban","risk","conflict","default"}
    MAJORS={"BTC":["bitcoin","btc"],"ETH":["ethereum","eth"],"SPX":["s&p","sp500","dow","nasdaq"],"DXY":["dollar","dxy","usd"]}
    def __init__(self, timeout=12): self.timeout=timeout
    def _parse_feed(self,source,url,limit=40):
        try:
            r=requests.get(url,headers={"User-Agent":"Mozilla/5.0"},timeout=self.timeout); r.raise_for_status(); root=ET.fromstring(r.content)
            items=[]
            for item in root.findall('.//item')[:limit]:
                title=(item.findtext('title') or '').strip(); desc=(item.findtext('description') or '').strip(); link=(item.findtext('link') or '').strip(); pub=item.findtext('pubDate') or ''
                items.append({"source":source,"title":re.sub('<[^>]+>',' ',title),"summary":re.sub('<[^>]+>',' ',desc),"url":link,"published":pub})
            return items
        except Exception: return []
    def _score(self,text):
        words=set(re.findall(r"[a-zA-Z][a-zA-Z'-]+",text.lower())); p=len(words & self.POS); n=len(words & self.NEG); return float(np.clip((p-n)/max(3,np.sqrt(len(words)+1)), -1,1))
    def fetch_news(self, asset=None, market="crypto", limit_per_feed=40):
        feeds=dict(self.FEEDS.get(market.lower(),{})); feeds.update(self.FEEDS["macro"]); feeds.update(self.FEEDS["geopolitical"])
        if market.lower()=="crypto": feeds.update(self.FEEDS["crypto"])
        raw=[]
        for source,url in feeds.items(): raw += self._parse_feed(source,url,limit_per_feed)
        asset_terms=[asset.lower(),asset.upper().replace("=X","").replace("USDT","")] if asset else []
        for x in raw:
            text=(x["title"]+' '+x["summary"]).lower(); x["asset_relevance"]=1.0 if any(t and t in text for t in asset_terms) else 0.0; x["sent_score"]=self._score(text); x["scope"]="asset" if x["asset_relevance"] else ("macro" if x["source"] in {"economic","central_banks"} else "geopolitical")
            try: x["published"]=parsedate_to_datetime(x["published"]).astimezone(timezone.utc)
            except Exception: x["published"]=pd.NaT
        return pd.DataFrame(raw).drop_duplicates(subset=["title"]).sort_values("published",ascending=False) if raw else pd.DataFrame(columns=["title","sent_score"])
    def full_analysis(self, asset=None, market="crypto", limit_per_feed=40): return self.fetch_news(asset,market,limit_per_feed)
    def market_mood(self, asset=None, coin=None, market="crypto"):
        asset=asset or coin; df=self.fetch_news(asset,market)
        if df.empty: return {"avg_score":0.0,"asset_score":0.0,"market_score":0.0,"total_news":0,"confidence":0.0,"overall":"neutral"}
        asset_df=df[df.asset_relevance>0]; broad=df[df.asset_relevance==0]
        score=float(df.sent_score.mean()); asset_score=float(asset_df.sent_score.mean()) if not asset_df.empty else score; market_score=float(broad.sent_score.mean()) if not broad.empty else score
        return {"avg_score":round(score,4),"asset_score":round(asset_score,4),"market_score":round(market_score,4),"total_news":int(len(df)),"asset_news":int(len(asset_df)),"confidence":round(min(100,20*np.log1p(len(df))),1),"overall":"bullish" if score>.12 else "bearish" if score<-.12 else "neutral"}
    def score(self,asset=None,market="crypto"): return self.market_mood(asset=asset,market=market)

CryptoNewsAnalyzer=MarketNewsAnalyzer
