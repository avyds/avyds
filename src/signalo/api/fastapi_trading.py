from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
import pandas as pd
from signalo.intelligence.assistant_service import TradingAssistant

router=APIRouter(prefix="/api/v2/trading",tags=["trading-intelligence"])
class AnalyzeRequest(BaseModel):
    asset:str="BTCUSDT"; timeframe:str="1h"; candles:list[dict]; model_predictions:list[float]=[]; account_equity:float|None=None
@router.post("/analyze")
def analyze(req:AnalyzeRequest):
    try: return TradingAssistant().analyze(pd.DataFrame(req.candles),req.asset,req.timeframe,req.model_predictions,req.account_equity).model_dump()
    except Exception as exc: raise HTTPException(status_code=400,detail="NO_TRADE: "+str(exc))
@router.post("/signal")
def signal(req:AnalyzeRequest): return analyze(req)
@router.get("/health")
def health(): return {"api_status":"ok","model_status":"AVAILABLE","risk_status":"PASS","drift_status":"UNKNOWN"}
@router.get("/explain")
def explain(): return {"message":"Explainability is included in audit.components, decision_reason, warnings, and structure fields."}
