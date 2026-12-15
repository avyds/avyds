# Scalp module

Three independent scalp signal strategies integrated with the host project data stack.

## Strategies
- `breakout_retest` — level breakout + retest confirmation
- `vwap_pullback` — pullback to session VWAP + momentum
- `support_resistance_rejection` — rejection from support/resistance

## Host dependencies (required — no silent fallback)
- `data_pipeline.CandleCrawler`, `_normalise_ohlcv`
- `timeframe_registry.validate_binance_timeframe`
- `alirezastrategy.strategy_rules.closed_candles_only`

Run from the **project root** so these imports resolve.

## CLI
```bash
# from financial_forecast_v2_work/
PYTHONPATH=. python scalp/breakout_retest/test.py \
  --symbol BTCUSDT --timeframe 5m \
  --analysis-candles 300 --chart-candles 80 --mode detect

PYTHONPATH=. python scalp/vwap_pullback/test.py --symbol ETHUSDT --timeframe 15m \
  --analysis-candles 250 --chart-candles 60 --mode detect

PYTHONPATH=. python scalp/support_resistance_rejection/test.py \
  --symbol BTCUSDT --timeframe 1h \
  --analysis-candles 200 --chart-candles 50 --mode detect

# backtest mode
PYTHONPATH=. python scalp/breakout_retest/test.py --symbol BTCUSDT --timeframe 5m \
  --analysis-candles 400 --mode backtest --max-hold-bars 12
```

## Outputs
Under `results/scalp/<strategy>/`:
- `*.json` — signal + meta (source of truth for prices/status)
- `*.csv` — per-candle annotations
- `*.png` — chart drawn only from the same signal object (no invented prices)

## Signal statuses
| Status | Meaning |
|--------|---------|
| VALID | Pattern confirmed; entry finalized if next open available |
| PENDING_ENTRY | Pattern ok; next open not yet in dataset |
| MISSED_ENTRY | Entry bar already passed — not a live entry |
| WAITING | Setup incomplete (e.g. awaiting retest) |
| EXPIRED | Pattern too old vs max_signal_age_bars |
| NO_SIGNAL | No valid setup |

## Chart contract
- Display window = last `chart_candles` only (analysis uses full series).
- Global indices mapped via `offset = len(df) - chart_n`.
- LONG/SHORT arrows, SL/TP, levels, VWAP come exclusively from detector output.


## Live candle handling
- `--mode detect` requests the configured number of fully closed candles plus Binance's currently-forming candle when available. The live row is passed into the detector and is included in CSV/chart outputs; it is visually marked `LIVE / FORMING` and reported in JSON metadata.
- The current candle is provisional: its OHLCV and any signal derived from it may change before the timeframe closes. It is not a confirmed candle.
- `--mode backtest` intentionally uses closed candles only to avoid look-ahead and partial-bar bias.
- The live fetch API is `scalp.common.data_access.fetch_scalp_ohlcv`; `fetch_closed_ohlcv` retains its closed-only behavior for historical use.

## Manual-entry presentation
- Charts draw the snapshot `CURRENT` price as an amber dashed line and a distinct strategy-derived `ENTRY`/`ENTRY REF` as a cyan dashed line, each tagged at the right edge. If there is no relevant setup level, the chart explicitly says entry is unavailable; it never substitutes the current price as an arbitrary entry.
- Entry reference source: breakout/retest uses the modelled next-bar open when known, otherwise its broken/retested level; VWAP pullback uses the modelled next-bar open when known, otherwise session VWAP; support/resistance rejection uses the modelled next-bar open when known, otherwise the matching support/resistance level.
- `ACTIONABLE` is reserved for a fresh signal confirmed on the latest closed bar, with the next-bar entry present, current price within the strategy's own ATR/level tolerance, positive remaining reward/risk above the strategy minimum, and no TP/SL boundary already touched in the live bar. `PREPARATION` is not an entry. `STALE_NOT_ACTIONABLE` and `NO_SETUP` are not entry signals.
- TP/SL projections are drawn only for `ACTIONABLE`. A pending signal with no next bar has a null executable `entry_price`; its structural reference remains separately visible as `ENTRY REF`.
