def calculate_position_size(account_equity, entry, stop_loss, risk_per_trade=.005, max_position=1, max_notional=100000, leverage=1):
    distance=abs(float(entry)-float(stop_loss))
    if distance<=0 or account_equity<=0: return 0.0
    raw=account_equity*risk_per_trade/distance; return float(max(0,min(raw,max_position,max_notional/max(float(entry),1e-12),account_equity*leverage/max(float(entry),1e-12))))
