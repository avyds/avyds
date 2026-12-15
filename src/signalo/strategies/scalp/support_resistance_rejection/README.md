# S/R Rejection

## Definition
Rejection wick at valid level, mean reversion

## Run
```bash
python scalp/support_resistance_rejection/test.py --symbol BTCUSDT --timeframe 5m --analysis-candles 500 --chart-candles 80
```

## Outputs
`results/scalp/support_resistance_rejection/`

## Limitations
OHLCV only. No live orders. No profitability guarantee.
