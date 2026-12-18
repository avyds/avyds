from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
import pandas as pd
from signalo.api.auth import require_api_token
from signalo.api.errors import sanitized_http_error
from signalo.intelligence.assistant_service import TradingAssistant

# Defence in depth: signalo.app also installs the token middleware, but the
# router keeps its own guard so it stays protected wherever it is mounted (#3).
router=APIRouter(prefix="/api/v2/trading",tags=["trading-intelligence"],dependencies=[Depends(require_api_token)])
class AnalyzeRequest(BaseModel):
    asset:str="BTCUSDT"; timeframe:str="1h"; candles:list[dict]=Field(max_length=20_000); model_predictions:list[float]=Field(default_factory=list,max_length=20_000); account_equity:float|None=Field(default=None,ge=0)
@router.post("/analyze")
def analyze(req:AnalyzeRequest):
    try: return TradingAssistant().analyze(pd.DataFrame(req.candles),req.asset,req.timeframe,req.model_predictions,req.account_equity).model_dump()
    except Exception as exc: raise sanitized_http_error(exc, context="trading analyze", status_code=400, detail="NO_TRADE: analysis failed") from exc
@router.post("/signal")
def signal(req:AnalyzeRequest): return analyze(req)
@router.get("/health")
def health():
    # Honest status (#17): this router loads no persisted model artifact
    # (predictions are supplied per-request to /analyze) and has no
    # portfolio risk inputs, so model/risk cannot be claimed
    # AVAILABLE/PASS. A cheap real check — the assistant must be
    # constructible — distinguishes UNAVAILABLE from UNKNOWN. Same keys
    # as before; only the fabricated values changed.
    try:
        TradingAssistant()
        model_status="UNKNOWN"
    except Exception:
        model_status="UNAVAILABLE"
    return {"api_status":"ok","model_status":model_status,"risk_status":"UNKNOWN","drift_status":"UNKNOWN"}
@router.get("/explain")
def explain(): return {"message":"Explainability is included in audit.components, decision_reason, warnings, and structure fields."}
