# AGENTS.md — دستورالعمل‌های پروژه سیگنالو برای ایجنت‌های کدنویسی

> این فایل، نقطه ورود اصلی هر جلسه OpenCode (و سایر ایجنت‌ها) در این ریپوست.
> زبان مستندات پروژه فارسی است؛ کد، کامنت‌ها و شناسه‌های فنی انگلیسی‌اند.
> در صورت تعارض، **کد و تست‌های اجراشده** منبع حقیقت‌اند، نه این فایل یا README.

## ۱. پروژه چیست

**سیگنالو (Signalo)** موتور یکپارچه تحلیل و پیش‌بینی بازار (کریپتو، فارکس، سهام) است:
دریافت کندل خام، ساخت دیتاست تکنیکال/فاندامنتال/کندلی، مدل‌های ML (و MLP با نام «dl»)،
استراتژی‌های سیگنال، موتور مالی شخصی و خروجی مشاوره‌ای. **هیچ سفارش/معامله‌ای ارسال نمی‌شود**
و خروجی توصیه مالی نیست.

مخزن دو مسیر مستقل دارد که هر دو زنده‌اند و نباید به‌خاطر «تمیزی» حذف یا ادغام شوند:

- **Legacy (Python):** پکیج نصب‌شدنی `signalo` در `src/signalo/` — CLI، استراتژی‌ها،
  رانرها و چند اپلیکیشن FastAPI داخلی. جزئیات در بخش Legacy همین README ریشه و
  [`docs/STRUCTURE.md`](docs/STRUCTURE.md).
- **SaaS:** استک وب چندسرویسی: `browser → nginx (80/443) → Next.js / NestJS →
  Redis Streams → Python worker` و برگشت نتیجه از worker به Redis، سپس consumer در
  NestJS و Postgres. قرارداد wire نسخه‌دار در [`contracts/v1/`](contracts/README.md).
  راهنما: [`docs/guides/SAAS_LOCAL_DEV_FA.md`](docs/guides/SAAS_LOCAL_DEV_FA.md).

## ۲. استک (واقعی، تأییدشده از کد)

| لایه | فناوری |
|---|---|
| SaaS Web | Next.js 16.4.6، React 19، Tailwind 4 (`apps/web/`) |
| SaaS API | NestJS 11، Prisma 6، PostgreSQL 16، Redis 7 Streams (`apps/api/`) |
| SaaS Worker | Python 3.12 (sklearn: HistGradientBoosting + MLPRegressor؛ بدون torch/TF) (`src/signalo/saas/`) |
| Legacy | Python ≥3.10 (CI: 3.12)، FastAPI، pandas، scikit-learn، matplotlib (`src/signalo/`) |
| Edge/Infra | nginx 1.27 (تنها ناشر پورت عمومی)، Docker Compose (`infra/`) |
| قراردادها | JSON Schema Draft 2020-12 در `contracts/v1/` + fixtureهای valid/invalid |

## ۳. ساختار ریپو

```text
apps/api/        API نست (auth, jobs/outbox روی Job، metering، payments زرین‌پال، admin، blog، health)
apps/web/        فرانت نکست (گروه‌های marketing/auth/dashboard/admin)
src/signalo/     کد پایتون: core، strategies، runners، api (FastAPI قدیمی)، finance، intelligence، saas (worker)
tests/           تست پایتون (legacy کم‌حجم + tests/saas واحد/قرارداد/integration)
                 تست‌های استراتژی‌ها داخل src/signalo/strategies/**/ با نام test_*.py هستند و
                 در اجرای پیش‌فرض pytest نیستند؛ فایل‌های test.py آنجا اسکریپت CLI دستی‌اند، نه تست pytest.
contracts/v1/    تنها منبع حقیقت قرارداد wire (بدون codegen)
config/          strategy_catalog.json (۱۵ استراتژی SaaS، تست‌اجباری) + registryهای legacy
infra/           compose.yml (+overlay تست/E2E)، nginx، Dockerfileها، .env.example
scripts/         validate_contracts.py، gen-env/dev-certs، db-backup/restore، verify-saas-db
docs/            راهنماها و گزارش‌ها (فارسی) — ایندکس: docs/README.md
data/            samples/ و leverage_dataset.csv ترَک می‌شوند؛ خروجی‌ها (data/outputs/) هرگز کامیت نمی‌شوند
```

نقشه کامل ماژول‌ها و مسیرهای بحرانی: [`docs/STRUCTURE.md`](docs/STRUCTURE.md).

## ۴. دستورهای کلیدی (تأییدشده)

