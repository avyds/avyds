# نسخهٔ Productive و شی‌گرا

نسخهٔ production در پکیج `personal_full_run/` قرار دارد و منطق آن از HTTP مستقل است:

- `personal_full_run/core.py`: سرویس `PersonalFullRunService`، مدل‌های `ScanRequest` و `JobRecord`، مدیریت job و اجرای strategyها
- `personal_full_run/api.py`: لایهٔ FastAPI
- `personal full run/api.py`: لانچر سازگار برای اجرای مستقیم
- `personal full run/run.py`: CLI قبلی؛ برای backward compatibility حفظ شده است

## اجرای API

از ریشهٔ پروژه:

```bash
uvicorn personal_full_run.api:app --host 0.0.0.0 --port 8000
```

یا:

```bash
python "personal full run/api.py"
```

برای محیط production بهتر است اجرای Uvicorn/Gunicorn، reverse proxy، احراز هویت، rate limit و محدودیت مسیر خروجی را در لایهٔ deployment محصول اضافه کنید. این API تحلیل‌گر است و order execution ندارد.

## Endpointها

### سلامت و کاتالوگ

```text
GET /health
GET /models
GET /docs
```

### شروع Full Scan

درخواست `POST /scans` فوراً یک `job_id` برمی‌گرداند و اسکن در worker اجرا می‌شود:

```bash
curl -X POST http://localhost:8000/scans \
  -H 'Content-Type: application/json' \
  -d '{
    "model": "scalp_vwap_pullback",
    "limit": 100,
    "analysis_candles": 500,
    "chart_candles": 40,
    "top": 10
  }'
```

برای اجرای محدود می‌توان `symbols` و `timeframes` را صریح فرستاد:

```json
{
  "model": "technicalview_no_ai",
  "symbols": ["BTCUSDT", "ETHUSDT"],
  "timeframes": ["1h", "4h"],
  "analysis_candles": 500,
  "chart_candles": 40
}
```

### وضعیت job و نتایج

```text
GET /scans/{job_id}
GET /scans/{job_id}/top-signals
GET /scans/{job_id}/top-signals/{rank}/chart
DELETE /scans/{job_id}
```

وضعیت‌ها `QUEUED`، `RUNNING`، `COMPLETED`، `FAILED` و `CANCELLED` هستند. برای هر آیتم فایل‌های chart/CSV/JSON در output directory ذخیره می‌شوند و مسیرهای خروجی در `all_results.csv` و `top_10_signals.csv` ثبت می‌شوند.
هر سیگنال دارای `chart_status` و در صورت موجودبودن PNG، دارای `chart_url` است. مسیر `/top-signals/{rank}/chart` خود تصویر PNG تولیدشده توسط renderer همان استراتژی را با `Content-Type: image/png` برمی‌گرداند؛ برای نمونه در UI می‌توان مقدار URL را مستقیماً به `src` یک `<img>` داد. فایل فقط وقتی ارائه می‌شود که PNG واقعی و درون output directory همان job باشد.

### پیدا کردن یک سیگنال

برای backendهایی که تحلیل فوری یک نماد را لازم دارند:

```bash
curl -X POST http://localhost:8000/signals/find \
  -H 'Content-Type: application/json' \
  -d '{
    "model": "scalp_breakout_retest",
    "symbol": "BTCUSDT",
    "timeframe": "5m",
    "analysis_candles": 300,
    "chart_candles": 40
  }'
```

این endpoint نتیجهٔ یک تحلیل، وضعیت رتبه‌بندی، مسیر chart، CSV و report را برمی‌گرداند. در صورت وجود PNG، `chart_url` نیز برمی‌گردد؛ تصویر از مسیر `GET /charts/{chart_id}` دریافت می‌شود. مقدار `chart_status` برابر `available` یا `missing` است. تصویر همان PNG است که مدل انتخاب‌شده هنگام تحلیل می‌سازد. برای full scan، از job استفاده کنید تا درخواست HTTP طولانی و timeout نشود.

## نمونهٔ استفادهٔ مستقیم در Python

```python
from personal_full_run.core import PersonalFullRunService, ScanRequest

service = PersonalFullRunService(max_workers=1)
try:
    signal = service.find_signal("scalp_vwap_pullback", "BTCUSDT", "5m")
    job = service.start_scan(ScanRequest(model="technicalview_no_ai", limit=3))
    print(signal, job.public())
finally:
    service.shutdown()
```
