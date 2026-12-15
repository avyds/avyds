# Fast Signal Finder

این قابلیت یکی از مدل‌های قابل‌اجرای `personal full run` را انتخاب می‌کند و به‌جای فهرست ثابت ۱۵۰ نمادی، بازار Binance Spot را بر اساس دادهٔ ۲۴ ساعت اخیر رتبه‌بندی می‌کند. اکنون دو حالت `technicalviewsimple_ai` و `technicalviewsimple_no_ai` نیز در کنار مدل‌های قبلی قابل انتخاب‌اند.

## منطق انتخاب نمادها

- دامنهٔ نوسان هر نماد USDT از دادهٔ ۲۴ساعتهٔ Binance با فرمول `(highPrice - lowPrice) / lowPrice × 100` محاسبه و ۱۰ نماد اول نزولی انتخاب می‌شوند.
- فعالیت معاملاتی از `quoteVolume` گرفته می‌شود و ۱۰ نماد اول نزولی انتخاب می‌شوند.
- ترتیب بررسی به‌صورت نوبتی است: رتبهٔ ۱ نوسان، رتبهٔ ۱ حجم، رتبهٔ ۲ نوسان، رتبهٔ ۲ حجم و به همین ترتیب.
- اگر نمادی در هر دو فهرست باشد، فقط در اولین جایگاه ظاهرش بررسی می‌شود؛ جایگاهش در هر دو رتبه‌بندی در خروجی حفظ می‌شود.
- اسکن از اولین ترکیب نماد/تایم‌فریم جلو می‌رود و با یافتن ۳ سیگنال معتبر متوقف می‌شود؛ اگر کمتر از ۳ setup معتبر وجود داشته باشد، کل universe بررسی می‌شود. در مدل‌های معمول، ورود/حد سود/حد ضرر مثبت لازم است. در `alirezastrategy*` قرارداد خود استراتژی متفاوت است: `READY` + `VALIDATED`، سفارش ورود limit و حد ضرر مثبت، setup قابل‌شمارش است؛ این مدل عمداً حد سود را تا زمان fill شدن سفارش تعیین نمی‌کند، پس `tp` خالی و `target_status=DEFERRED_UNTIL_FILL` می‌ماند و حد سودی از بیرون ساخته نمی‌شود.

تایم‌فریم‌ها از `MODEL_TIMEFRAMES` در `personal full run/run.py` خوانده می‌شوند؛ نگاشت دیگری از مدل‌ها کپی نشده است. هر ترکیب با `PersonalFullRunService.find_signal` اجرا می‌شود، بنابراین موتورهای استراتژی و دریافت کندل موجود دوباره استفاده می‌شوند. برای کاهش زمان، تایم‌فریم‌های همان نماد موازی تحلیل می‌شوند (تا ۳ مورد برای Alireza و تا ۲ مورد برای سایر مدل‌ها)، اما نتایج به ترتیب اصلی پردازش می‌شوند و نماد بعدی تا پایان نماد فعلی شروع نمی‌شود. اگر هدف ۳ سیگنال در میانهٔ یک دسته برسد، حداکثر دو تایم‌فریم همان نماد که از قبل در حال اجرا بوده‌اند ممکن است کامل شوند؛ `parallel_timeframe_overhang` این مورد را گزارش می‌کند. هنگام غربالگری چارت ساخته نمی‌شود؛ فقط برای سیگنال پذیرفته‌شده، یک‌بار اجرای تولید چارت انجام می‌شود. `actionability_counts` دلیل پذیرفته/رد شدن خروجی‌ها را جمع می‌کند و `average_attempt_seconds` زمان متوسط تحلیل غربالگری هر نماد/تایم‌فریم را نشان می‌دهد. این ابزار فقط تحلیل می‌کند و سفارش معاملاتی ثبت نمی‌کند.

## اجرای CLI

از ریشهٔ پروژه اجرا کنید:

```bash
python "fast signal finder/run.py" --list-models
python "fast signal finder/run.py" --model technicalview_no_ai
python "fast signal finder/run.py" --model scalp_vwap_pullback --analysis-candles 500 --chart-candles 40
python "fast signal finder/run.py" --model technicalviewsimple_ai
python "fast signal finder/run.py" --model technicalviewsimple_no_ai
```

در ترمینال تعاملی می‌توان برنامه را بدون `--model` اجرا کرد تا فهرست مدل‌ها نمایش داده شود. در اجرای غیرتعاملی باید مدل را صریحاً مشخص کنید. خروجی پیش‌فرض در `fast signal finder/runs/<strategy>_<timestamp>/` ذخیره می‌شود؛ شامل `manifest.json`، `results.json` و `signals.csv` است. نتایج، مسیر چارت سیگنال‌های منتخب، سفارش‌های ورود، قرارداد سیگنال، علت رد/پذیرش و زمان هر اجرا را ثبت می‌کنند. مسیر خروجی را می‌توان با `--output-dir` تعیین کرد.

## اجرای API

از ریشهٔ پروژه:

```bash
uvicorn fast_signal_finder.api:app --host 0.0.0.0 --port 8001
```

یا از لانچر سازگار:

```bash
python "fast signal finder/api.py"
```

- `GET /health`
- `GET /models`
- `POST /scans` (شروع job؛ HTTP 202)
- `GET /scans/{job_id}` (وضعیت job)
- `GET /scans/{job_id}/signals` (سیگنال‌ها و مسیر خروجی)
- `GET /scans/{job_id}/signals/{signal_rank}/chart` (فایل PNG همان سیگنال)
- `DELETE /scans/{job_id}` (فقط اگر job هنوز در صف باشد)

نمونهٔ شروع اسکن:

```bash
curl -X POST http://localhost:8001/scans \
  -H 'Content-Type: application/json' \
  -d '{"model":"scalp_vwap_pullback","analysis_candles":500,"chart_candles":40}'
```

شناسهٔ job را از پاسخ بردارید و تا وضعیت نهایی `COMPLETED` یا `FAILED`، `GET /scans/{job_id}` را فراخوانی کنید. نتایج از `GET /scans/{job_id}/signals` در دسترس‌اند.
هر سیگنال در API شامل `chart_status` و در صورت آماده‌بودن تصویر، `chart_url` است. این URL را می‌توان مستقیم در `src` تگ `<img>` قرار داد؛ endpoint فایل را با `Content-Type: image/png` ارائه می‌کند و فقط PNG معتبر داخل پوشهٔ همان اجرای اسکن را می‌پذیرد.

## نکات

- Binance ticker از endpoint عمومی Spot `api/v3/ticker/24hr` می‌آید؛ فقط نمادهای USDT بررسی می‌شوند.
- درصد نوسان این پیاده‌سازی دامنهٔ high-low است، نه قدر مطلق تغییر قیمت آخرین معامله.
- فقط سه سیگنال کامل شمارش می‌شود؛ نتیجه‌های صرفاً مشاهده‌ای یا خروجی ناقص شمارش نمی‌شوند.
- پیش از ارائهٔ این API در محیط عمومی، احراز هویت، محدودیت نرخ، محدودیت مسیر خروجی و مدیریت پایدار jobها را در لایهٔ deployment اضافه کنید.
