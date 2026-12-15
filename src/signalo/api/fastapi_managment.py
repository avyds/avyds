from fastapi import FastAPI
from pydantic import BaseModel,Field
from signalo.finance.engine import analyze_finances
app=FastAPI(title="Personal Financial Management API",version="1.0")
class ManagementInput(BaseModel):
 budget:float=Field(0,ge=0); currency:str="IRR"; monthly_income:float=Field(0,ge=0); monthly_expenses:float=Field(0,ge=0); daily_expenses:float=Field(0,ge=0); annual_expenses:float=Field(0,ge=0); debt:float=Field(0,ge=0); monthly_debt_payment:float=Field(0,ge=0); emergency_fund:float=Field(0,ge=0); risk_tolerance:str="medium"; investment_horizon_months:int=Field(36,ge=0,le=1200); preferred_markets:list[str]=Field(default_factory=list,max_length=100); excluded_markets:list[str]=Field(default_factory=list,max_length=100)
@app.get('/health')
def health(): return {"status":"ok","api":True,"knowledge_base":True,"data_sources":"fallback-aware"}
@app.get('/management/sources')
def sources(): from signalo.finance.data_sources import source_registry; return {"sources":source_registry()}
@app.get('/management/market-status')
def market_status(): from signalo.finance.market_data import snapshot; return snapshot()
@app.post('/management/analyze')
def analyze(req:ManagementInput): return analyze_finances(req.model_dump())
