from .config import TradingConfig

def decide(prob, expected_return, uncertainty, rr, data_quality, regime, agreement, config=None, risk_status="UNKNOWN", system_reliability=1.0):
    # risk_status defaults to UNKNOWN (#17): only an explicit, actually
    # computed "PASS" (e.g. RiskGuard.check in the caller) may open a trade.
    c=config or TradingConfig(); reasons=[]
    if data_quality<c.min_data_quality: reasons.append("LOW_DATA_QUALITY")
    if uncertainty is None or uncertainty>c.max_uncertainty: reasons.append("HIGH_UNCERTAINTY")
    if rr is None or rr<c.min_rr: reasons.append("LOW_RR")
    if agreement<.5: reasons.append("MODEL_DISAGREEMENT")
    if regime=="UNKNOWN": reasons.append("UNKNOWN_REGIME")
    if risk_status!="PASS": reasons.append("RISK_GUARD")
    if system_reliability<c.min_confidence: reasons.append("LOW_SYSTEM_RELIABILITY")
    if expected_return is None or expected_return<=c.min_expected_value: reasons.append("LOW_EXPECTED_VALUE")
    if reasons: return "NO_TRADE", reasons
    return ("LONG" if prob.get("long",0)>max(prob.get("short",0),prob.get("flat",0)) else "SHORT" if prob.get("short",0)>prob.get("flat",0) else "WAIT"), reasons
