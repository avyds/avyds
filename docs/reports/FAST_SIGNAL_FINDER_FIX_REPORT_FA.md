# گزارش اصلاح نهایی Fast Signal Finder

## مبنای بررسی

این نسخه بر اساس آخرین ZIP کامل task مرجع (`financial_forecast_v2_work_productive_api_fast_signal_finder_performance_fix.zip`) بررسی شد. در replay همان task، مشکل اصلی قبلی این بود که بعضی مدل‌ها با وجود اجرای موفق، در خروجی Fast Signal Finder صفر signal نشان می‌دادند؛ همچنین اجرای واقعی نشان داده بود که خطاهای dependency و provider باید به‌صورت خطای واقعی ثبت شوند، نه «بدون signal».

## مشکل پیدا‌شده

در adapter فایل `personal full run/run.py`، بعضی strategyها مخصوصاً خانوادهٔ Scalp، طرح معاملهٔ native خود را داخل `manual_signal` یا payload تو‌در‌تو برمی‌گردانند. ranker فقط statusهای سطح بالا را بررسی می‌کرد و در نتیجه یک signal دارای جهت و Entry/TP/SL/ROR به‌صورت `OBSERVATION` ثبت می‌شد و Fast Signal Finder آن را رد می‌کرد.

## اصلاحات

- `signal_fields` اکنون `manual_signal` را نیز به‌عنوان منبع معتبر Entry/TP/SL/ROR می‌خواند.
- `score_result` در صورت وجود flag صریح `is_actionable=True`، جهت `LONG/SHORT` و هر چهار مقدار مثبت Entry، TP، SL و ROR، برچسب `ACTIONABLE` می‌دهد؛ هیچ سطحی از قیمت فعلی یا درصد حدس زده نمی‌شود.
- وضعیت‌های ناقص، بدون جهت، بدون TP/SL/ROR یا statusهای مسدود همچنان signal محسوب نمی‌شوند.
- منطق Alireza بدون تغییر باقی مانده است: limit-entry معتبر بدون TP ساختگی، با وضعیت `DEFERRED_UNTIL_FILL` پذیرفته می‌شود.

## اعتبارسنجی

- تست‌های `fast_signal_finder/tests`: **9 passed**.
- تست API: `/health` و `/models` موفق؛ ۱۵ مدل و سقف ۳ signal گزارش شد.
- CLI فهرست مدل‌ها: ۱۵ مدل با timeframeهای متناظر چاپ شد.
- `py_compile` برای runner، core و API موفق.
- ZIP نهایی با `unzip -t` بررسی می‌شود.

## محدودیت اجرای واقعی

- دسترسی این sandbox به Binance ممکن است با HTTP 451 یا خطای TLS مواجه شود؛ کد fallbackهای پروژه را حفظ می‌کند و خطا را در attempt ثبت می‌کند.
- مدل‌های AI به `scikit-learn` نیاز دارند؛ این dependency در `requirements.txt` اعلام شده است و باید هنگام نصب production اجرا شود.
- هیچ کدی سفارش معامله ارسال نمی‌کند؛ این Core فقط market data را تحلیل و signal/chart/report تولید می‌کند.
