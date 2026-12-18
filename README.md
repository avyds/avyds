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
│   └── intelligence/       # موتورهای تحلیل زنده (مونت‌کارلو، واک‌فوروارد، رژیم، ساختار، ...)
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
pip install -r requirements-dev.txt   # requirements.txt + وابستگی‌های تست (pytest و...)
pip install -e .            # نصب پکیج signalo به‌صورت editable
```

## اجرا

```bash
# پیش‌بینی کامل (ML+DL) روی نمونه داده محلی
python -m signalo.runners.testfinal --raw-csv data/samples/crypto_data.csv --candles 5000

# اجرای تعاملی مرحله‌به‌مرحله
python -m signalo.runners.fasttest

# APIهای legacy به‌طور پیش‌فرض احراز هویت/rate-limit ندارند؛ فقط روی loopback اجرا کنید (127.0.0.1)
# و در شبکه عمومی قرار ندهید. احراز هویت اختیاری توکنی: SIGNALO_API_TOKEN را ست کنید
#   SIGNALO_API_TOKEN=<token> uvicorn signalo.app:app --host 127.0.0.1 --port 8000
# آن‌گاه همه مسیرها به‌جز /health به «Authorization: Bearer <token>» یا «X-API-Token: <token>»
# نیاز دارند و در غیر این صورت 401 عمومی {"detail":"unauthorized"} برمی‌گردد.
# /health عمداً باز است تا probeها بدون توکن کار کنند.

# API پیش‌بینی
uvicorn signalo.app:app --host 127.0.0.1 --port 8000
# POST /predict  |  GET /health
# مسیرهای این API محدودند: raw_csv فقط زیر data/samples یا data/outputs،
# output_dir فقط زیر data/outputs (پیش‌فرض: data/outputs/<app>)؛ بقیه ‎422‎

# API مالی شخصی
uvicorn signalo.api.fastapi_managment:app --host 127.0.0.1 --port 8001

# API ترکیبی مالی + بازار
uvicorn signalo.api.fastapi_combined:app --host 127.0.0.1 --port 8002

