from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field
from signalo.finance.engine import analyze_finances
from signalo.runners.fasttest_final2 import run_analysis

app = FastAPI(title="Combined Finance and Market API", version="1.0")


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


@app.get("/health")
def health():
    return {"status": "ok", "finance_engine": True, "market_engine": True}


@app.post("/combined/analyze")
def analyze(req: CombinedInput):
    d = req.model_dump()
    try:
        f = analyze_finances(d)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    # A finance report whose own validation failed is rejected with 422
    # instead of a 200 with validation.passed=false buried in the body
    # (#20); the market analysis is not run for a rejected finance input.
    # Reports without a validation block (not produced by the real engine)
    # keep the historical pass-through behaviour.
    validation = f.get("validation") if isinstance(f, dict) else None
    if isinstance(validation, dict) and not validation.get("passed", True):
        raise HTTPException(status_code=422, detail={"validation": validation})
    m = run_analysis(
        req.market,
        req.target_asset or req.symbol,
        req.timeframe,
        req.candles,
        ["technical", "candle_pattern", "indicator"],
        output_dir="data/outputs",
    )
    return {
        "financial_management": f["financial_management"],
        "market_analysis": m,
        "run_id": f["run_id"],
    }
