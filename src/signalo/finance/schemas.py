from dataclasses import dataclass,asdict,field
from typing import Any
@dataclass
class FinanceInput:
 budget:float=0; currency:str="IRR"; monthly_income:float=0; monthly_expenses:float=0; daily_expenses:float=0; annual_expenses:float=0; debt:float=0; monthly_debt_payment:float=0; debt_interest_rate:float=0; emergency_fund:float=0; financial_goal:str=""; short_term_goal:str=""; long_term_goal:str=""; risk_tolerance:str="medium"; investment_horizon_months:int=36; preferred_markets:list=field(default_factory=list); excluded_markets:list=field(default_factory=list); safety_buffer_pct:float=.05; exchange_rates:dict=field(default_factory=dict); market_signal:dict=field(default_factory=dict)
 def to_dict(self): return asdict(self)
