# Timeframe source of truth

The canonical registry in `timeframe_registry.py` follows the Binance Spot
Kline/Candlestick interval enum documented by Binance:

- https://developers.binance.com/en/docs/catalog/core-trading-spot-trading/api/rest-api/market
- https://developers.binance.com/en/docs/binance-spot-api-docs/rest-api/market-data-endpoints

The project uses the Spot REST `/api/v3/klines` path in `data_pipeline.py`.
`1M` is treated as a calendar interval and is not assigned a fake fixed number
of days for ordering. Internal resampling remains an implementation detail and
never changes the canonical Binance interval presented in reports.
