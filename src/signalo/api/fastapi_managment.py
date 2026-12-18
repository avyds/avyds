from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field
from signalo.api.auth import install_token_auth
from signalo.api.errors import sanitized_http_error
from signalo.finance.engine import analyze_finances

app = FastAPI(title="Personal Financial Management API", version="1.0")
install_token_auth(app)


class ManagementInput(BaseModel):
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
    preferred_markets: list[str] = Field(default_factory=list, max_length=100)
    excluded_markets: list[str] = Field(default_factory=list, max_length=100)
    # Finance fields previously dropped at this boundary (#20); invalid
    # values surface as HTTP 422 (pydantic bounds / FinanceInput ValueError).
    debt_interest_rate: float = Field(0, ge=0)
    safety_buffer_pct: float = Field(0.05, ge=0, le=1)
    exchange_rates: dict[str, float] = Field(default_factory=dict)


@app.get("/health")
def health():
    return {"status": "ok", "api": True, "knowledge_base": True, "data_sources": "fallback-aware"}


@app.get("/management/sources")
def sources():
    from signalo.finance.data_sources import source_registry

    return {"sources": source_registry()}


@app.get("/management/market-status")
def market_status():
    from signalo.finance.market_data import snapshot

    return snapshot()


@app.post("/management/analyze")
def analyze(req: ManagementInput):
    try:
        report = analyze_finances(req.model_dump())
    except ValueError as exc:
        raise sanitized_http_error(exc, context="management analyze", status_code=422, detail="invalid finance input") from exc
    # A report whose own validation failed is a client-visible rejection,
    # not a 200 with validation.passed=false buried in the body (#20).
    # Reports without a validation block (not produced by the real engine)
    # keep the historical pass-through behaviour.
    validation = report.get("validation") if isinstance(report, dict) else None
    if isinstance(validation, dict) and not validation.get("passed", True):
        raise HTTPException(
            status_code=422, detail={"validation": validation}
        )
    return report
