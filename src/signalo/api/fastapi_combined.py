from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field
from signalo.api.auth import install_token_auth
from signalo.api.errors import INVALID_INPUT, sanitized_http_error
from signalo.finance.engine import analyze_finances
from signalo.runners.fasttest_final2 import MIN_ANALYSIS_CANDLES, run_analysis

app = FastAPI(title="Combined Finance and Market API", version="1.0")
install_token_auth(app)


class CombinedInput(BaseModel):
    budget: float = Field(0, ge=0)
    currency: str = "IRR"
    monthly_income: float = Field(0, ge=0)
    monthly_expenses: float = Field(0, ge=0)
    daily_expenses: float = Field(0, ge=0)
    annual_expenses: float = Field(0, ge=0)
    debt: float = Field(0, ge=0)
    monthly_debt_payment: float = Field(0, ge=0)
    emergency_fund: float = Field(0, ge=0)
    risk_tolerance: str = "medium"
    investment_horizon_months: int = Field(36, ge=0, le=1200)
    preferred_market: str = "auto"
    target_asset: str | None = None
    market: str = "crypto"
    symbol: str = "BTCUSDT"
    timeframe: str = "1h"
    candles: int = Field(300, ge=100, le=20000)
    # Finance fields previously dropped at this boundary (#20); invalid
    # values surface as HTTP 422 (pydantic bounds / FinanceInput ValueError).
    debt_interest_rate: float = Field(0, ge=0)
    safety_buffer_pct: float = Field(0.05, ge=0, le=1)
    exchange_rates: dict[str, float] = Field(default_factory=dict)


def _validate_market_request(req: CombinedInput) -> None:
    """Reject market inputs the runner cannot execute before finance writes files (#37).

    Pydantic already bounds ``candles`` to 100..20000 at the HTTP boundary;
    this guard also covers direct calls (and keeps the runner's own >= 80
    minimum in one place) so ``analyze_finances`` is never reached with an
    input the market stage would reject.
    """
    if req.candles < MIN_ANALYSIS_CANDLES:
        raise HTTPException(
            status_code=422,
            detail={"field": "candles", "error": f"candles must be at least {MIN_ANALYSIS_CANDLES}"},
        )
    if not str(req.target_asset or req.symbol).strip():
        raise HTTPException(status_code=422, detail={"field": "symbol", "error": "symbol must not be empty"})
    if not req.timeframe.strip():
        raise HTTPException(status_code=422, detail={"field": "timeframe", "error": "timeframe must not be empty"})
    if not req.market.strip():
        raise HTTPException(status_code=422, detail={"field": "market", "error": "market must not be empty"})


@app.get("/health")
def health():
    return {"status": "ok", "finance_engine": True, "market_engine": True}


@app.post("/combined/analyze")
def analyze(req: CombinedInput):
    # Validate market inputs first: an invalid request must not leave finance
    # artifacts behind (#37).
    _validate_market_request(req)
    d = req.model_dump()
    try:
        f = analyze_finances(d)
    except ValueError as exc:
        raise sanitized_http_error(exc, context="combined finance", status_code=422, detail=INVALID_INPUT) from exc
    except Exception as exc:
        raise sanitized_http_error(exc, context="combined finance", status_code=500) from exc
    # A finance report whose own validation failed is rejected with 422
    # instead of a 200 with validation.passed=false buried in the body
    # (#20); the market analysis is not run for a rejected finance input.
    # Reports without a validation block (not produced by the real engine)
    # keep the historical pass-through behaviour.
    validation = f.get("validation") if isinstance(f, dict) else None
    if isinstance(validation, dict) and not validation.get("passed", True):
        raise HTTPException(status_code=422, detail={"validation": validation})
    try:
        m = run_analysis(
            req.market,
            req.target_asset or req.symbol,
            req.timeframe,
            req.candles,
            ["technical", "candle_pattern", "indicator"],
            output_dir="data/outputs",
        )
    except ValueError as exc:
        raise sanitized_http_error(exc, context="combined market", status_code=422, detail=INVALID_INPUT) from exc
    except Exception as exc:
        raise sanitized_http_error(exc, context="combined market", status_code=500) from exc
    return {
        "financial_management": f["financial_management"],
        "market_analysis": m,
        "run_id": f["run_id"],
    }
