# Breakout + Retest

## Definition
Break S/R then enter on successful retest

## Run
```bash
python scalp/breakout_retest/test.py --symbol BTCUSDT --timeframe 5m --analysis-candles 500 --chart-candles 80
```

## Outputs
`results/scalp/breakout_retest/`

## Limitations
OHLCV only. No live orders. No profitability guarantee.