```bash
# راه‌اندازی کامل SaaS (نیازمند Docker + make)
make env        # فقط بار اول: ساخت infra/.env با secret محلی (هرگز کامیت نشود)
make up         # cert خودامضا + migrate/seed + کل استک؛ سپس https://localhost

# تست‌ها
make test-all   # pytest پایتون + قراردادها + وب (شامل API/E2E نیست)
ruff check .                                # لینت پایتون (ruff پین‌شده؛ baseline در pyproject.toml)
pytest -q                                   # legacy+SaaS پایتون (fast)، بدون integration و slow
pytest -m slow -q                           # تست‌های کند (آموزش مدل/smoke)؛ در CI یک step جدا دارد
pytest src/signalo/strategies -q            # ۲۱۶ تست داخلی استراتژی‌ها
python3 scripts/validate_contracts.py       # اعتبارسنجی آفلاین قراردادهای wire
npm --prefix apps/api run lint              # پیش‌نیاز: prisma:generate (CI همین ترتیب را دارد)
npm --prefix apps/api run test              # unit (jest)
npm --prefix apps/api run test:e2e          # mock e2e (app+openapi)
npm --prefix apps/api run build
make test-api-auth                          # e2e احراز هویت با Postgres/Redis واقعی (test overlay)
npm --prefix apps/web run verify            # lint + typecheck + vitest + build
make test-e2e                               # Playwright روی استک Compose یکبارمصرف

# Legacy
python -m signalo.runners.testfinal --raw-csv data/samples/crypto_data.csv --candles 5000
uvicorn signalo.app:app --host 127.0.0.1 --port 8000   # فقط شبکه محلی؛ auth اختیاری توکنی (SIGNALO_API_TOKEN، بخش ۷)
```

نصب پایتون: `python3 -m venv .venv && pip install -r requirements-dev.txt && pip install -e .`
(`requirements-dev.txt` شامل `requirements.txt` و وابستگی‌های تست/توسعه مثل `pytest`،
`httpx`، `jsonschema` و `redis` است؛ `pyproject.toml` در خطوط ۱۲ تا ۲۳ فقط وابستگی‌های
runtime را معادل `requirements.txt` فهرست می‌کند و وابستگی‌های dev/test در آن نیستند، پس
نصب editable به‌تنهایی برای اجرای تست‌ها کافی نیست. همین ترتیب در CI هم استفاده می‌شود.)

## ۵. قراردادها و معماری — قیدهای سخت

- **فقط nginx پورت عمومی دارد.** API/Web/Worker/Postgres/Redis فقط داخل شبکه Compose.
  پورت‌های overlay تست (`55432/56379`) فقط روی `127.0.0.1`.
- **ارتباط API↔Worker فقط از Redis Streams + Postgres-as-outbox است** (`forecast:jobs`
  به worker، `forecast:results` برگشت، `forecast:dlq`). Job در دیتابیس durable است؛
  publish به Redis بعد از commit انجام می‌شود و sweeper آن را تکمیل می‌کند.
- **`contracts/v1` منبع حقیقت wire است.** هر تغییر API/Worker باید با schema و fixtureها
  همگام باشد و `validate_contracts.py` سبز بماند. کپی schema در `apps/` ممنوع است
  (تایپ‌های دستی وب در `apps/web/src/lib/contracts*.ts` باید با schema یکسان نگه داشته شوند).
- **کلید LLM فقط در worker خوانده می‌شود** (`LLM_*` در compose فقط روی worker).
  خروجی LLM صرفاً مشاوره‌ای است و هرگز اعداد سیگنال را تغییر نمی‌دهد.
- **کاتالوگ ۱۵ استراتژی** در `config/strategy_catalog.json` است و تست طول/اسکیما دارد؛
  رجیستری ۵ استراتژی بک‌تست legacy (`strategy_registry.json`) مجموعه‌ای جداست.
- وضعیت‌ها/دیتابیس‌ها (یک ACTIVE subscription برای هر کاربر) با **partial unique index
  دستی در migration init** تضمین می‌شود؛ در `schema.prisma` قابل بیان نیست — دست نزنید مگر با migration جدید.

## ۶. دیتابیس

- منبع اسکیما: `apps/api/prisma/schema.prisma` (۱۴ مدل) + `prisma/migrations/` (۷ migration).
- تغییر مدل = migration جدید با `prisma migrate dev` روی دیتابیس **یکبارمصرف/تست**؛
  `prisma:migrate:deploy` برای استقرار، `prisma:seed` idempotent است (پلن‌های free/pro).
- runtime API فقط با نقش کم‌مجوز `signalo_runtime` وصل می‌شود (`DATABASE_URL`، فقط DML؛
  `DROP TABLE`/DDL برایش permission denied است) و اتصال owner فقط در `DIRECT_URL` برای
  ابزارهای migrate/seed است — هرگز وارد کانتینر api نشود. `apps/api/prisma/bootstrap-runtime-role.sql`
  قبل از هر `migrate deploy` به‌صورت idempotent (از جمله روی volume موجود استیجینگ) نقش و
  GRANTها (+ `ALTER DEFAULT PRIVILEGES`) را اعمال می‌کند؛ env قدیمیِ بدون `RUNTIME_DB_*`
  با `scripts/ensure-runtime-db-env.sh` در اولین `make`/deploy بدون rotate پسورد owner آپگرید می‌شود.
