from dataclasses import dataclass
@dataclass(frozen=True)
class CostModel:
    fee_bps:float=5; spread_bps:float=2; slippage_bps:float=3; funding_bps:float=0; borrowing_bps:float=0; market_impact_bps:float=0
    def total_rate(self, multiplier=1.0): return multiplier*(self.fee_bps+self.spread_bps+self.slippage_bps+self.funding_bps+self.borrowing_bps+self.market_impact_bps)/10000
    def scenarios(self): return {k:self.total_rate(v) for k,v in {"0.5x":.5,"1x":1,"1.5x":1.5,"2x":2,"3x":3}.items()}
