import numpy as np

def analyze_structure(df, lookback=3):
    if len(df)<2*lookback+1: return {"trend":"UNKNOWN","events":[],"support":None,"resistance":None}
    h=df.high.astype(float).to_numpy(); l=df.low.astype(float).to_numpy(); events=[]
    swings_h=[i for i in range(lookback,len(h)-lookback) if h[i]>=max(h[i-lookback:i+lookback+1])]; swings_l=[i for i in range(lookback,len(l)-lookback) if l[i]<=min(l[i-lookback:i+lookback+1])]
    if len(swings_h)>=2: events.append("HH" if h[swings_h[-1]]>h[swings_h[-2]] else "LH")
    if len(swings_l)>=2: events.append("HL" if l[swings_l[-1]]>l[swings_l[-2]] else "LL")
    trend="BULLISH" if any(x in events for x in ("HH","HL")) and not "LL" in events else "BEARISH" if any(x in events for x in ("LH","LL")) else "NEUTRAL"
    return {"trend":trend,"events":events,"support":float(l[swings_l[-1]]) if swings_l else None,"resistance":float(h[swings_h[-1]]) if swings_h else None}
