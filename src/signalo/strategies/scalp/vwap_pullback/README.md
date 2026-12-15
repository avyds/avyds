# VWAP Pullback + Momentum

## Definition
Trend + pullback to session VWAP + momentum

## Run
```bash
python scalp/vwap_pullback/test.py --symbol BTCUSDT --timeframe 5m --analysis-candles 500 --chart-candles 80
```

## Outputs
`results/scalp/vwap_pullback/`

## Limitations
OHLCV only. No live orders. No profitability guarantee.
