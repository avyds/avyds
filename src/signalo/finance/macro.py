from .data_sources import unknown
def macro_snapshot(): return {k:unknown(k) for k in ["inflation","interest_rates","gdp","unemployment","money_supply","oil","gold","dollar_index","bond_yields","central_bank_policy","iran_inflation","iran_gdp","iran_liquidity"]}
