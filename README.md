# سیگنالو (Signalo) — موتور یکپارچه پیش‌بینی بازار

پایپ‌لاین یکپارچه تحلیل و پیش‌بینی **کریپتو، فارکس و سهام**: دریافت داده خام، ساخت دیتاست‌های
تکنیکال/فاندامنتال/کندلی، اجرای مدل‌های ML و DL، موتور مالی شخصی، استراتژی‌های سیگنال و API.

> خروجی این پروژه تحلیل و کدنویسی است، نه توصیه مالی. بازارهای مالی (به‌ویژه کریپتو و معاملات
> اهرمی) ریسک از دست رفتن سرمایه دارند. هیچ سفارش یا معامله‌ای توسط این کد ارسال نمی‌شود.

## SaaS MVP

این مخزن دو مسیر مستقل دارد:

- **Legacy (Python):** CLI، استراتژی‌ها، runners و APIهای FastAPI که در بخش‌های بعدی همین README توضیح داده شده‌اند.
- **SaaS:** stack وب چندسرویسی شامل Next.js، NestJS، Python worker، Postgres، Redis، nginx و قرارداد wire v1.

معماری کوتاه: `browser → nginx (80/443) → Next.js/NestJS → Redis Streams → Python worker`؛ نتیجه از worker به Redis و سپس consumer Nest و Postgres برمی‌گردد. فقط nginx پورت عمومی دارد؛ API/Web/Worker/Postgres/Redis از بیرون قابل دسترسی نیستند. پلن‌های پرداختی قیمت تومانی دارند و checkout آن‌ها از درگاه زرین‌پال (sandbox به‌صورت پیش‌فرض) عبور می‌کند؛ راهنما در [`docs/guides/SAAS_LOCAL_DEV_FA.md`](docs/guides/SAAS_LOCAL_DEV_FA.md) بخش ۳۰ است.

### Quickstart

```bash
make env     # فقط بار اول؛ فایل infra/.env و secretهای محلی را می‌سازد
make up      # cert، migrate/seed و کل stack را بالا می‌آورد
```

سپس `https://localhost` را باز کنید (cert خودامضا است و مرورگر هشدار می‌دهد). اگر build در محیط شما به شبکه host نیاز دارد، طبق راهنما `DOCKER_BUILDKIT=0 make up` را اجرا کنید. جزئیات env، cert، fixture mode و خطاهای رایج در [`docs/guides/SAAS_LOCAL_DEV_FA.md`](docs/guides/SAAS_LOCAL_DEV_FA.md) است. برای deploy، migrate، backup/restore، صف/DLQ، retry/timeout، rotate secret و incident checklist از [`docs/guides/SAAS_OPERATIONS_FA.md`](docs/guides/SAAS_OPERATIONS_FA.md) استفاده کنید. راهنمای مصرف‌کننده API و فعال‌سازی OpenAPI/Swagger در [`docs/guides/SAAS_API_FA.md`](docs/guides/SAAS_API_FA.md) است؛ docs فقط با `ENABLE_SWAGGER=true` روی `/api/docs` و `/api/docs-json` سرو می‌شود و پیش‌فرض خاموش است.

### تست

```bash
make test-all                 # Python (legacy + SaaS) + contract + web
npm --prefix apps/api run lint
npm --prefix apps/api run test
npm --prefix apps/api run test:e2e
npm --prefix apps/api run build
make test-api-auth            # API e2e با Postgres/Redis واقعی
make test-e2e                 # Playwright از nginx تا worker
```

`make test-all` شامل API و E2E نیست؛ این دو جداگانه اجرا می‌شوند. گزارش پذیرش MVP و نتایج gateها: [`docs/reports/SAAS_LAYER_REPORT_FA.md`](docs/reports/SAAS_LAYER_REPORT_FA.md). گزارش امنیتی T65: [`docs/reports/SAAS_SECURITY_REVIEW_FA.md`](docs/reports/SAAS_SECURITY_REVIEW_FA.md). قرارداد wire: [`contracts/README.md`](contracts/README.md). workflow CI و راهنمای branch protection: [`docs/guides/SAAS_CI_FA.md`](docs/guides/SAAS_CI_FA.md) (pipeline آماده است؛ وضعیت اجرا و branch protection تنظیمات سمت GitHub است و از داخل ریپو قابل تأیید نیست).

پنل ادمین و پروفایل کاربر نیز اضافه شده‌اند: راهنمای ادمین در [`docs/guides/SAAS_ADMIN_FA.md`](docs/guides/SAAS_ADMIN_FA.md) و پروفایل/امنیت حساب در [`docs/guides/SAAS_PROFILE_FA.md`](docs/guides/SAAS_PROFILE_FA.md). اولین ادمین را بعد از ثبت‌نام با `make admin-grant EMAIL=...` بسازید.

### استراتژی‌ها در SaaS

`GET /api/strategies` کاتالوگ استراتژی‌های اجراشدنی را برمی‌گرداند و
`POST /api/forecast` با فیلد اختیاری `strategy` همان مسیر job/worker را برای
استراتژی‌های موجود اجرا می‌کند. خروجی همچنان `forecast.v1` است اما دو بلوک
اختیاری `strategy` و `chart` دارد؛ چارت وب از همین JSON بدون PNG ساخته می‌شود.
راهنمای overlayها: [`docs/guides/STRATEGY_CHARTS_FA.md`](docs/guides/STRATEGY_CHARTS_FA.md).

