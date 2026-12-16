# NewPredictor

Prediction-only layer for the existing market forecasting project. Existing files are not modified.

## Run the terminal test

From the project root:

```bash
python3 -m signalo.strategies.market_predictor.test --raw-csv data/samples/crypto_data.csv --symbol BTCUSDT --timeframe 1h --candle-count 1000
```

The test runs technical, news/fundamental availability, candle-pattern and key-indicator views, trains two candidate regressors for horizons one and two, performs time-ordered validation, and prints a human-readable report.

## Run the API

```bash
uvicorn signalo.strategies.market_predictor.api:app --host 127.0.0.1 --port 8010
```

Endpoints:

- `GET /health`
- `POST /predict`

The API uses a bounded thread pool for CPU-bound prediction work. The existing `CandleCrawler`, `_normalise_ohlcv`, and `MarketNewsAnalyzer` are reused. No database, authentication, order execution, or frontend is included.

## Design notes

- Features are calculated using past rows only; initial incomplete rolling rows are dropped rather than backfilled.
- Candidate models are `HistGradientBoostingRegressor` and `RandomForestRegressor`.
- Model selection uses expanding time-ordered folds, then an 80/20 chronological holdout for reported metrics.
- News is current context only because the existing news source does not provide a verified historical candle-time join. It is never claimed as audited fundamental data.
- Risk combines volatility, ATR, trend stability, news uncertainty, confidence and data quality. It can return `NO TRADE`.
- Leverage is a capped paper-analysis estimate; no order is submitted.
