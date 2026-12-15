import pandas as pd
from signalo.intelligence.assistant_service import TradingAssistant
from signalo.intelligence.data_quality import assess_data_quality
from signalo.intelligence.walk_forward import walk_forward_splits

def run_suite():
    df=pd.DataFrame({"open_time":pd.date_range("2025-01-01",periods=120,freq="h",tz="UTC"),"open":range(100,220),"high":range(101,221),"low":range(99,219),"close":range(100,220),"volume":[1.0]*120})
    q=assess_data_quality(df); d=TradingAssistant().analyze(df,"SYNTH","1h",[219,218,217])
    return {"ENGINE_CORRECTNESS":{"data_quality":q.score>=.9,"walk_forward":bool(walk_forward_splits(120,60,10)),"probability_range":all(0<=x<=1 for x in d.probabilities.model_dump().values()),"exception_safety":d.decision in {"LONG","SHORT","WAIT","NO_TRADE"}},"TRADING_PERFORMANCE":{"decision":d.decision,"system_reliability":d.system_reliability},"deployment_status":"PAPER ONLY"}
if __name__=="__main__":
    import json; print(json.dumps(run_suite(),indent=2))