بخش‌های بعدی همین README مسیر legacy را بدون تغییر حفظ می‌کنند.

## ساختار پروژه (legacy)

```text
signalo/
├── src/signalo/            # کد اصلی (پکیج نصب‌شدنی)
│   ├── cli.py              # نقطه ورود CLI و تابع run_prediction
│   ├── app.py              # اپ FastAPI پیش‌بینی (POST /predict)
│   ├── paths.py            # مسیرهای مرکزی داده/کانفیگ (تک‌منبع)
│   ├── core/               # هسته پایپ‌لاین: داده، مدل‌ها، اندیکاتور، اخبار، گزارش
│   ├── strategies/         # استراتژی‌ها: scalp, technicalview, candlepattern,
│   │                       #   alirezastrategy, fast_signal_finder,
│   │                       #   personal_full_run, market_predictor
│   ├── runners/            # اجراهای آماده: testfinal, fasttest_*
│   ├── api/                # روترهای FastAPI مالی/ترکیبی
│   ├── scheduler/          # اجرای چرخه‌ای (cycle_runner)
│   ├── finance/            # موتور مدیریت مالی شخصی
│   └── intelligence/       # موتورهای تحلیل پیشرفته (بک‌تست، ریسک، مونت‌کارلو، ...)
├── tests/                  # تست‌ها (pytest)
├── scripts/                # اسکریپت‌های یک‌بارمصرف/تولید خروجی
├── config/                 # کانفیگ‌ها + رجیستری استراتژی‌ها + دانش مالی
├── data/                   # نمونه داده + خروجی‌ها (غیرقابل کامیت، بازتولیدپذیر)
└── docs/                   # گزارش‌ها، راهنماها و دیاگرام‌های معماری
```

نقشه دقیق ماژول‌ها: [`docs/STRUCTURE.md`](docs/STRUCTURE.md)

## نصب

```bash
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
pip install -e .            # نصب پکیج signalo به‌صورت editable
```

## اجرا

```bash
# پیش‌بینی کامل (ML+DL) روی نمونه داده محلی
python -m signalo.runners.testfinal --raw-csv data/samples/crypto_data.csv --candles 5000

# اجرای تعاملی مرحله‌به‌مرحله
python -m signalo.runners.fasttest

# API پیش‌بینی
uvicorn signalo.app:app --host 0.0.0.0 --port 8000
# POST /predict  |  GET /health
# مسیرهای این API محدودند: raw_csv فقط زیر data/samples یا data/outputs،
# output_dir فقط زیر data/outputs (پیش‌فرض: data/outputs/<app>)؛ بقیه ‎422‎

# API مالی شخصی
uvicorn signalo.api.fastapi_managment:app --host 0.0.0.0 --port 8001

# API ترکیبی مالی + بازار
uvicorn signalo.api.fastapi_combined:app --host 0.0.0.0 --port 8002
```

پارامترهای اصلی CLI: `--market {crypto,forex,stock}`، `--symbol`، `--timeframe`،
`--analysis technical,fundamental,candle,indicator`، `--method ml,dl`، `--candles`،
`--session`، `--futures`، `--raw-csv`، `--output-dir`.

## تست

```bash
pytest                 # تست‌های اصلی (~۱ دقیقه)
pytest src/signalo/strategies -q   # تست‌های استراتژی‌ها
pytest tests/test_smoke.py -q      # تست دودکش سرتاسری (کند، ~چند دقیقه)
```

## داده‌ها و خروجی‌ها

- ورودی نمونه: `data/samples/crypto_data.csv` — دیتاست واقعی `leverage_dataset.csv` در `data/`
- همه خروجی‌های اجرا در `data/outputs/` نوشته می‌شوند و **کامیت نمی‌شوند** (بازتولیدپذیرند).
- جزئیات: [`data/README.md`](data/README.md)

## پیکربندی

| فایل | کاربرد |
|---|---|
| `config/fasttest_config.yaml` | بازارها، تایم‌فریم‌ها، هزینه‌ها، واک‌فوروارد |
| `config/management_config.json` | تنظیمات موتور مالی |
| `config/strategy_registry.json` | رجیستری استراتژی‌های بک‌تست |
| `config/strategy_catalog.json` | کاتالوگ واحد ۱۵ استراتژی اجرایی SaaS / personal runner |
| `config/knowledge_base/` | قوانین دانش مالی/بازار |

## داکیومنت‌ها

- [`docs/STRUCTURE.md`](docs/STRUCTURE.md) — نقشه ماژول‌ها و مسیرهای بحرانی
- [`docs/plans/`](docs/plans/) — برنامه‌های اجرایی و تسک‌های پروژه (شروع از [SaaS](docs/plans/SAAS_LAYER_TASKS_FA.md))
- [`docs/guides/`](docs/guides/) — راهنماهای تحلیلی (تایم‌فریم، تریدینگ، یافته‌های تحقیق)
- [`docs/reports/`](docs/reports/) — گزارش‌های فارسی دوره‌های توسعه
- [`docs/diagrams/`](docs/diagrams/) — معماری، DFD و UML
