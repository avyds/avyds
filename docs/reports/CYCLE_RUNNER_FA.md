# running cycle always up

این پوشه لایهٔ اجرای دوره‌ای برای strategyهای موجود پروژه است. این بخش عمداً **backend، دیتابیس، Telegram bot و SMS client ندارد**؛ خروجی هر cycle را به‌صورت فایل JSON در `runs/` ذخیره می‌کند تا لایهٔ ارسال یا سرویس آینده بتواند آن را مصرف کند.

## چه چیزهایی از پروژهٔ موجود استفاده می‌شود؟

`cycle_runner.py` مستقیماً فایل زیر را load می‌کند:

```text
personal full run/run.py
```

و از اجزای موجود آن استفاده می‌کند:

- `run_one`
- `TOP_150_USDT`
- `MODEL_TIMEFRAMES`
- `consolidate_symbol_signals`
- تمام fetch، تحلیل، signal detection، TP/SL/ROR و chartهای strategyهای اصلی

هیچ fetch یا تحلیل جدیدی در این پوشه پیاده‌سازی نشده است.

## اجرای یک cycle

از ریشهٔ پروژه اجرا کنید:

```bash
python "running cycle always up/scheduler.py" --once
```

این دستور profileهای فعال را یک‌بار اجرا می‌کند. خروجی در این مسیر قرار می‌گیرد:

```text
running cycle always up/runs/<profile>/<cycle_id>/cycle_result.json
```

در هر cycle برای هر آیتم نیز فایل `result.json` و نمودارهای تولیدشده توسط strategy موجود ذخیره می‌شوند.

## اجرای دائمی

```bash
python "running cycle always up/scheduler.py"
```

پروفایل `full_scalp_scan` هر ۶۰ دقیقه و profile اختصاصی `major_pairs_watchlist` هر ۱۵ دقیقه تنظیم شده است؛ profile دوم در فایل نمونه غیرفعال است.

برای فعال‌کردن watchlist، در `profiles.json` مقدار زیر را تغییر دهید:

```json
"enabled": true
```

## تعریف profile عمومی

```json
{
  "name": "full_scalp_scan",
  "enabled": true,
  "schedule": {"every_minutes": 60},
  "models": ["scalp_vwap_pullback", "scalp_support_resistance_rejection"],
  "timeframes": ["5m", "15m"],
  "universe": {"source": "fixed", "limit": 150},
  "target_signals": 10,
  "analysis_candles": 500,
  "chart_candles": 70
}
```

وقتی `target_signals` برابر ۱۰ باشد، پس از پذیرش ۱۰ signal معتبر cycle متوقف می‌شود. اگر `target_signals` برابر صفر باشد، همهٔ jobهای profile اجرا می‌شوند.

## تعریف job اختصاصی

برای تنظیم جداگانهٔ هر جفت‌ارز، strategy و timeframe از `jobs` استفاده کنید:

```json
{
  "name": "btc_eth_custom",
  "enabled": true,
  "schedule": {"every_minutes": 5},
  "jobs": [
    {"symbol": "BTCUSDT", "model": "scalp_vwap_pullback", "timeframes": ["5m", "15m"]},
    {"symbol": "ETHUSDT", "model": "scalp_breakout_retest", "timeframes": ["5m", "15m"]}
  ],
  "target_signals": 0
}
```

برای هر ارز، منطق چندتایم‌فریمی موجود در `run.py` حفظ می‌شود: در تضاد جهت، تایم‌فریم بزرگ‌تر اولویت دارد و در هم‌جهتی، ROR بزرگ‌تر انتخاب می‌شود.

## اتصال بعدی به Telegram یا SMS

این پوشه فقط payload آماده تولید می‌کند. مقدار `accepted_signals` در `cycle_result.json` شامل `symbol`، `timeframe`، `entry`، `tp`، `sl`، `ror` و مسیر chart است. در مرحلهٔ بعد می‌توان بدون دست‌زدن به fetch و strategyها، یک adapter ارسال را به callback `run_cycle(..., on_signal=...)` متصل کرد.
