def summarize(data=None):
    data=data or {}; fields=["bid_ask_imbalance","spread","depth","taker_buy_sell","open_interest","oi_change","funding_rate","liquidations","long_short_ratio"]; return {k:{"available":k in data and data[k] is not None,"value":data.get(k)} for k in fields}
