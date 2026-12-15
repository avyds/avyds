from __future__ import annotations
import json
from pathlib import Path
from signalo.core.data_pipeline import unique_path


def build_summary(result):
    risk=result.get("risk",{}); accepted=result.get("accepted_models",[]); rejected=result.get("rejected_models",[]); lev=result.get("leverage_analysis",{})
    lines=["MARKET FORECAST SUMMARY","="*70,f"Run ID: {result.get('run_id','unknown')}",f"Market: {result.get('market')} | Symbol: {result.get('symbol')} | Timeframe: {result.get('timeframe')}",f"Data source: {result.get('data_source','unknown')} | Candles: {result.get('candles')}",f"Current price: {result.get('current_price')}",f"Target price: {result.get('target_price')}",f"Accepted models in ensemble: {len(accepted)}",f"Rejected models excluded from ensemble: {len(rejected)}",f"Recommendation: {risk.get('operation','stayout').upper()} | Confidence: {risk.get('confidence_pct',0)}% | R:R: {risk.get('risk_reward',0)}",f"Automatic leverage: {lev.get('recommended_leverage',1)}x | Applied: {lev.get('applied_leverage',1)}x | Risk level: {lev.get('risk_level','unknown')}",f"Stop loss: {risk.get('stop_loss')}","Take profits: "+(", ".join(str(x) for x in risk.get("take_profits",[])) or "N/A"),"","MODEL RESULTS","-"*70]
    for name,model in result.get("models",{}).items():
        if "error" in model: lines.append(f"{name}: ERROR - {model['error']}")
        else: lines.append(f"{name}: prediction={model.get('prediction')} | direction_accuracy={model.get('direction_accuracy',0):.2%} | passed={model.get('passed',False)} | included={name in accepted}")
    return "\n".join(lines)+"\n"


def save_summary(result, directory="."):
    d=Path(directory); d.mkdir(parents=True,exist_ok=True); run_id=result.get("run_id","run"); txt=unique_path(d,f"{run_id}_summary", ".txt"); js=unique_path(d,f"{run_id}_summary", ".json")
    txt.write_text(build_summary(result),encoding="utf-8"); js.write_text(json.dumps(result,ensure_ascii=False,indent=2,default=str),encoding="utf-8"); return txt,js
