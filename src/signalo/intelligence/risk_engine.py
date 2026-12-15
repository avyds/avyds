from dataclasses import dataclass

@dataclass
class RiskGuard:
    max_daily_loss: float=.02; max_drawdown: float=.10; max_leverage: float=3; max_position: float=1; max_correlated_exposure: float=.03
    def check(self, daily_loss=0, drawdown=0, leverage=1, position=0, correlated_exposure=0):
        reasons=[]
        for name,val,limit in [("DAILY_LOSS",daily_loss,self.max_daily_loss),("DRAWDOWN",drawdown,self.max_drawdown),("LEVERAGE",leverage,self.max_leverage),("POSITION",position,self.max_position),("CORRELATED_EXPOSURE",correlated_exposure,self.max_correlated_exposure)]:
            if val>limit: reasons.append(name)
        return {"status":"TRADING_LOCKED" if reasons else "PASS","reasons":reasons}
