import uuid
import numpy as np
from .config import TradingConfig
from .data_quality import assess_data_quality
from .probability_engine import probabilities_from_predictions
from .uncertainty_engine import estimate_uncertainty
from .regime_engine import detect_regime
from .structure_engine import analyze_structure
from .signal_engine import decide
from .position_sizing import calculate_position_size
from .schemas import TradingDecision

class TradingAssistant:
    def __init__(self, config=None): self.config=config or TradingConfig()
    def analyze(self, df, asset="UNKNOWN", timeframe="1h", model_predictions=None, account_equity=None):
        try:
            q=assess_data_quality(df); current=float(df.close.iloc[-1]); preds=[float(x) for x in (model_predictions or []) if np.isfinite(x)]
            probs=probabilities_from_predictions(preds,current); u=estimate_uncertainty(preds); reg=detect_regime(df); struct=analyze_structure(df); agreement=(max(probs.values()) if preds else 0.0)
            direction="long" if probs["long"]>=probs["short"] else "short"; move=abs((u["expected_return"] or 0)*current); entry=current; atr=float((df.high-df.low).rolling(14).mean().iloc[-1] or current*.01); sl=current-atr*self.config.atr_multiplier if direction=="long" else current+atr*self.config.atr_multiplier; tp=[current+(move*k/3 if direction=="long" else -move*k/3) for k in (1,2,3)] if move else []; rr=move/abs(entry-sl) if abs(entry-sl)>0 else 0
            # mtf/historical are not computed in this path: None (the confidence
            # engine drops None components and renormalizes) rather than a
            # fabricated 0.5 (#17). No RiskGuard inputs (daily loss, drawdown,
            # correlated exposure, ...) exist here either, so risk_status is
            # honestly UNKNOWN — never a fabricated PASS — until a caller that
            # actually invokes RiskGuard.check supplies the result.
            components={"probability":max(probs.values()),"agreement":agreement,"regime":reg["confidence"],"mtf":None,"data_quality":q.score,"uncertainty":max(0,1-(u["uncertainty"] or 1)/max(self.config.max_uncertainty,1e-9)),"historical":None}; from .confidence_engine import confidence; conf=confidence(components,self.config.confidence_weights); reliability=float(np.mean([q.score,reg["confidence"],1-(u["uncertainty"] or 1)/max(self.config.max_uncertainty,1e-9)]))
            decision,reasons=decide(probs,u["expected_return"],u["uncertainty"],rr,q.score,reg["regime"],agreement,self.config,risk_status="UNKNOWN",system_reliability=reliability)
            size=calculate_position_size(account_equity,entry,sl,self.config.risk_per_trade,self.config.max_position,self.config.max_notional,self.config.max_leverage) if account_equity else None
            return TradingDecision(asset=asset,timeframe=timeframe,decision=decision,confidence=conf,probabilities=probs,expected_return=u["expected_return"],uncertainty=u["uncertainty"],regime=reg["regime"],entry={"min":entry,"max":entry},stop_loss=sl if decision!="NO_TRADE" else None,take_profit=tp if decision!="NO_TRADE" else [],risk_reward=rr,position_size=size,recommended_leverage=min(self.config.max_leverage,1 if decision=="NO_TRADE" else self.config.max_leverage),risk_score=1-reliability,data_quality_score=q.score,model_agreement=agreement,system_reliability=reliability,signal_validity_minutes=self.config.signal_validity_minutes,decision_reason=reasons or ["POLICY_PASSED"],warnings=q.warnings,audit={"signal_id":str(uuid.uuid4()),"raw_rows":len(df),"components":components,"risk_status":"UNKNOWN","structure":struct,"config":self.config.__dict__})
        except Exception as exc:
            return TradingDecision(asset=asset,timeframe=timeframe,decision="NO_TRADE",confidence=0,probabilities={"long":0,"short":0,"flat":1},decision_reason=["EXCEPTION_SAFE_NO_TRADE",str(exc)],warnings=["MODEL_OR_DATA_ERROR"])
