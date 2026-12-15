from pathlib import Path
from signalo.finance.engine import analyze_finances
def test_financial_pipeline():
 r=analyze_finances({"budget":500000000,"currency":"IRR","monthly_income":60000000,"monthly_expenses":30000000,"emergency_fund":0,"risk_tolerance":"medium","investment_horizon_months":36},"/tmp/management_test")
 assert r["validation"]["passed"] and abs(r["financial_management"]["allocation"]["sum"]-1)<1e-9
 assert r["financial_management"]["investable_capital"]<500000000
def test_currency_unknown_is_explicit():
 r=analyze_finances({"budget":1000,"currency":"USD","exchange_rates":{}},"/tmp/management_test")
 assert r["financial_management"]["currency_conversions"]["to_irr"]["status"]=="unknown"
