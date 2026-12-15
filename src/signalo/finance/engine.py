from datetime import datetime,timezone
from uuid import uuid4
from .schemas import FinanceInput
from .budget import budget_analysis
from .expenses import expense_analysis
from .risk_profile import risk_analysis
from .emergency_fund import emergency_analysis
from .allocation import allocation
from .market_selector import select_markets
from .scenario_engine import scenarios,sensitivity
from .target_engine import targets
from .scoring import confidence
from .validation import validate
from .currency import convert,rate_records
from .market_data import snapshot
from .gold import gold_snapshot
from .crypto import crypto_snapshot
from .forex import forex_snapshot
from .macro import macro_snapshot
from .news import news_snapshot
from .geopolitical import geopolitical_snapshot
from .storage import save_json
from .config import ENGINE_VERSION,KNOWLEDGE_BASE_VERSION
def analyze_finances(payload,output_dir="data/outputs"):
 i=payload if isinstance(payload,FinanceInput) else FinanceInput(**{k:v for k,v in payload.items() if k in FinanceInput.__dataclass_fields__})
 budget=budget_analysis(i); expenses=expense_analysis(i); risk=risk_analysis(i); emergency=emergency_analysis(i,expenses,risk)
 near=max(0, i.monthly_debt_payment*max(0,12-i.investment_horizon_months)/12 if i.investment_horizon_months<12 else 0); buffer=max(0,i.budget*i.safety_buffer_pct); investable=max(0,i.budget-emergency["gap"]-near-buffer); financial={"budget":budget,"expenses":expenses,"emergency_fund":emergency,"investable_capital":investable,"risk_profile":risk,"currency_conversions":{"to_usd":convert(i.budget,i.currency,"USD",i.exchange_rates),"to_irr":convert(i.budget,i.currency,"IRR",i.exchange_rates)},"financial_profile":i.to_dict(),"money_conservation":{"budget":i.budget,"reserved":emergency["gap"],"buffer":buffer,"investments":investable,"sum":emergency["gap"]+buffer+investable}}
 alloc=allocation(i,investable,risk,i.market_signal); financial["allocation"]=alloc; markets=select_markets(i,risk,alloc); market=snapshot(); market.update({"gold":gold_snapshot(),"crypto":crypto_snapshot(),"forex":forex_snapshot(),"macro":macro_snapshot(),"news":news_snapshot(),"geopolitical":geopolitical_snapshot()}); selected=markets[0]["market"] if markets else "cash"; market_analysis={"selected_market":selected,"market_scores":markets,"status":"rule_based_with_unknown_dynamic_data","data":market,"targets":targets(i.market_signal.get("current_price") if i.market_signal else None,i.market_signal.get("volatility_value") if i.market_signal else None)}
 financial_for_scenarios={"investable_capital":investable}; sc=scenarios(financial_for_scenarios,alloc); conf=confidence(0.85,0.35,0.40,markets[0]["user_fit"]/100 if markets else .5,.50); rec="prioritize emergency reserve and diversified, bounded allocation" if emergency["gap"]>0 else "use strategic allocation with staged entry and monitoring"; report={"recommendation_id":"REC-"+uuid4().hex[:10].upper(),"run_id":"RUN-"+uuid4().hex[:10].upper(),"engine_version":ENGINE_VERSION,"knowledge_base_version":KNOWLEDGE_BASE_VERSION,"retrieved_at":datetime.now(timezone.utc).isoformat(),"financial_management":financial,"market_analysis":market_analysis,"scenarios":sc,"sensitivity":sensitivity(alloc),"confidence":conf,"recommendation":rec,"audit_trail":{"input":i.to_dict(),"data_sources":["configured/user inputs","local knowledge base"],"rules_used":["emergency priority","debt obligations","risk bounds","allocation sums to 100%"],"calculations":{"investable_capital":investable,"money_conservation":financial["money_conservation"]},"final_recommendation":rec},"validation":validate(i,financial,alloc),"warnings":["Unavailable live prices/news/macro are marked UNKNOWN; no data is invented.","This output is not a guarantee or individualized regulated investment advice."]}
 json_path=save_json(report,f"{output_dir}/combined_report.json"); report["json_path"]=json_path; save_json(financial,f"{output_dir}/financial_report.json"); save_json(market_analysis,f"{output_dir}/market_report.json"); save_json(report["audit_trail"],f"{output_dir}/audit_log.json"); return report