- `make reset-test-db` و `make down-clean` مخرب‌اند و فقط روی دیتابیس/ولوم disposable.
  روی دیتابیس اصلی هرگز بدون backup تازه (`make backup`) restore نکنید.
- بک‌آپ/ریستور: `scripts/db-backup.sh` / `db-restore.sh` (pg_dump custom-format،
  اعتبارسنجی TOC قبل از هر تغییر). راهنما: `docs/guides/SAAS_OPERATIONS_FA.md`.

## ۷. امنیت — قواعد غیرقابل مذاکره

- secret فقط از env (`infra/.env`، gitignored). **هرگز secret واقعی در کد، تست، مستندات،
  log یا خروجی دستور چاپ نکنید**؛ برای گزارش فقط نام فایل/کلید کافی است.
- `.env.example` فقط placeholder دارد. CI اسکن secret روی فایل‌های tracked دارد.
- SaaS: Argon2id برای رمز، refresh token چرخشی با هش SHA-256 در کوکی HttpOnly+SameSite=Strict،
  API key با پیشوند `sgk_` و هش SHA-256، rate-limit روی Redis، helmet در API و هدرهای امنیتی در nginx.
- Swagger فقط با `ENABLE_SWAGGER=true` و **بدون guard** سرو می‌شود — در production روشن نماند.
- اپ‌های FastAPI قدیمی (`signalo.app`، `fastapi_managment`، `fastapi_combined` و APIهای
  استراتژی‌ها) به‌طور پیش‌فرض **auth/rate-limit ندارند** و ورودی مسیر فایل
  (`raw_csv`/`output_dir`) می‌گیرند: فقط روی loopback اجرا شوند، هرگز در معرض شبکه عمومی
  قرار نگیرند. احراز هویت اختیاری توکنی با `SIGNALO_API_TOKEN` هست (هدر
  `Authorization: Bearer <token>` یا `X-API-Token`؛ `/health` برای probe باز می‌ماند و
  بدون توکن یک هشدار startup لاگ می‌شود)، اما توکن جایگزین محدودیت loopback نیست.
- `BILLING_MODE=manual` و `MAIL_MODE=log` در production رد می‌شوند — دور نزنید.

## ۸. گیت و CI

- `main` خط اصلی است. کار معنادار روی branch جدا + PR؛ گیت CI جاب `ci-success` است.
- workflow در `.github/workflows/ci.yml`: پایتون، پایتون-integration (Redis واقعی)،
  API (Postgres/Redis واقعی + lint/unit/e2e/build)، Web (verify)، audit (npm audit ‏high/critical
  برای runtime + اسکن secret)، و E2E کامل Playwright. جزئیات: `docs/guides/SAAS_CI_FA.md`.
- **فایل‌های تولیدشده کامیت نمی‌شوند:** `data/outputs/`، `node_modules/`، `.next/`،
  `infra/.env`، `infra/certs/`، بک‌آپ‌ها (`*.dump`)، کلاینت Prisma ساخته‌شده.
- پیام کامیت توصیفی؛ در PR بنویسید چه چیزی/چرا، تست‌های اجراشده و ریسک باقی‌مانده.

## ۹. نگهداری مستندات (اجباری)

هر تغییری که معماری، دیتابیس، قرارداد API، env، دستورها، امنیت یا deploy را عوض می‌کند،
باید **در همان تغییر** مستندات مربوط را هم به‌روز کند. مستندات باید کد واقعی را توصیف
کنند؛ اگر کد و docs اختلاف دارند، اول بررسی کنید کدام درست است و همان‌جا اصلاح ثبت شود.
گزارش‌های تاریخی `docs/reports/` شواهد نقطه‌ای‌اند و دستکاری نمی‌شوند؛ یافته‌های جاری
در گزارش ممیزی/known-issues ثبت می‌شوند.

## ۱۰. نقشه مستندات

- شروع سریع و تست‌ها: `README.md`
- نقشه ماژول‌ها و مسیرهای بحرانی: `docs/STRUCTURE.md`
- توسعه محلی SaaS: `docs/guides/SAAS_LOCAL_DEV_FA.md` | عملیات: `SAAS_OPERATIONS_FA.md`
- API/OpenAPI: `docs/guides/SAAS_API_FA.md` | پروفایل: `SAAS_PROFILE_FA.md` | ادمین: `SAAS_ADMIN_FA.md`
- CI: `docs/guides/SAAS_CI_FA.md` | چارت استراتژی‌ها: `STRATEGY_CHARTS_FA.md` | LLM: `LLM_ANALYSIS_FA.md`
- قرارداد wire: `contracts/README.md` | ایندکس کامل: `docs/README.md`
- مسائل شناخته‌شده و بدهی فنی: `docs/KNOWN_ISSUES_FA.md`