# همان احراز هویت اختیاری برای APIهای استراتژی هم اعمال می‌شود
# (alirezastrategy، market_predictor، fast_signal_finder، personal_full_run).
```

پارامترهای اصلی CLI: `--market {crypto,forex,stock}`، `--symbol`، `--timeframe`،
`--analysis technical,fundamental,candle,indicator`، `--method ml,dl`، `--candles`،
`--session`، `--futures`، `--raw-csv`، `--output-dir`، `--include-llm`/`--llm`
(فعال‌سازی اختیاری بلوک مشاوره‌ای LLM؛ نیازمند envهای `LLM_*` — توکن `llm`
داخل `--analysis` هم همین اثر را دارد).

## تست

```bash
ruff check .                      # لینت پایتون (ruff پین‌شده در requirements-dev.txt؛ baseline در pyproject.toml)
pytest                            # سوئیت پیش‌فرض (tests/؛ integration و slow حذف شده) — ~۱۰۱ ثانیه
pytest -m slow -q                 # تست‌های کند (آموزش مدل و smoke) — ~۱۰ دقیقه
pytest -m slow tests/test_smoke.py -q   # تست دودکش سرتاسری (عضو گروه slow)
pytest src/signalo/strategies -q   # تست‌های داخلی استراتژی‌ها
```

مدت‌ها اندازه‌گیری‌شده‌اند (۲۰۲۶-۱۲-۱۷، Python 3.12، ماشین توسعه):
- سوئیت پیش‌فرض: ۴۵۲ passed، ۱ skipped، ۶ deselected در ۱۰۱٫۷۳ ثانیه.
- سوئیت کامل (با slow): ۴۵۸ passed، ۱ skipped در ۶۹۸٫۳۷ ثانیه.

معیار `slow`: تست‌های با زمان اجرای اندازه‌گیری‌شده ≥۳۰ ثانیه (کندترین تست غیر-slow: ۹٫۷ ثانیه)؛
جزئیات در [`docs/STRUCTURE.md`](docs/STRUCTURE.md) بخش «وضعیت تست‌ها».

## داده‌ها و خروجی‌ها

- ورودی نمونه: `data/samples/crypto_data.csv` — دیتاست واقعی `leverage_dataset.csv` در `data/`
- پیش‌فرض خروجی به مسیر اجرا بستگی دارد؛ همه خروجی‌ها در `data/outputs/` نیستند:
  - API پیش‌بینی (`signalo.app`): پیش‌فرض `data/outputs/predict`؛ روتر `fasttest` آن: `data/outputs/fasttest`.
  - API مالی (`fastapi_managment`): پیش‌فرض `data/outputs`؛ API ترکیبی (`fastapi_combined`): پیش‌فرض `data/outputs` (هر دو بخش مالی و بازار).
  - سرویس‌های استراتژی معمولاً زیر `data/outputs/<app>` می‌نویسند (از جمله `alirezastrategy`،
    `candlepattern`، `technicalview`، و اسکن‌های `fast_signal_finder/runs/<model>_<stamp>_<id>` و
    `personal_full_run/runs/<prefix>_<model>_<stamp>`) و زمان‌بند چرخه‌ای در `data/outputs/cycle_runs/<profile>/<cycle>`.
  - CLI اصلی (`signalo.cli` / `runners.testfinal`): پیش‌فرض `--output-dir=.`، یعنی پوشه جاری —
    برای اجرای CLI مسیر خروجی را صریح (`--output-dir`) بدهید.
  - runner تعاملی `fasttest` و `fasttest_final2`: پیش‌فرض به‌ترتیب `fasttest_output/` و
    `fasttest_final2_output/`؛ در مقابل `fasttest_final`، `fasttest_combined` و `fasttest_managment`
    پیش‌فرض `data/outputs` دارند.
  - استثناهای قدیمی: سه استراتژی `scalp` پیش‌فرض `results/scalp/<setup>` دارند و اسکریپت دستی تعاملی
    `technicalview/test.py` در حالت تعاملی `results/technicalview` پیشنهاد می‌دهد؛
    `market_predictor` بدون `output_dir` هیچ فایلی نمی‌نویسد.
- خروجی‌های تولیدشده در مسیرهای پیش‌فرض بالا عموماً در `.gitignore` هستند (`data/outputs/`،
  `results/`، `*_output/`) و **کامیت نمی‌شوند** (بازتولیدپذیرند)؛ خروجی CLI با پیش‌فرض `.` در پوشه
  جاری نوشته می‌شود، پس آن را با `--output-dir` به مسیر دلخواه (مثلاً زیر `data/outputs/`) هدایت کنید.
- جزئیات: [`data/README.md`](data/README.md)

## پیکربندی

| فایل | کاربرد |
|---|---|
| `config/strategy_registry.json` | رجیستری استراتژی‌های بک‌تست |
| `config/strategy_catalog.json` | کاتالوگ واحد ۱۵ استراتژی اجرایی SaaS / personal runner |

## داکیومنت‌ها

- [`docs/STRUCTURE.md`](docs/STRUCTURE.md) — نقشه ماژول‌ها و مسیرهای بحرانی
- [`docs/plans/`](docs/plans/) — برنامه‌های اجرایی و تسک‌های پروژه (شروع از [SaaS](docs/plans/SAAS_LAYER_TASKS_FA.md))
- [`docs/guides/`](docs/guides/) — راهنماهای تحلیلی (تایم‌فریم، تریدینگ، یافته‌های تحقیق)
- [`docs/reports/`](docs/reports/) — گزارش‌های فارسی دوره‌های توسعه
- [`docs/diagrams/`](docs/diagrams/) — معماری، DFD و UML
