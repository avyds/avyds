# CandlePattern

ماژول مستقل و افزایشی تشخیص الگوهای شمعی و نموداری. در صورت اجرای آن داخل مخزن اصلی، اتصال‌های موجود به `data_pipeline`، رجیستری تایم‌فریم، `alirezastrategy` و `NewPredictor` استفاده می‌شوند. در حالت مستقل، برای بازار کریپتو fallback واقعی Binance فعال است.

## اجرا

```bash
python3 -m unittest discover -s candlepattern/tests -v
python3 candlepattern/test.py --symbol BTCUSDT --timeframe 1d --analysis-candles 500 --chart-candles 120 --market crypto
python3 run_real_market_tests.py
```

حالت مستقل از endpoint عمومی Binance یعنی `https://api.binance.com/api/v3/klines` استفاده می‌کند، یک کندل اضافه می‌گیرد، کندل باز یا هنوز بسته‌نشده را حذف می‌کند و سپس آخرین `count` کندل بسته‌شده را تحلیل می‌کند.

## خروجی

هر اجرا شامل `chart.png`، `patterns.json`، `patterns.csv` و `run_metadata.json` است. زمان دریافت، URL منبع، تعداد داده‌ی دریافتی، پارامترهای تشخیص، هشدارها و وضعیت AI در metadata ثبت می‌شوند. الگوهای منقضی برای شفافیت در JSON/CSV حفظ می‌شوند، اما در نمودار رسم نمی‌شوند.

نمودارهای ساختاری یک ناحیه‌ی پیوسته را در کل بازه‌ی واقعی `start_index` تا `end_index` رسم می‌کنند؛ فضای خالی سمت راست صرفاً فضای پیش‌بینی است و کندل ساختگی محسوب نمی‌شود. فلش AI تنها زمانی رسم می‌شود که `NewPredictor.prediction.candle_1` واقعاً موجود باشد.

## وابستگی‌ها

برای مسیر اصلی پروژه، وابستگی‌های ریشه‌ای اختیاری‌اند و در صورت نصب import می‌شوند. برای اجرای مستقل کریپتو، `pandas`، `numpy`، `matplotlib` و `Pillow` لازم‌اند؛ داده از اینترنت و بدون داده‌ی مصنوعی دریافت می‌شود.

## محدودیت‌ها

این کد یک کاتالوگ heuristic قطعی است و `confidence_score` احتمال سود نیست. بدون برچسب مرجع انسانی، Precision/Recall/F1 و مثبت کاذب/منفی کاذب قابل محاسبه‌ی معتبر نیستند. اگر `NewPredictor` در محیط نصب نباشد، وضعیت آن به‌صورت صریح unavailable/error ثبت می‌شود و قیمت پیش‌بینی‌شده جعل نمی‌شود.
