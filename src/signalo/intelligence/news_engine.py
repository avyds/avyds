import math
def score_news(items):
    scores=[]
    for x in items or []:
        age=float(x.get("age_minutes",0)); decay=math.exp(-age/360); scores.append(float(x.get("sentiment",0))*float(x.get("relevance",0))*float(x.get("impact",0))*float(x.get("credibility",0))*decay)
    return {"score":sum(scores)/len(scores) if scores else None,"available":bool(scores),"count":len(scores)}
