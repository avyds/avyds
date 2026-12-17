# راه‌اندازی محلی لایه SaaS — Data Plane و Web

این راهنما راه‌اندازی محلی data plane، API، دیتابیس، worker و وب را پوشش می‌دهد. Web scaffold در T40 اضافه شد؛ Docker stack در T50، nginx/SSL در T51 و E2E با Playwright در T52 اضافه شدند. گزارش پذیرش MVP: [`../reports/SAAS_LAYER_REPORT_FA.md`](../reports/SAAS_LAYER_REPORT_FA.md).

## ۱. پیش‌نیاز

- Docker
- Docker Compose v2 (`docker compose version`)

## ۲. ساخت env

```bash
make env
```

این دستور از روی [`infra/.env.example`](../../infra/.env.example) فایل `infra/.env` را می‌سازد، پسوردهای تصادفی برای Postgres (owner)، نقش runtime دیتابیس و Redis و یک `JWT_ACCESS_SECRET` تولید می‌کند. فایل با mode `600` ساخته می‌شود و به‌دلیل قاعده‌ی gitignore هرگز نباید commit شود. در env تازه، `DATABASE_URL` به نقش کم‌مجوز `signalo_runtime` (فقط DML، issue #21) و `DIRECT_URL` به اتصال owner برای ابزارهای migrate/seed اشاره می‌کند.

اگر `infra/.env` از قبل وجود دارد، `FORCE=1 make env` اجرا نکنید؛ چون پسورد Postgres/Redis عوض می‌شود و volume قدیمی دیگر کار نمی‌کند. از #21 خود `make env` روی فایل موجود upgrade درجا انجام می‌دهد (`scripts/ensure-runtime-db-env.sh`): `RUNTIME_DB_PASSWORD` تازه در صورت نبودن append می‌شود و فقط خط‌های `DATABASE_URL`/`DIRECT_URL`/`RUNTIME_DB_*` به جفت runtime/owner بازنویسی می‌شوند — پسورد owner (`POSTGRES_PASSWORD`) و بقیه‌ی secretها byte-for-byte حفظ می‌شوند. همین upgrade با هر `make` (`check-env`) و در `scripts/deploy-staging.sh` هم خودکار اجرا می‌شود. برای کلیدهای اختیاریِ قدیمی‌ترِ نبوده در env، در صورت نبودن فقط این کلیدها را به انتهای فایل اضافه کنید و مقدار secret را جایی چاپ یا commit نکنید:

```text
JWT_ACCESS_SECRET=<random 32-byte hex secret>
JWT_ACCESS_TTL_SECONDS=900
REFRESH_TOKEN_TTL_DAYS=30
BILLING_MODE=disabled
```

برای بازنویسی آگاهانه و از دست دادن داده‌ی محلی:

```bash
FORCE=1 make env
```

## ۳. اعتبارسنجی Compose

```bash
make config
```

در صورت موفقیت خروجی چاپ نمی‌شود و secretها نمایش داده نمی‌شوند.

## ۴. بالا آوردن Data Plane

```bash
make up-data
```

فقط سرویس‌های `postgres` و `redis` بالا می‌آیند و Compose تا healthy شدن آن‌ها صبر می‌کند.

## ۵. سلامت و وضعیت

```bash
make health-data
make ps
```

`make health-data` هم `pg_isready` را روی Postgres و هم `redis-cli ping` با احراز هویت را اجرا می‌کند.

## ۶. لاگ و توقف

```bash
make logs SERVICE=postgres
make logs SERVICE=redis
make down
```

`make down` داده‌ها را حفظ می‌کند.

## ۷. پاک‌سازی کامل (هشدار)

```bash
make down-clean
```

این دستور volumeهای Postgres و Redis را پاک می‌کند و داده‌ها از بین می‌روند. فقط وقتی داده‌ی محلی لازم ندارید از آن استفاده کنید.

## ۸. دسترسی و عدم expose

Postgres، Redis، API، Web و Worker هیچ published port ندارند و از بیرون قابل دسترسی نیستند. تنها ورودی بیرونی، nginx روی پورت‌های 80/443 است (بخش ۲۲). استثنای موقت، stack جداگانه‌ی E2E است که فقط `nginx-e2e` را روی 8080 بالا می‌آورد (بخش ۲۳). برای اجرای دستور داخل سرویس‌ها از Compose استفاده کنید:

```bash
docker compose --env-file infra/.env -f infra/compose.yml exec -T postgres sh
docker compose --env-file infra/.env -f infra/compose.yml exec -T redis sh
```

در T20/T21 برای تست‌های میزبان یک overlay جداگانه با bind محدود به `127.0.0.1` اضافه می‌شود؛ compose اصلی فقط پورت‌های 80/443 مربوط به nginx را باز می‌کند.

## ۹. دیتابیس تست

دیتابیس `signalo_test` با فایل `infra/postgres/init/01-test-db.sql` ساخته می‌شود. این init فقط زمانی اجرا می‌شود که volume مربوط به Postgres برای اولین بار خالی باشد. نام آن باید با `POSTGRES_TEST_DB` در `infra/.env.example` هم‌خوان بماند. برای ساخت دوباره از volume خالی، ابتدا `make down-clean` و سپس `make up-data`.

## ۱۰. تست‌ها

```bash
make test-python
make test-unit
make test-contract
```

`make test-contract` هم تست‌های قرارداد را اجرا می‌کند و هم `scripts/validate_contracts.py` را.

## ۱۱. مراحل بعدی

auth در T22 و planها/subscriptionها در T23 اضافه شدند. Web scaffold در T40 اضافه شد. Docker stack و migrate/seed داخل Compose در T50، nginx/SSL/routing در T51 و E2E کامل با Playwright در T52 اضافه شدند (بخش‌های ۲۱ تا ۲۳). backup/restore در T63 اضافه شد (بخش ۲۷)، OpenAPI اختیاری در T67 (بخش ۲۹) و runbook عملیاتی در [`SAAS_OPERATIONS_FA.md`](SAAS_OPERATIONS_FA.md) است.

## ۱۲. API (T20)

پایه‌ی NestJS در `apps/api` قرار دارد و با npm مدیریت می‌شود:

```bash
npm --prefix apps/api install
npm --prefix apps/api run prisma:generate
npm --prefix apps/api run lint
npm --prefix apps/api run typecheck
npm --prefix apps/api run test
npm --prefix apps/api run test:e2e
npm --prefix apps/api run build
```

تست‌های unit و e2e از mock برای Postgres و Redis استفاده می‌کنند و به سرویس واقعی نیاز ندارند. از T50 اجرای واقعی API داخل Compose انجام می‌شود (بخش ۲۱). مقدارهای `DATABASE_URL` و `REDIS_URL` در `infra/.env` برای اجرای Compose لازم‌اند و در تست‌های mock مقدار ساختگی دارند.

## ۱۳. دیتابیس تست (T21)

برای کار با Postgres واقعی روی میزبان، از overlay تست استفاده کنید:

```bash
make test-db-up
make reset-test-db
make migrate-test
make seed-test
make verify-db
make test-db-down
```

overlay در `infra/compose.test.yml` فقط دو پورت loopback باز می‌کند:

- `127.0.0.1:55432` برای Postgres
- `127.0.0.1:56379` برای Redis

Compose اصلی همچنان هیچ published port ندارد و داده‌ی اصلی از بیرون قابل دسترسی نیست. این پورت‌ها با `POSTGRES_TEST_PORT` و `REDIS_TEST_PORT` قابل تغییرند.

`make reset-test-db` تمام schema دیتابیس `signalo_test` را پاک می‌کند و migrationها را از صفر اعمال می‌کند؛ این دستور destructive است و فقط باید روی دیتابیس تست اجرا شود. `make migrate-test` فقط migrationهای اعمال‌نشده را اجرا می‌کند و idempotent است.

`make seed-test` پلن‌های `free` و `pro` را با `INSERT ... ON CONFLICT DO UPDATE` می‌نویسد؛ اجرای دوباره‌ی آن تعداد پلن‌ها را تغییر نمی‌دهد. `make verify-db` جدول‌ها، enumها، partial unique index یک subscription فعال برای هر کاربر، FKها، یکتایی `usage_ledger.job_id` و سهمیه‌های seed را روی دیتابیس تست بررسی می‌کند.

migration و seed دیتابیس اصلی داخل Compose در T50 اضافه شدند (بخش ۲۱). `make test-db-down` تمام containerهای project `signalo` (شامل stack توسعه) را متوقف می‌کند ولی volumeها را حفظ می‌کند؛ برای ادامه `make up-data` یا `make up` را اجرا کنید.

## ۱۴. احراز هویت و تست API (T22–T27)

`JWT_ACCESS_SECRET` فقط در `infra/.env` نگه داشته می‌شود و هرگز نباید commit یا در log چاپ شود. TTLها با `JWT_ACCESS_TTL_SECONDS` و `REFRESH_TOKEN_TTL_DAYS` کنترل می‌شوند.

تست e2e پایه (`npm --prefix apps/api run test:e2e`) کاملاً mock است و به Postgres/Redis واقعی نیاز ندارد. تست auth، subscription، metering، jobs و outbox با Postgres و Redis واقعی اجرا می‌شوند:

```bash
make test-db-up
make migrate-test
make seed-test
make test-api-auth
make test-db-down
```

`make test-api-auth` قبل از اجرای DB e2e، `seed-test` را هم اجرا می‌کند؛ چون ثبت‌نام به پلن `free` نیاز دارد و اگر آن پلن نباشد کل transaction ثبت‌نام rollback می‌شود. این target علاوه بر `AUTH_TEST_DATABASE_URL`، مقدار `AUTH_TEST_REDIS_URL` را از `REDIS_PASSWORD` و `REDIS_TEST_PORT` می‌سازد و هیچ secret را چاپ نمی‌کند. از #21، ‏`AUTH_TEST_DATABASE_URL` با نقش runtime ساخته می‌شود (API زیر تست با همان نقش کم‌مجوز production وصل می‌شود) و `migrate-test`/`seed-test` با `DIRECT_URL` به‌عنوان owner اجرا می‌شوند؛ `prisma:migrate:deploy` قبل از migrationها نقش runtime را به‌صورت idempotent bootstrap می‌کند (GRANTهای DML روی جدول‌های موجود + ‏`ALTER DEFAULT PRIVILEGES` برای جدول‌های آینده). اثبات disposable کل مسیر (env قدیمی + volume موجود) با `scripts/test-runtime-db-role.sh` قابل اجراست. سپس فایل‌های `auth.e2e-spec.ts`، `auth-verified-email.e2e-spec.ts` (فلگ `REQUIRE_VERIFIED_EMAIL=true`)، `api-keys.e2e-spec.ts`، `security.e2e-spec.ts`، `rate-limit.e2e-spec.ts`، `subscriptions.e2e-spec.ts`، `metering.e2e-spec.ts`، `jobs.e2e-spec.ts`، `jobs-outbox.e2e-spec.ts`، `jobs-timeout.e2e-spec.ts`، `jobs-retry.e2e-spec.ts`، `jobs-retention.e2e-spec.ts`، `payments.e2e-spec.ts` و `results.e2e-spec.ts` با یک اجرای Jest اجرا می‌شوند. دیتابیس `signalo_test` و Redis تست از طریق پورت‌های loopback تست استفاده می‌شوند و کاربران تستی با prefixهای `t22-`، `t23-`، `t24-`، `t25-`، `t26-`، `t27-`، `t60-`، `t64-` و `t70-` قبل و بعد از اجرا پاک می‌شوند. cookie refresh با نام `signalo_refresh`، مسیر `/api/auth`، `HttpOnly` و `SameSite=Strict` تنظیم می‌شود و فقط در production پرچم `Secure` می‌گیرد. این cookie فقط برای refresh/logout استفاده می‌شود و access token در پاسخ body برمی‌گردد؛ refresh token خام هرگز در body یا URL قرار نمی‌گیرد.

## ۱۵. پلن‌ها و اشتراک (T23)

`BILLING_MODE` تعیین می‌کند فعال‌سازی پلن پرداختی ممکن باشد یا نه:

- `disabled` مقدار پیش‌فرض است و در همه محیط‌ها امن است. فقط پلن `free` فعال می‌شود و درخواست پلن paid با `501` و کد `PAYMENT_PROVIDER_NOT_CONFIGURED` رد می‌شود.
- `manual` فقط برای development/test و دموی محلی است و پلن paid را بدون درگاه پرداخت فعال می‌کند. اگر `NODE_ENV=production` و `BILLING_MODE=manual` باشد، API در startup با خطای env بالا نمی‌آید.
- `zarinpal` درگاه واقعی را فعال می‌کند؛ خرید از `POST /api/payments/checkout` شروع می‌شود و فقط بعد از verify موفق callback، پلن فعال می‌شود (بخش ۳۰).

```text
BILLING_MODE=zarinpal
ZARINPAL_MERCHANT_ID=00000000-0000-4000-8000-000000000000
ZARINPAL_SANDBOX=true
ZARINPAL_CALLBACK_URL=https://localhost/api/payments/callback
WEB_PUBLIC_URL=https://localhost
```

منبع واحد پلن فعال، `SubscriptionsService` است:

- `GET /api/plans` عمومی است و فقط پلن‌های `isActive=true` را به ترتیب قیمت برمی‌گرداند.
- ثبت‌نام کاربر و ساخت subscription رایگان `ACTIVE` در یک transaction انجام می‌شود.
- اگر `REQUIRE_VERIFIED_EMAIL=true` باشد، همان ثبت‌نام حساب را می‌سازد اما نشستی صادر نمی‌کند: پاسخ `{ user, requiresEmailVerification: true }` است، بدون access token و بدون cookie `signalo_refresh`؛ `login` و `refresh` قبل از تأیید ایمیل `403 EMAIL_NOT_VERIFIED` می‌دهند و بعد از تأیید، `login` معمولی توکن می‌دهد. با `false` (پیش‌فرض) رفتار قبلی بدون تغییر است.
- `GET /api/me` کاربر و subscription فعال را برمی‌گرداند.
- `POST /api/subscriptions` با `{ "planId": "free" }` پلن رایگان را فعال/تأیید می‌کند؛ این route نیاز به access token دارد.
- دوره اشتراک ۳۰ روز از زمان ساخت است و با `currentPeriodStart`/`currentPeriodEnd` نمایش داده می‌شود.
- اگر subscription فعال منقضی شده یا وجود نداشته باشد، `GET /api/me` دوره رایگان جدید می‌سازد.
- partial unique index دیتابیس تضمین می‌کند برای هر کاربر حداکثر یک subscription با وضعیت `ACTIVE` وجود داشته باشد.

پلن‌ها از `prisma/seed.sql` می‌آیند؛ `make seed-test` را قبل از تست‌های DB اجرا کنید. قیمت‌ها از T70 به تومان هستند: `priceToman` (برای `free` صفر و برای `pro` برابر `190000`) و `currency=IRT`. ردیف `price_toman` با migration `20261117180000_add_payments_and_toman_prices` اضافه شده است.

## ۱۶. سهمیه و مصرف (T24)

`GET /api/me/usage` وضعیت مصرف کاربر را بر اساس subscription فعال برمی‌گرداند و به access token نیاز دارد:

```bash
curl -H "Authorization: Bearer $ACCESS_TOKEN" http://127.0.0.1:3001/api/me/usage
```

پاسخ شامل `planId`، `periodStart`/`periodEnd` و این سقف‌هاست:

- `daily`: تعداد jobهای فعال یا موفق در روز UTC جاری (`QUEUED`/`RUNNING`/`DONE`)، با `resetsAt` نیمه‌شب UTC بعدی.
- `monthly`: تعداد ردیف‌های `usage_ledger` بر اساس ستون ذخیره‌شده `periodStart` در بازه `[currentPeriodStart, currentPeriodEnd)` از اشتراک فعلی؛ مبنای monthly، `createdAt` نیست. سقف `daily` همچنان با `createdAt` روز UTC سنجیده می‌شود و با تمدید ریست نمی‌شود.
- تمدید زودهنگام همان پلن پرداخت‌شده (و `extend`/`grant` ادمین برای همان پلن) دوره را زنجیره می‌کند: `currentPeriodStart` برابر `currentPeriodEnd` قبلی می‌شود و پایان دوره به‌اندازه دوره تمدید جلو می‌رود. مصرف دوره قبل (با `periodStart` قبلی) دیگر در monthly شمرده نمی‌شود و هر دوره پرداختی سهمیه ماهانه تازه دارد؛ رزروهای بعد از تمدید با `currentPeriodStart` جدید مهر می‌شوند. اشتراک منقضی‌شده زنجیره نمی‌شود و دوره جدید متمایز از «حال» ساخته می‌شود.
- `concurrent`: تعداد jobهای `QUEUED`/`RUNNING` فعلی.
- `maxCandles`: سقف کندل مجاز پلن.

همه مرزهای روز و ماه بر مبنای UTC هستند. `MeteringService.assertQuota` قبل از ساخت job و در همان transaction، ردیف کاربر را با `SELECT ... FOR UPDATE` قفل می‌کند و سپس `maxCandles`، `allowedAnalyses`، `allowedMethods`، سقف daily، سقف monthly و سقف concurrent را بررسی می‌کند. `recordUsage` نیز در همان transaction یک ردیف `usage_ledger` با `cost_units=1` می‌نویسد؛ این ردیف سهمیه را رزرو می‌کند و اگر ساخت job شکست بخورد هیچ ledger یتیمی باقی نمی‌ماند.

jobی که در پایان به `FAILED` یا `EXPIRED` برسد سهمیه مصرف نمی‌کند: consumer نتیجه در پایان نهایی `FAILED` (و همچنین `CONTRACT_ERROR`) و `JobsTimeoutSweeper` هنگام `EXPIRED` ردیف `usage_ledger` را در همان transaction با `MeteringService.releaseUsage` حذف می‌کنند. retryهای میانی رزرو را نگه می‌دارند تا job در صورت موفقیت فقط یک‌بار مصرف شود؛ یکتایی `usage_ledger.job_id` مانع ثبت دوباره مصرف است. انتقال مصرف دوره قبل به دوره جدید وجود ندارد (شمارش monthly فقط با `periodStart` دوره جاری است) و API refund سهمیه همچنان وجود ندارد.

## ۱۷. ساخت job و outbox (T25)

ساخت forecast با `POST /api/forecast` و access token انجام می‌شود:

```bash
curl -X POST http://127.0.0.1:3001/api/forecast \
  -H "Authorization: Bearer $ACCESS_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "market": "crypto",
    "symbol": "BTCUSDT",
    "timeframe": "4h",
    "analysis": ["technical"],
    "method": ["ml"],
    "candles": 300
  }'
```

پاسخ موفق `202 Accepted` است و شکل زیر را دارد:

```json
{
  "jobId": "uuid",
  "status": "QUEUED",
  "pollAfterMs": 1500
}
```

`session` اختیاری است و پیش‌فرض `utc` دارد. بدنه دقیقاً مطابق `contracts/v1/forecast-request.schema.json` است؛ فیلدهای ناشناخته مثل `raw_csv`، `output_dir`، `futures` و `leverage` با `400 INVALID_REQUEST` رد می‌شوند. سقف `candles` و allowlist پلن هم در همان transaction با `PLAN_LIMIT` یا `QUOTA_EXCEEDED` اعمال می‌شود.

ترتیب کار در `JobsService.createForecast`:

1. در یک transaction، `MeteringService.assertQuota` سهمیه را بررسی می‌کند.
2. job با وضعیت `QUEUED` ساخته می‌شود.
3. `MeteringService.recordUsage` ردیف `usage_ledger` را می‌نویسد.
4. فقط بعد از commit موفق، `JobMessage v1` با فیلد `payload` در Redis Stream (`forecast:jobs` به‌صورت پیش‌فرض) نوشته و `published_at` ست می‌شود.

اگر Redis پایین باشد، job از دست نمی‌رود: پاسخ همچنان `202` است، job در Postgres با `published_at=NULL` می‌ماند و `JobPublisherSweeper` هر ۱۰ ثانیه jobهای `QUEUED` قدیمی‌تر از `FORECAST_PUBLISH_GRACE_SECONDS` را دوباره publish می‌کند. worker با `jobId` idempotent است، بنابراین publish تکراری داده را خراب نمی‌کند.

مشاهده jobها:

```bash
curl -H "Authorization: Bearer $ACCESS_TOKEN" "http://127.0.0.1:3001/api/forecast?limit=20"
curl -H "Authorization: Bearer $ACCESS_TOKEN" "http://127.0.0.1:3001/api/forecast/$JOB_ID"
```

`GET /api/forecast` فقط jobهای همان کاربر را برمی‌گرداند و در هر آیتم `id`، `status`، `symbol`، `timeframe`، `createdAt`، `finishedAt` و `errorCode` را می‌دهد؛ نتیجه در لیست برنمی‌گردد. `GET /api/forecast/:jobId` جزئیات job، `request` و `result` را برمی‌گرداند و برای job کاربر دیگر `404 NOT_FOUND` می‌دهد. در T25 مقدار `result` همیشه `null` بود؛ از T26 به بعد consumer نتیجه آن را از `forecast:results` می‌خواند و در `forecast_results` می‌نشاند. timeout sweeper در T27 اضافه شد؛ WebSocket/SSE همچنان خارج از محدوده است.

تنظیمات مربوطه در `infra/.env`:

```text
FORECAST_JOBS_STREAM=forecast:jobs
FORECAST_POLL_AFTER_MS=1500
FORECAST_PUBLISH_GRACE_SECONDS=5
FORECAST_SWEEPER_ENABLED=true
```

در تست‌های DB مقدار `FORECAST_SWEEPER_ENABLED=false` است تا interval واقعی مزاحم سناریوها نشود؛ sweeper در e2e به‌صورت مستقیم با `sweepOnce()` صدا زده می‌شود.

## ۱۸. مصرف نتیجه worker (T26)

worker نتیجه را به‌صورت `ResultEnvelope v1` در `forecast:results` می‌نویسد. API با consumer group جداگانه `forecast-api` و consumer name پیش‌فرض `api-<hostname>` این stream را می‌خواند؛ اگر `FORECAST_RESULTS_CONSUMER_NAME` خالی باشد همین مقدار پیش‌فرض استفاده می‌شود. این group با Redis جدا از worker است و روی stream `forecast:jobs` اثری ندارد.

وضعیت‌های پشتیبانی‌شده:

- `RUNNING`: job فقط از `QUEUED` به `RUNNING` می‌رود و `started_at` از `producedAt` ست می‌شود.
- `OK`: نتیجه در `forecast_results` به‌صورت upsert ذخیره می‌شود و job در همان transaction به `DONE` می‌رود.
- `ERROR`: اگر خطا `retryable=true` باشد و سقف attempt پر نشده باشد، همان job با `attempt+1` و `nextAttemptAt` به `QUEUED` برمی‌گردد؛ در غیر این صورت `FAILED` می‌شود، `error_code`/`error_message`/`error_retryable` از envelope پر می‌شوند و ردیف `usage_ledger` در همان transaction آزاد می‌شود (بخش ۲۶).

قاعده ACK:

- ACK فقط بعد از commit موفق DB یا بعد از نوشتن موفق DLQ انجام می‌شود.
- اگر transaction دیتابیس، نوشتن DLQ یا خود ACK خطا بدهد، پیام ACK نمی‌شود و pending می‌ماند.
- برای jobهای terminal (`DONE`/`FAILED`/`EXPIRED`) نتیجه دیررس یا تکراری ignore و ACK می‌شود؛ `forecast_results` دوباره overwrite نمی‌شود.
- duplicate `RUNNING` هم ACK می‌شود و job را تغییر نمی‌دهد.

DLQ روی `forecast:dlq` با `DlqEntry v1` و همین شکل داخلی نوشته می‌شود:

```json
{
  "schemaVersion": "dlq.v1",
  "sourceStream": "forecast:results",
  "sourceId": "1700000000000-0",
  "reason": "invalid_contract",
  "originalPayload": {},
  "failedAt": "2026-11-14T12:00:00Z"
}
```

reasonهای فعلی: `missing_payload`، `payload_too_large`، `invalid_json`، `invalid_contract` و `job_not_found`. برای JSON خراب، `originalPayload` رشته خام است؛ برای قرارداد نامعتبر، شیء parse‌شده. محدودیت اندازه با `FORECAST_MAX_RESULT_BYTES` (پیش‌فرض 524288 بایت) اعمال می‌شود.

وقتی payload نامعتبر job را قابل شناسایی کند، job به‌جای ماندن تا timeout همان‌جا نهایی می‌شود:

- برای قرارداد نامعتبر (بعد از parse)، `jobId` با validator استخراج می‌شود و اگر `attempt` عددی معتبر باشد، گذار به `FAILED`/`CONTRACT_ERROR` فقط با attempt برابر انجام می‌شود؛ پیام stale از attempt قبلی نه job تلاش‌دوباره‌شده را fail می‌کند و نه `usage_ledger` آن را آزاد می‌کند (همان گارد attempt مسیر نتیجه معتبر). اگر `attempt` عددی نباشد، مثل قبل فقط status/`jobId` گارد است.
- برای payload بزرگ‌تر از سقف یا JSON خراب، `jobId`/`attempt` فقط از چند کیلوبایت اول (`JOB_HINT_SCAN_BYTES`، بدون parse کامل و با الگوهای خطی bounded) خوانده می‌شود؛ فقط `jobId` به شکل UUID پذیرفته می‌شود تا payload مخرب consumer را به query با uuid نامعتبر تبدیل نکند. اگر پیدا شود، job فوراً با `CONTRACT_ERROR` نهایی و سهمیه آزاد می‌شود و پیام مثل قبل به DLQ و سپس ACK می‌رود.
- اگر `jobId` قابل استخراج نباشد (از جمله `missing_payload`)، رفتار قبلی است: فقط DLQ + ACK و job (اگر باشد) تا `FORECAST_JOB_TIMEOUT_SECONDS` توسط timeout sweeper منقضی می‌شود.

اگر consumer وسط کار restart شود، پیام‌های pending با `XAUTOCLAIM` بعد از `FORECAST_RESULTS_CLAIM_IDLE_MS` claim و دوباره پردازش می‌شوند. retry خودکار job، attempt جدید و trim ایمن stream در T62 اضافه شدند (بخش ۲۶)؛ timeout در T27 اضافه شد.

تنظیمات:

```text
FORECAST_RESULTS_STREAM=forecast:results
FORECAST_DLQ_STREAM=forecast:dlq
FORECAST_RESULTS_CONSUMER_GROUP=forecast-api
FORECAST_RESULTS_CONSUMER_NAME=api-{hostname}
FORECAST_RESULTS_CONSUMER_ENABLED=true
FORECAST_RESULTS_BLOCK_MS=5000
FORECAST_RESULTS_CLAIM_IDLE_MS=60000
FORECAST_MAX_RESULT_BYTES=524288
```

در تست‌ها `FORECAST_RESULTS_CONSUMER_ENABLED=false` است تا background loop خاموش بماند؛ سناریوهای e2e مستقیماً `consumeOnce()` را صدا می‌زنند و claim بعد از restart هم به همین شکل تست می‌شود.

## ۱۹. انقضای jobهای timeout (T27)

`JobsTimeoutSweeper` هر ۳۰ ثانیه jobهایی را که در وضعیت `QUEUED` یا `RUNNING` هستند و آخرین فعالیتشان قدیمی‌تر از `FORECAST_JOB_TIMEOUT_SECONDS` (پیش‌فرض ۹۰۰ ثانیه) است، به `EXPIRED` می‌برد و رزرو `usage_ledger` را در همان transaction آزاد می‌کند. برای هر job این فیلدها ست می‌شوند:

- `errorCode=JOB_TIMEOUT`
- `errorMessage=job exceeded time limit`
- `errorRetryable=false`
- `finishedAt=now`

قواعد مهم:

- وضعیت‌های terminal (`DONE`/`FAILED`/`EXPIRED`) هرگز لمس نمی‌شوند.
- معیار انقضا «آخرین فعالیت» است، نه فقط `createdAt`:
  - `QUEUED`: اگر `nextAttemptAt` در آینده باشد (retry زمان‌بندی‌شده) هرگز منقضی نمی‌شود؛ در غیر این صورت `createdAt` قدیمی‌تر از cutoff باعث انقضا می‌شود.
  - `RUNNING`: اگر `startedAt` ست شده باشد همان ملاک است و در غیر این صورت `updatedAt`؛ jobی که از backlog تازه شروع شده (با `startedAt` جدید) وسط اجرا منقضی نمی‌شود.
- update با `updateMany` شرطی انجام می‌شود و وضعیت active و همان شرط فعالیت را دوباره چک می‌کند؛ اگر consumer یا worker هم‌زمان نتیجه را ثبت کرده یا retry زمان‌بندی کرده باشد، همان نتیجه برنده است و sweeper چیزی را overwrite نمی‌کند.
- sweep idempotent است؛ اجرای دوباره روی همان jobها تعداد `expired=0` برمی‌گرداند.
- نتیجه‌ی دیررس بعد از `EXPIRED` توسط consumer T26 ignore و ACK می‌شود و `forecast_results` را overwrite نمی‌کند.
- هیچ kill برای process پایتون انجام نمی‌شود؛ worker ممکن است کار خود را ادامه دهد ولی نتیجه‌اش اعمال نمی‌شود. برای job منقضی هم هیچ retry/attempt جدیدی انجام نمی‌شود؛ EXPIRED terminal است و مسیر retry فقط برای خطای `ERROR retryable` در consumer است (بخش ۲۶).
- log فقط `jobId`، وضعیت قبلی و `ageSeconds` را دارد و payload یا secret چاپ نمی‌شود.
- اگر `FORECAST_RETRY_ENABLED=true` و `FORECAST_MAX_ATTEMPTS>1` باشد، باید `FORECAST_JOB_TIMEOUT_SECONDS` از `FORECAST_RETRY_MAX_SECONDS` بزرگ‌تر باشد؛ وگرنه startup با خطای env رد می‌شود. پیش‌فرض‌ها (`900` و `300`) سازگارند و `.env` قدیمی بدون تغییر کار می‌کند.

تنظیمات:

```text
FORECAST_JOB_TIMEOUT_SECONDS=900
FORECAST_SWEEPER_ENABLED=true
```

در تست‌های DB مقدار `FORECAST_SWEEPER_ENABLED=false` است تا interval واقعی خاموش بماند و `sweepOnce(now)` مستقیماً با clock قابل کنترل صدا زده شود. `make test-api-auth` حالا `jobs-timeout.e2e-spec.ts` را هم اجرا می‌کند.

## ۲۰. وب (T40–T46)

پیش‌نیاز: Node.js 22 یا بالاتر و npm. Web یک اپ مستقل در `apps/web` است و `package.json`/`package-lock.json` جدا دارد؛ هیچ workspace در ریشه ساخته نشده است.

```bash
npm --prefix apps/web install
npm --prefix apps/web run dev
```

در حالت توسعه، Next روی `http://localhost:3000` بالا می‌آید و مسیرهای `/api/*` را به API پروکسی می‌کند تا cookie و same-origin حفظ شود. API باید روی `http://localhost:3001` باشد. اگر API جای دیگری اجرا می‌شود:

```bash
API_PROXY_TARGET=http://127.0.0.1:3101 npm --prefix apps/web run dev
```

دستورهای کیفیت:

```bash
npm --prefix apps/web run lint
npm --prefix apps/web run typecheck
npm --prefix apps/web run test
npm --prefix apps/web run build
npm --prefix apps/web run verify
make test-web
```

`verify` همان `lint`، `typecheck`، `test` و `build` را به‌صورت fail-fast و با همان تنظیمات سخت‌گیرانه اجرا می‌کند. `make test-web` علاوه بر `verify`، وجود خروجی standalone در `apps/web/.next/standalone/server.js` را هم بررسی می‌کند؛ اگر build استاندارد ساخته نشده باشد، target شکست می‌خورد. `make test-all` هم شامل `test-web` است.

`next build` با `output: "standalone"` اجرا می‌شود. در production هیچ rewrite فعال نیست؛ nginx مسیر `/` را به web و `/api` را به API هدایت می‌کند. Docker در T50 و nginx/SSL در T51 اضافه شدند (بخش ۲۲).

تست `apps/web/src/lib/contract-fixture.test.ts` fixture واقعی `contracts/v1/fixtures/forecast-result.valid.json` را با typeهای `ForecastResult` هم‌راستا نگه می‌دارد. این تست از `satisfies` روی شکل widened‌شده JSON استفاده می‌کند تا تغییر نام یا حذف فیلد required در `ForecastResult` باعث شکست `typecheck` شود؛ علاوه بر آن enumهای کلیدی fixture را در runtime بررسی می‌کند. همین تست یک نتیجه‌ی حداقلِ معتبر (بدون آرایه‌های `chart`/`strategy` و با بلوک‌های `null`) را هم در سطح تایپ پوشش می‌دهد و رندر آن در تست‌های `forecast-result-view` و `chart-data` بررسی می‌شود.

قواعد session:

- access token فقط در حافظه نگه داشته می‌شود و با refresh صفحه از بین می‌رود.
- refresh token در cookie با `HttpOnly` و `SameSite=Strict` از API می‌آید و کد فرانت به آن دسترسی ندارد.
- هیچ `localStorage`، `sessionStorage` یا cookie جاوااسکریپتی برای token استفاده نمی‌شود.
- `apiFetch` روی پاسخ 401 فقط یک بار refresh (single-flight) و یک بار retry انجام می‌دهد.

فرم‌های `login` و `register` در T41 پیاده شده‌اند: اعتبارسنجی سمت کلاینت، حالت loading، جلوگیری از ارسال دوباره، پیام‌های فارسی خطا و `router.replace("/dashboard")` بعد از ورود یا ثبت‌نام موفق. اگر `register` بدون نشست برگردد (`REQUIRE_VERIFIED_EMAIL=true`)، فرم به `/verify-email?sent=1&email=...` می‌رود که پیام «ایمیل را تأیید کنید» و لینک ورود/بازگشت به ثبت‌نام را نشان می‌دهد. متن‌های فرم در `apps/web/src/lib/messages.ts` و متن‌های صفحه تأیید ایمیل در `apps/web/src/lib/profile-messages.ts` نگه‌داری می‌شوند؛ خطای 401 برای ورود ناموفق، 409 برای ایمیل تکراری، 400 برای درخواست نامعتبر و خطای شبکه/ timeout پیام فارسی و غیرفنی دارند و متن خام پاسخ API نمایش داده نمی‌شود. دکمه اصلی صفحه تأیید ایمیل با وضعیت نشست هماهنگ است: کاربر واردشده به `/profile/security` و کاربر مهمان به `/login` همراه با پیام راهنمای ورود هدایت می‌شود.

داشبورد در T42 پیاده شده است: هنگام mount مسیرهای `/me/usage` و `/forecast?limit=20` را موازی با `apiFetch` می‌خواند، مصرف daily/monthly/concurrent و jobهای اخیر را نشان می‌دهد و برای jobهای `QUEUED`/`RUNNING` هر ۳ ثانیه هر دو endpoint را دوباره می‌گیرد. polling با `setTimeout` بازگشتی است، با `AbortController` در unmount متوقف می‌شود و پس از terminal شدن همه jobها یا خطای refresh دیگر ادامه پیدا نمی‌کند. حالت‌های loading، empty، خطای فارسی و «تلاش دوباره» پوشش داده شده‌اند.

فرم ساخت پیش‌بینی در `/forecast/new` (T43) پیاده شده است؛ `maxCandles` از `/api/me/usage` خوانده و در فرم اعمال می‌شود و پس از `POST /api/forecast` با پاسخ موفق به `/forecast/:jobId` هدایت می‌شود. سلکت «سشن بازار» (`utc`/`new_york`/`japan`/`california`/`england`/`london`) با پیش‌فرض `utc` — همان پیش‌فرض API — مقدار `session` را در بدنه‌ی `POST /api/forecast` می‌فرستد؛ اگر کاربر آن را تغییر ندهد، سشن مؤثر همان `utc` قبلی است.

صفحه نتیجه `/forecast/[jobId]` در T44 پیاده شده است. این صفحه `GET /api/forecast/:jobId` را با `apiFetch` می‌خواند و برای jobهای `QUEUED`/`RUNNING` با `setTimeout` بازگشتی polling می‌کند. تأخیرها به ترتیب `1500 → 2250 → 3375 → 5000ms` هستند و بعد از آن روی سقف `5000ms` ثابت می‌مانند. سقف انتظار کلاینت `960` ثانیه است (پیش‌فرض ۹۰۰ ثانیه‌ی `FORECAST_JOB_TIMEOUT_SECONDS` + ۶۰ ثانیه margin)؛ در این سقف وضعیت timeout/still-running مستقل از پاسخ درخواست ثبت می‌شود و اگر درخواستی در جریان نباشد یک درخواست نهایی هم انجام می‌شود. اگر job هنوز `QUEUED`/`RUNNING` باشد پیام غیرمخرب «هنوز در حال پردازش است» با «تلاش دوباره» نمایش داده می‌شود. خطاهای گذرا (`NETWORK_ERROR`، `REQUEST_TIMEOUT`، `429` و `5xx`) تا ۵ بار متوالی با همان backoff دوباره تلاش می‌شوند و بعد از آن خطای بارگذاری با «تلاش دوباره» می‌آید؛ polling با `DONE`/`FAILED`/`EXPIRED`، خطای `404`، خطاهای غیرگذرا، پنج خطای گذرای متوالی یا رسیدن به سقف انتظار متوقف می‌شود. در unmount تایمرها پاک و request جاری abort می‌شود و fetch جدید تا پایان fetch قبلی شروع نمی‌شود. `durationMs` نتیجه هم از سمت worker شامل زمان دریافت داده و محاسبه است.

چارت نتیجه از `lightweight-charts@5.3.0` (نسخه exact) استفاده می‌کند. این چارت با dynamic import و `ssr: false` داخل یک Client Component بارگذاری می‌شود، پس در SSR و build سمت سرور اجرا نمی‌شود. کندل‌ها و اندیکاتورهای `ema12`/`ema26`/`bbUpper`/`bbLower` از `result.series` به داده چارت map می‌شوند و price lineهای ورود، حد ضرر و اهداف سود با `LineStyle.Dashed` رسم می‌شوند. چارت با `autoSize` نسبت به resize واکنش می‌دهد و در cleanup با `chart.remove()` آزاد می‌شود.

صفحه `/plans` در T45 پیاده شد و در T70 برای پرداخت گسترش یافت. این صفحه هنگام mount سه endpoint `GET /api/plans`، `GET /api/me` و `GET /api/me/usage` را موازی با `apiFetch` می‌خواند، پلن فعلی را با badge «پلن فعال» و دوره اشتراک نشان می‌دهد و مصرف فعلی را با همان `UsageMeter` داشبورد نمایش می‌دهد. پلن `free` با `POST /api/subscriptions` فعال می‌شود؛ برای پلن پرداختی دکمه «خرید و پرداخت» یک checkout در `/api/payments/checkout` می‌سازد و مرورگر را به `redirectUrl` زرین‌پال می‌فرستد. بعد از callback، API پلن را فعال می‌کند و مرورگر را به `/plans?payment=success&ref=...` برمی‌گرداند؛ پیام موفقیت/لغو/شکست از query string خوانده می‌شود. قیمت‌ها با `priceToman` و برچسب «تومان» نمایش داده می‌شوند. اگر refresh مصرف بعد از فعال‌سازی free خطا بدهد، پیام موفقیت حفظ می‌شود و فقط یک خطای غیرمسدودکننده نمایش داده می‌شود.

پس از T45 هیچ صفحه placeholder در MVP وب باقی نمانده است. T46 gate کیفیت فرانت را تکمیل کرد. T50 کل stack Docker را اضافه کرد. T51 ورودی بیرونی nginx/SSL و routing را اضافه کرد (بخش ۲۲). مرحله بعد T52 (E2E) است.

## ۲۱. Docker و Compose (T50)

از T50 کل stack محلی با Compose بالا می‌آید: `postgres`، `redis`، `api`، `web`، `worker` و سرویس یک‌بارمصرف `migrate`. فایل اصلی `infra/compose.yml` است و build context همه‌ی imageهای app ریشه‌ی repo است؛ به همین دلیل `.dockerignore` دیگر کل `apps` را ignore نمی‌کند و فقط `node_modules`، `dist`، `.next` و خروجی‌های تست میزبان را کنار می‌گذارد.

### build و اجرا

```bash
make build
make migrate
make up
```

- `make build` چهار image را می‌سازد: `signalo-api:local` (runtime باریک)، `signalo-api-tools:local` (ابزارهای migrate/seed و اسکریپت‌های ts-node)، `signalo-web:local` و `signalo-worker:local`.
- `make migrate` اول imageهای API و tools را build می‌کند (از #30 سرویس `migrate` از stage `tools` در `infra/docker/api.Dockerfile` استفاده می‌کند، نه از runtime باریک) و بعد `prisma migrate deploy` و `prisma db execute --file prisma/seed.sql` را در سرویس `migrate` اجرا می‌کند.
- `make up` ابتدا `make certs` و سپس `make migrate` را اجرا می‌کند و بعد `api`، `web`، `worker` و `nginx` را بالا می‌آورد و تا healthy شدن همه صبر می‌کند. سرویس `migrate` ابزار owner-side است: با `DIRECT_URL` (owner) ابتدا نقش runtime کم‌مجوز را bootstrap می‌کند (`apps/api/prisma/bootstrap-runtime-role.sql`، زنجیره‌شده در اول `prisma:migrate:deploy`)، بعد migration و seed را اجرا می‌کند؛ API فقط با `DATABASE_URL` نقش runtime بالا می‌آید و هرگز `DIRECT_URL` نمی‌گیرد. اجرای دوباره‌ی `make migrate` یا `make up` امن است؛ certهای معتبر موجود دست‌نخورده می‌مانند (cert منقضی یا نزدیک‌به‌انقضا خودکار بازسازی می‌شود)، migrationها فقط یک بار اعمال می‌شوند و seed با `ON CONFLICT DO UPDATE` دوباره‌نویسی می‌شود، پس duplicate نمی‌سازد.
- `make up-data` فقط `postgres` و `redis` را بالا می‌آورد و برای توسعه‌ی host-side (اجرای API/web با hot reload روی میزبان) یا تست‌های DB است. `make up` کل stack را بالا می‌آورد و برای دمو/بررسی end-to-end استفاده می‌شود.

اگر Docker daemon روی میزبان اجازه‌ی egress از bridge پیش‌فرض build را نمی‌دهد (مثلاً firewall سخت‌گیرانه)، build را با `COMPOSE_BUILD_NETWORK=host` و `DOCKER_BUILDKIT=0` اجرا کنید. این override فقط برای build است و روی شبکه‌ی runtime سرویس‌ها اثری ندارد. اگر `COMPOSE_BUILD_NETWORK=host` در `infra/.env` ثبت شده باشد، برای `make build`/`make migrate`/`make up` هم باید builder کلاسیک را صریح انتخاب کنید؛ مثلاً `DOCKER_BUILDKIT=0 make up`.

وضعیت، لاگ و توقف:

```bash
make ps
make logs SERVICE=api
make logs SERVICE=web
make logs SERVICE=worker
make down
make down-clean   # هشدار: volumeهای Postgres/Redis را پاک می‌کند
```

لاگ سرویس‌ها با `json-file` و rotation (`max-size=10m`، `max-file=3`) تنظیم شده است. `make down` داده‌ها را حفظ می‌کند؛ `make down-clean` فقط برای پاک‌سازی آگاهانه‌ی داده‌ی محلی است.

### دسترسی شبکه و portها

هیچ‌کدام از `api`، `web`، `worker`، `postgres` و `redis` هیچ published port ندارند؛ `docker compose port <service> <port>` باید خروجی خالی بدهد. تنها nginx پورت‌های 80/443 را منتشر می‌کند (بخش ۲۲). شبکه‌ها:

- `backend-net`: `postgres`، `redis`، `worker`، `migrate` و `api`.
- `frontend-net`: `web`، `api` و `nginx`. nginx عمداً فقط روی این شبکه است تا به backend-net دسترسی نداشته باشد.
- `worker` فقط روی `backend-net` است و هیچ وابستگی یا استفاده‌ای از Postgres ندارد؛ قرارداد آن با API فقط Redis Streams است.

برای بررسی از داخل شبکه (بدون باز کردن port روی میزبان):

```bash
docker compose --env-file infra/.env -f infra/compose.yml exec -T api \
  node -e "fetch('http://127.0.0.1:3001/api/health/ready').then(r=>r.text().then(t=>{console.log(r.status,t);process.exit(r.ok?0:1)}))"
docker compose --env-file infra/.env -f infra/compose.yml exec -T web \
  node -e "fetch('http://127.0.0.1:3000/login').then(r=>{console.log(r.status);process.exit(r.ok?0:1)})"
docker compose --env-file infra/.env -f infra/compose.yml exec -T worker \
  python -m signalo.saas.healthcheck
```

### worker و filesystem

worker با `read_only: true`، `tmpfs: /tmp` و `no-new-privileges` اجرا می‌شود. این سرویس هیچ فایل نتیجه‌ای روی دیسک نمی‌نویسد؛ نتیجه را به‌صورت JSON در Redis Stream می‌نویسد. به همین دلیل اجرای آن با root filesystem خواندنی تست شده است. healthcheck worker بر اساس heartbeat اخیر در Redis است و به port یا HTTP نیاز ندارد؛ `docker compose ps` باید `worker` را با وضعیت `healthy` نشان دهد.

### fixture mode برای اجرای آفلاین

پیش‌فرض `FORECAST_DATA_MODE=live` است و worker داده را از منبع بازار می‌گیرد. برای یک job قطعی و بدون شبکه، `FORECAST_DATA_MODE=fixture` و مسیر `FORECAST_FIXTURE_CSV` را ست کنید و `data/samples` را به‌صورت read-only داخل worker bind mount کنید؛ image عمداً `data/samples` را کپی نمی‌کند. این override فقط برای تست محلی است و نباید commit شود:

```yaml
# infra/compose.override.yml (موقت، commit نشود)
services:
  worker:
    environment:
      FORECAST_DATA_MODE: fixture
      FORECAST_NEWS_MODE: off
      FORECAST_FIXTURE_CSV: /app/data/samples/crypto_data.csv
    volumes:
      - ../data/samples:/app/data/samples:ro
```

بعد از تست، فایل override را حذف کنید و `make up` را دوباره اجرا کنید تا worker به حالت live برگردد. هیچ fixture یا secret جدیدی در image یا repo ذخیره نمی‌شود.

### پروکسی خروجی برای داده بازار (شبکه‌های محدود)

اگر containerها به Binance/Wallex/Nobitex/Yahoo دسترسی مستقیم ندارند (تحریم، DNS داخلی یا firewall)، در `infra/.env` پروکسی HTTP خروجی را ست کنید:

```bash
HTTP_PROXY=http://proxy.example:3128
HTTPS_PROXY=http://proxy.example:3128
NO_PROXY=localhost,127.0.0.1,postgres,redis,api,web,nginx
```

کتابخانه‌ی `requests` در worker این متغیرها را خودکار می‌خواند. بعد از تغییر، worker را recreate کنید:

```bash
docker compose --env-file infra/.env -f infra/compose.yml up -d --force-recreate worker
```

برای اطمینان از egress داخل container (نه فقط میزبان):

```bash
docker compose --env-file infra/.env -f infra/compose.yml exec -T worker \
  python -c "import requests; print(requests.get('https://api.binance.com/api/v3/ping', timeout=10).status_code)"
```

اگر پروکسی احراز هویت دارد، آن را داخل URL بگذارید و مقدار واقعی را commit نکنید. بدون پروکسی، خطای `DATA_UNAVAILABLE` یعنی هیچ‌یک از منابع کندل (Binance، Wallex، Nobitex) از داخل worker در دسترس نبوده است. مسیر استراتژی‌ها همیشه از کندل spot استفاده می‌کند و futures/leverage در worker غیرفعال است.

### محیط و secretها

از issue #13 هیچ سرویسی کل `infra/.env` را با `env_file` نمی‌گیرد. همان یک فایل فقط منبع interpolation کامپوز است (با `--env-file infra/.env`) و هر سرویس دقیقاً allowlist خودش را زیر `environment:` در `infra/compose.yml` دریافت می‌کند: ‏`api` کلیدهای `apps/api/src/config/env.validation.ts` به‌علاوه‌ی `CONTRACTS_DIR`/`STRATEGY_CATALOG_PATH` (ازجمله `DATABASE_URL`، `REDIS_URL`، `JWT_ACCESS_SECRET` و SMTP/Zarinpal — API تنها مصرف‌کننده‌ی SMTP است و هرگز `LLM_*` نمی‌گیرد)؛ ‏`worker` کلیدهای `src/signalo/saas/settings.py` به‌علاوه‌ی `LLM_*`، ‏`WALLEX_CANDLE_URL`/`NOBITEX_CANDLE_URL` و پروکسی‌های بزرگ (`HTTP_PROXY`/`HTTPS_PROXY`/`NO_PROXY`) و هرگز `DATABASE_URL`/`JWT_*`/`SMTP_*` نمی‌گیرد؛ ‏`migrate` ابزار owner-side یک‌بارمصرف است و از #21 عمداً `DATABASE_URL` (نقش runtime، فقط برای resolve شدن env در schema) + ‏`DIRECT_URL` (owner، اتصال واقعی migrate/seed/bootstrap) + ‏`RUNTIME_DB_*` می‌گیرد؛ هیچ secret مربوط به JWT/SMTP/Zarinpal/LLM وارد آن نمی‌شود. API برعکس هرگز `DIRECT_URL` و `RUNTIME_DB_PASSWORD` نمی‌گیرد — فقط `DATABASE_URL` نقش runtime را دارد. کلیدهای صرفاً interpolation/host-side (پورت‌های هاست، `POSTGRES_PASSWORD`/`REDIS_PASSWORD` برای خود postgres/redis، ‏`*_TEST_*` و E2E/loopback) وارد کانتینرهای api/worker/migrate نمی‌شوند. کلید اختیاری `REDIS_MAXMEMORY` (issue #28، پیش‌فرض `512mb` در `infra/.env.example`) هم از همین جنس است ولی حتی داخل کانتینر redis هم به‌صورت env تزریق نمی‌شود: فقط در آرگومان `--maxmemory` دستور redis در `compose.yml` interpolate می‌شود و یک مقدار sizing غیرsecret است؛ سقف حافظه‌ی کانتینرها و `cap_drop` همه‌ی سرویس‌های long-running هم از #28 در فایل پایه می‌آید و در overlayهای staging/test/e2e به ارث می‌رسد (جدول و پیش‌فرض میزبان: بخش ۲۱ راهنمای عملیات). `POSTGRES_PASSWORD` و `REDIS_PASSWORD` خام هم به api/worker داده نمی‌شوند چون داخل `DATABASE_URL`/`REDIS_URL` هستند. یک `infra/.env` قدیمی که کلید اختیاری جدیدی ندارد بدون هیچ قدم دستی روی سرور بوت می‌شود: پیش‌فرض هر `${VAR:-...}` در compose همان پیش‌فرض خود کد است. استثنای #21: کلیدهای اجباری جدید (`DIRECT_URL` و `RUNTIME_DB_PASSWORD`) پیش‌فرض امن ندارند، پس اولین `make` یا deploy روی env قدیمی آن‌ها را خودکار append/بازنویسی می‌کند (`check-env` ← `scripts/ensure-runtime-db-env.sh`؛ روی سرور قبل از اعتبارسنجی compose در `deploy-staging.sh`) و bootstrap نقش runtime در مسیر migrate اجرا می‌شود — روی volume موجود هم اسکریپت‌های `docker-entrypoint-initdb.d` دوباره اجرا نمی‌شوند، پس این bootstrap تنها مسیر upgrade است. اجرای دستی `docker compose` روی env قدیمیِ هنوز-upgrade‌نشده با خطای «DIRECT_URL is required» fail-closed متوقف می‌شود. اگر متغیر runtime جدیدی به سرویس اضافه شد، باید یک خط به allowlist همان سرویس در `infra/compose.yml` اضافه شود وگرنه کانتینر آن را نمی‌بیند. هیچ secret به‌صورت build arg یا `ENV` داخل Dockerfile نوشته نشده است. سرویس `api` در Compose صریحاً `NODE_ENV=production` دارد تا حتی اگر `infra/.env` این مقدار را نداشته باشد، refresh cookie با پرچم `Secure` صادر شود و guardهای production فعال بمانند؛ overlay E2E این مقدار را به `test` تغییر می‌دهد. `CONTRACTS_DIR=/app/contracts/v1` فقط در Compose برای API ست می‌شود تا مسیر schemaهای `contracts/v1` به `process.cwd()` وابسته نباشد. `make config` با `config --quiet` فقط صحت فایل را بررسی می‌کند و مقادیر secret را چاپ نمی‌کند. از #30 دو image از API ساخته می‌شود: runtime باریک (`signalo-api:local`؛ فقط dependencyهای production + `dist` + `prisma/` + `contracts/v1` + کاتالوگ استراتژی) و image ابزارها (`signalo-api-tools:local`؛ dependency کامل، `src/`، `scripts/`، ts-node و Prisma CLI برای migrate/seed و دستورهای اپراتوری). image Web از خروجی standalone ساخته می‌شود و هیچ build-time dependency به API ندارد.

## ۲۲. nginx، TLS و routing (T51)

از T51 تنها ورودی بیرونی stack سرویس `nginx` روی پورت‌های `80` و `443` است. API، Web، Worker، Postgres و Redis هیچ published port ندارند و فقط از داخل شبکه‌های Compose در دسترس‌اند. nginx فقط روی `frontend-net` است و به `backend-net` وصل نیست؛ بنابراین به Postgres/Redis/Worker دسترسی شبکه‌ای ندارد.

### ساخت cert محلی

```bash
make certs
```

- یک cert خودامضا با RSA 2048، اعتبار ۳۶۵ روز، `CN=localhost` و SAN شامل `DNS:localhost` و `IP:127.0.0.1` در `infra/certs/fullchain.pem` و `infra/certs/privkey.pem` می‌سازد.
- `privkey.pem` با mode `600` و `fullchain.pem` با mode `644` ذخیره می‌شود؛ هیچ کلید یا secret چاپ نمی‌شود.
- اگر هر دو فایل از قبل وجود داشته باشند و cert حداقل ۳۰ روز دیگر اعتبار داشته باشد، اسکریپت آن‌ها را overwrite نمی‌کند و با پیام امن خارج می‌شود. اگر cert منقضی شده باشد یا کمتر از ۳۰ روز اعتبار داشته باشد (بررسی با `openssl x509 -checkend 2592000`)، با هشدار خودکار بازسازی می‌شود. برای بازسازی آگاهانه در هر زمان از `FORCE=1 make certs` استفاده کنید.
- `infra/certs/` در `.gitignore` است و cert هرگز commit نمی‌شود.
- `make up` خودش `make certs` را قبل از migrate اجرا می‌کند، پس روی checkout تازه نیازی به اجرای دستی آن نیست.

### بالا آوردن و آدرس‌ها

```bash
make up
make ps
```

- `https://localhost` و `https://127.0.0.1` هر دو به Web می‌رسند (صفحه لاگین).
- `https://localhost/healthz` پاسخ سبک nginx با متن `ok` می‌دهد و به هیچ upstream وابسته نیست.
- `https://localhost/api/health` و `https://localhost/api/health/ready` به API می‌رسند؛ prefix `/api` حفظ می‌شود.
- `http://localhost/...` با `301` به همان مسیر روی `https://` redirect می‌شود؛ روی HTTP هیچ upstream یا محتوای واقعی سرو نمی‌شود.
- مرورگر برای cert خودامضا هشدار می‌دهد. برای عبور از هشدار در محیط محلی، cert را در مرورگر/سیستم trust کنید یا در صفحه هشدار «Advanced → Proceed» را بزنید. این cert فقط برای توسعه محلی است.

### headerها، limit و timeout

nginx روی پاسخ‌های HTTPS این headerها را با `always` اضافه می‌کند: HSTS (`max-age=31536000; includeSubDomains`)، `X-Content-Type-Options: nosniff`، `X-Frame-Options: DENY`، `Referrer-Policy: strict-origin-when-cross-origin` و `Permissions-Policy` محدود به غیرفعال‌کردن camera/microphone/geolocation. این headerها روی `/`، `/api/` و `/healthz` اعمال می‌شوند. API هم با helmet headerهای خودش را می‌گذارد و nginx نسخه‌های تکراری HSTS/nosniff/XFO/Referrer را حذف می‌کند تا منبع نهایی یکتا باشد؛ پاسخ‌های API با `Cache-Control: no-store` برمی‌گردند.

- `client_max_body_size 64k` است؛ بدنه بزرگ‌تر از 64KB با `413` رد می‌شود.
- timeoutهای proxy: connect ۵ ثانیه، send ۳۰ ثانیه و read ۳۰ ثانیه برای API؛ read برای Web یک ساعت است تا اتصال‌های طولانی و HMR قطع نشوند.
- `Upgrade`/`Connection` برای WebSocket و HMR به upstream منتقل می‌شوند.
- `server_tokens off` است و هدر `Server` نسخه nginx را افشا نمی‌کند.

### بررسی‌های سریع

```bash
curl -I http://localhost/
curl -k -I https://localhost/
curl -k https://localhost/healthz
curl -k https://localhost/api/health
curl -k https://localhost/api/health/ready
```

`curl -I http://localhost/` باید `301` با `Location: https://...` بدهد. برای بررسی headerهای امنیتی روی همه مسیرها:

```bash
for path in / /api/health /healthz; do
  echo "== $path"
  curl -k -sSI "https://localhost$path" | grep -Ei 'strict-transport-security|x-content-type-options|x-frame-options|referrer-policy|permissions-policy'
done
```

بررسی body limit و عدم expose:

```bash
head -c 65537 /dev/zero | curl -k -s -o /dev/null -w '%{http_code}\n' -X POST --data-binary @- https://localhost/api/health
docker compose --env-file infra/.env -f infra/compose.yml port api 3001
docker compose --env-file infra/.env -f infra/compose.yml port web 3000
```

انتظار: کد `413` برای بدنه بزرگ، و خروجی خالی برای port API/Web. در Compose v5 ممکن است برای portهای expose-only مقدار `:0` چاپ شود؛ معیار قطعی، خالی بودن `docker port <container>` و نبود `HostConfig.PortBindings` است. فقط nginx باید published port داشته باشد:

```bash
docker compose --env-file infra/.env -f infra/compose.yml ps --format 'table {{.Service}}\t{{.Ports}}'
```

### تغییر portها

اگر 80/443 روی میزبان اشغال است، در `infra/.env` مقدارها را عوض کنید:

```text
HTTP_PORT=8080
HTTPS_PORT=8443
```

سپس `make up` را دوباره اجرا کنید. آدرس مستقیم HTTPS با port جدید است (مثلاً `https://localhost:8443`)؛ nginx داخل کانتینر همیشه روی 80/443 گوش می‌دهد و فقط mapping میزبان عوض می‌شود. redirect HTTP طبق config به `https://$host$request_uri` (بدون port سفارشی) می‌رود؛ در این حالت مستقیماً آدرس HTTPS با port جدید را باز کنید.

### cert واقعی برای production

`make certs` فقط برای توسعه محلی است. برای production، cert معتبر (از CA سازمان یا ACME خارج از این stack) را با نام‌های زیر در `infra/certs` قرار دهید:

- `fullchain.pem` — زنجیره کامل cert شامل leaf و intermediate
- `privkey.pem` — کلید خصوصی متناظر با mode `600`

`infra/certs` به‌صورت read-only در `/etc/nginx/certs` مانت می‌شود. بعد از جایگزینی فایل‌ها nginx را restart کنید:

```bash
docker compose --env-file infra/.env -f infra/compose.yml restart nginx
```

certbot، renewal خودکار و OCSP stapling بخشی از T51 نیستند. cert واقعی و کلید آن هرگز نباید commit شوند.

## ۲۳. E2E با Playwright (T52)

T52 یک سناریوی واقعی مرورگر تا worker را روی یک stack موقت و disposable اجرا می‌کند: ثبت‌نام از UI، ساخت پیش‌بینی، polling تا وضعیت `انجام شد`، نمایش چارت و کارت‌های نتیجه، و بازگشت به داشبورد برای بررسی مصرف روزانه. تست‌ها فقط Chromium را پوشش می‌دهند.

### پیش‌نیاز

- Docker و Docker Compose v2 یا جدیدتر.
- Node.js 22 یا جدیدتر.
- نصب Chromium مربوط به Playwright (یک بار برای هر ماشین):

```bash
make e2e-install
```

این target فقط `npx playwright install chromium` را در `apps/web` اجرا می‌کند. browserها در cache خود Playwright خارج از repo ذخیره می‌شوند و commit نمی‌شوند. در CI/Linux ممکن است به `npx playwright install --with-deps chromium` نیاز باشد تا کتابخانه‌های سیستمی هم نصب شوند؛ این کار در T66 داخل CI انجام می‌شود.

### اجرا از clean state

```bash
make test-e2e
```

`make test-e2e` این مراحل را انجام می‌دهد:

1. `check-env` را اجرا می‌کند و وجود `infra/.env` را بررسی می‌کند.
2. رمزهای seed‌شده‌ی E2E را برای همین اجرا تولید می‌کند (issue #29): اگر `E2E_ADMIN_PASSWORD`/`E2E_CUSTOMER_PASSWORD` از قبل در محیط export نشده باشند، هرکدام با `openssl rand -hex 24` ساخته می‌شوند؛ هر دو مقدار در یک فایل env موقت gitignored با نام `infra/.env.e2e.XXXXXX` (حالت 600، الگوی `.env.*` در `.gitignore`) نوشته و برای Compose و Playwright export می‌شوند. مقدارها هرگز چاپ نمی‌شوند. اگر هر دو متغیر را از قبل export کرده باشید همان‌ها استفاده می‌شوند (باز هم در همان فایل موقت نوشته و بعد حذف می‌شوند).
3. اجرای قبلی همان project را با `down -v --remove-orphans` پاک می‌کند.
4. imageهای `api`، `web` و `worker` را build می‌کند.
5. migration و seed را در سرویس یک‌بارمصرف `migrate` روی دیتابیس disposable اجرا می‌کند.
6. فقط `postgres`، `redis`، `api`، `web`، `worker` و `nginx-e2e` را بالا می‌آورد و تا healthy شدن همه صبر می‌کند.
7. Playwright را با `E2E_BASE_URL=http://127.0.0.1:8080` و همان رمزهای تولیدشده اجرا می‌کند.
8. با `trap` روی `EXIT INT TERM` همه‌ی containerها، شبکه‌ها و volumeهای project و همچنین فایل env موقت مرحله‌ی ۲ را پاک می‌کند؛ این پاک‌سازی حتی وقتی Playwright شکست بخورد انجام می‌شود و exit code شکست mask نمی‌شود.

### جداسازی از محیط توسعه

- overlay در `infra/compose.e2e.yml` است و با project جداگانه‌ی `signalo-e2e` اجرا می‌شود.
- دیتابیس `signalo_e2e` است (`POSTGRES_E2E_DB`) و volumeهای `pgdata`/`redisdata` با prefix همان project ساخته می‌شوند. بنابراین داده و volumeهای stack توسعه‌ی `signalo` هرگز mount یا حذف نمی‌شوند.
- `signalo-e2e` بعد از پایان اجرا هیچ container، network یا volume باقی نمی‌گذارد.
- overlay هیچ پورت مستقیمی برای API/Web/Worker/Postgres/Redis باز نمی‌کند. تنها `nginx-e2e` پورت `8080` را منتشر می‌کند و آن هم فقط روی loopback: `127.0.0.1:${E2E_HTTP_PORT:-8080}:80` (issue #29، هم‌تراز با انضباط loopback در `compose.test.yml` و `compose.staging.yml`)؛ پس در `ss -tlnp` هنگام E2E فقط `127.0.0.1:8080` دیده می‌شود، نه `0.0.0.0`.
- سرویس `nginx` اصلی که TLS را روی 80/443 پایان می‌دهد در E2E بالا نمی‌آید؛ overlay برای آن پروفایل opt-in به نام `e2e-off` می‌گذارد (مانند overlay استیجینگ) تا حتی اجرای دستی بدون فهرست سرویس هم آن را start نکند. server block مربوط به E2E در `infra/nginx/conf.d/e2e.conf` فقط HTTP است و به cert یا secret نیاز ندارد.
- رمزهای ثابت در overlay نیستند: `E2E_ADMIN_PASSWORD` و `E2E_CUSTOMER_PASSWORD` در `compose.e2e.yml` با سینتکس `:?` الزامی‌اند و اگر ست نشده باشند interpolation/compose با پیام خطا fail-fast می‌شود. seed (`apps/api/scripts/seed-e2e-admin.ts`) و helperهای Playwright (`apps/web/e2e/helpers.ts`) هم بدون این envها با پیام مشخص متوقف می‌شوند؛ مسیر عادی و پشتیبانی‌شده همان `make test-e2e` است که رمزها را per-run تولید می‌کند. اجرای مستقیم overlay یا Playwright روی stack دستی فقط وقتی کار می‌کند که همان مقادیری که stack با آن‌ها seed شده export شده باشند.

### fixture mode و عدم شبکه‌ی خارجی

worker در این overlay با این تنظیمات اجرا می‌شود:

```text
FORECAST_DATA_MODE=fixture
FORECAST_NEWS_MODE=off
FORECAST_FIXTURE_CSV=/app/data/samples/crypto_data.csv
FORECAST_LOG_LEVEL=INFO
```

`data/samples` به‌صورت read-only داخل worker mount می‌شود و job از فایل `crypto_data.csv` ساخته می‌شود؛ درخواست خبری هم انجام نمی‌شود. به این ترتیب runtime به شبکه‌ی خارجی وابسته نیست. `read_only: true`، `tmpfs: /tmp` و `no-new-privileges` worker هم مانند T50 حفظ شده‌اند.

### تست‌ها

- `apps/web/e2e/auth.spec.ts`: redirect کاربر ناشناس به `/login` و ثبت‌نام تا داشبورد/مصرف.
- `apps/web/e2e/forecast.spec.ts`: ثبت‌نام، ساخت پیش‌بینی با مقادیر پیش‌فرض، انتظار برای `انجام شد`، بررسی headingهای قیمت/سیگنال/ریسک/سطوح/مدل‌ها/هشدارها، چارت با `role="img"`، `<details>` داده خام JSON، و progressbar مصرف روزانه؛ و بررسی حالت not found برای UUID ناشناس.
- assertionها از role/label/text و `messages` استفاده می‌کنند؛ برای انتظار نتیجه هیچ `waitForTimeout` ثابتی وجود ندارد و خود UI polling را انجام می‌دهد. هر تست context جدا و ایمیل یکتا با timestamp/random دارد.

### اجرای یک تست خاص

stack را با `make test-e2e` یا دستی بالا بیاورید و بعد:

```bash
cd apps/web
E2E_BASE_URL=http://127.0.0.1:8080 npx playwright test e2e/auth.spec.ts --headed
```

برای اجرای فقط Chromium و بدون headed، `--project=chromium` را هم می‌توانید اضافه کنید. `playwright.config.ts` در ریشه‌ی `apps/web` است و `testDir` آن `./e2e` است؛ Vitest فقط `src/**/*.test.{ts,tsx}` را اجرا می‌کند، پس specهای E2E وارد `make test-web` نمی‌شوند. توجه: اجرای مستقیم Playwright نیازمند export بودن `E2E_ADMIN_PASSWORD` و `E2E_CUSTOMER_PASSWORD` با همان مقادیری است که stack جاری با آن‌ها seed شده (رمزهای per-run `make test-e2e` بعد از پایان اجرا حذف می‌شوند)؛ بدون آن‌ها `helpers.ts` بلافاصله با پیام راهنما fail-fast می‌کند.

### artifactها و retry

- گزارش HTML: `apps/web/playwright-report`.
- trace/video/screenshot و خروجی خام: `apps/web/test-results`.
- `trace`، `screenshot` و `video` فقط در شکست نگه داشته می‌شوند (`retain-on-failure`/`only-on-failure`).
- `retries=1` فقط وقتی `CI` ست باشد فعال است؛ اجرای محلی بدون retry است تا flake پنهان نشود.

### تغییر پورت

اگر 8080 روی میزبان اشغال است:

```bash
make test-e2e E2E_HTTP_PORT=8081
```

مقدار پیش‌فرض `E2E_HTTP_PORT` و `POSTGRES_E2E_DB` در `infra/.env.example` مستند شده است و مقدار حساسی نیست.

MVP در T53 پذیرفته شد. T60 کلید API برای مصرف‌کننده‌های خارجی اضافه کرد (بخش ۲۴). T61 rate limit پایه را اضافه کرد (بخش ۲۵). گزارش نهایی: [`../reports/SAAS_LAYER_REPORT_FA.md`](../reports/SAAS_LAYER_REPORT_FA.md).

## ۲۴. API Key (T60)

هر کاربر می‌تواند از داخل API کلید بسازد، فهرست کند و revoke کند. UI مدیریت کلید بخشی از T60 نیست.

### فرمت و ذخیره‌سازی

```text
sgk_<prefix>_<secret>
```

- `prefix` از ۸ بایت تصادفی و به‌صورت ۱۶ کاراکتر hex ساخته می‌شود و عمومی است.
- `secret` از ۳۲ بایت تصادفی و به‌صورت ۶۴ کاراکتر hex ساخته می‌شود.
- regex دقیق: `^sgk_([a-f0-9]{16})_([a-f0-9]{64})$`.
- در جدول `api_keys` فقط `prefix` و `secretHash` (SHA-256 hex از secret) ذخیره می‌شود؛ خود key یا secret هرگز در دیتابیس نوشته نمی‌شود.
- مقدار کامل `key` فقط یک‌بار در پاسخ `POST /api/api-keys` برمی‌گردد. اگر آن را از دست بدهید باید key جدید بسازید.
- `GET /api/api-keys` هم keyهای فعال و هم revoked را برمی‌گرداند، اما هیچ‌وقت `key`، `secret` یا `secretHash` را نشان نمی‌دهد. پاسخ صفحه‌بندی‌شده است (`limit` پیش‌فرض ۵۰، حداکثر ۲۰۰) و `{ apiKeys, nextCursor }` برمی‌گرداند.
- هر کاربر حداکثر ۱۰۰ کلید API (شامل revoked) می‌تواند داشته باشد؛ درخواست بعد از آن `409 API_KEY_LIMIT_REACHED` است.

### ساخت، فهرست و revoke

```bash
curl -X POST http://127.0.0.1:3001/api/api-keys \
  -H "Authorization: Bearer $ACCESS_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"name":"cli"}'
```

پاسخ `201`:

```json
{
  "apiKey": {
    "id": "uuid",
    "name": "cli",
    "prefix": "a1b2c3d4e5f60718",
    "key": "sgk_a1b2c3d4e5f60718_<64 hex>",
    "createdAt": "2026-11-16T10:00:00.000Z"
  }
}
```

```bash
curl -H "Authorization: Bearer $ACCESS_TOKEN" \
  http://127.0.0.1:3001/api/api-keys

curl -X DELETE -H "Authorization: Bearer $ACCESS_TOKEN" \
  http://127.0.0.1:3001/api/api-keys/$API_KEY_ID
```

- `POST`، `GET` و `DELETE` نیاز به authentication دارند و **فقط با JWT (Bearer)** کار می‌کنند. درخواست مدیریت key با `X-API-Key` با `403 FORBIDDEN` رد می‌شود تا یک key لو رفته نتواند key جدید بسازد یا keyها را revoke کند و بعد از revoke زنده بماند.
- `DELETE` برای key خود کاربر `204` می‌دهد؛ revoke دوباره همان key هم `204` است (idempotent).
- key کاربر دیگر یا UUID ناموجود `404 NOT_FOUND` می‌دهد، نه `403`، تا وجود key کاربران دیگر افشا نشود.
- `lastUsedAt` بعد از هر احراز هویت موفق با key به‌روز می‌شود؛ خطای این update باعث شکست احراز هویت نمی‌شود.

### استفاده در درخواست‌های محافظت‌شده

```bash
curl -H "X-API-Key: $SIGNALO_API_KEY" \
  http://127.0.0.1:3001/api/me/usage

curl -H "X-API-Key: $SIGNALO_API_KEY" \
  "http://127.0.0.1:3001/api/forecast?limit=20"
```

- هر route محافظت‌شده با JWT یا `X-API-Key` کار می‌کند، به‌جز routeهای مدیریت key (`/api/api-keys`) که عمداً JWT-only هستند؛ routeهای `@Public()` مثل `GET /api/plans` همچنان بدون هیچ headerی باز هستند.
- اگر هم `Authorization: Bearer` و هم `X-API-Key` فرستاده شود، پاسخ `401 UNAUTHORIZED` است تا از confused-deputy جلوگیری شود.
- key نامعتبر، malformed یا revoked → `401 UNAUTHORIZED` با پیام عمومی `authentication required`.
- key متعلق به کاربر دیگر برای revoke → `404 NOT_FOUND`.
- هیچ‌کدام از این پاسخ‌ها و لاگ‌های API مقدار key، secret یا hash را شامل نمی‌شوند.

> هشدار: key را در shell history، فایل log، متغیر دائمی shell یا repo ذخیره نکنید. برای production از secret manager استفاده کنید و key را در URL یا query string قرار ندهید؛ فقط header `X-API-Key` یا `Authorization` مجاز است.

rate limit پایه در T61 به‌صورت per-user (برای درخواست احراز هویت‌شده) اضافه شد و برای routeهای عمومی per-IP است؛ جزئیات در بخش ۲۵. rotation/expiry خودکار، scopes و UI مدیریت key هم خارج از محدوده T60 هستند.

## ۲۵. Rate limit (T61)

T61 یک rate limit سراسری با storage روی Redis اضافه می‌کند. این محدودیت برای کنترل abuse و brute-force است و نه authorization؛ هیچ route یا منبعی بر اساس آن باز/بسته نمی‌شود.

### سقف‌ها

| route | سقف | tracker |
|---|---|---|
| همه routeهای پیش‌فرض | ۱۲۰ درخواست در ۶۰ ثانیه | user یا IP |
| `POST /api/auth/login` | ۵ درخواست در ۶۰ ثانیه | IP |
| `POST /api/auth/register` | ۳ درخواست در ۶۰ ثانیه | IP |
| `POST /api/forecast` | ۱۰ درخواست در ۶۰ ثانیه | user |
| `GET /api/health` | بدون limit | — |
| `GET /api/health/ready` | ۶۰ درخواست در ۶۰ ثانیه | IP |

- پنجره و block duration هر دو ۶۰ ثانیه‌اند: بعد از عبور از سقف، پاسخ‌های بعدی تا پایان پنجرهٔ block با `429` رد می‌شوند.
- هر handler شمارندهٔ جدای خود را دارد؛ login و register و forecast همدیگر را مصرف نمی‌کنند.
- tracker برای درخواست احراز هویت‌شده (JWT یا `X-API-Key`) مقدار `user:<userId>` است و برای routeهای عمومی (`login`/`register`) مقدار `ip:<ip>`.
- tracker هرگز شامل API key، Bearer token، cookie یا header حساس نیست و در error body یا log نوشته نمی‌شود.
- برای IP از `X-Forwarded-For` (پشت nginx با `trust proxy = 1`) و سپس `req.ip` و در نهایت socket address استفاده می‌شود.

### headerها و خطای 429

روی پاسخ‌های عادی این headerها برمی‌گردند:

```text
X-RateLimit-Limit: 5
X-RateLimit-Remaining: 4
X-RateLimit-Reset: 60
```

- `X-RateLimit-Reset` تعداد ثانیه تا پایان پنجره است.
- روی پاسخ `429` علاوه بر headerهای بالا، `Retry-After` هم برمی‌گردد و `X-RateLimit-Remaining` صفر است.
- بدنهٔ خطا همان envelope فعلی است و tracker/IP/key در آن نیست:

```json
{
  "error": {
    "code": "RATE_LIMITED",
    "message": "too many requests",
    "requestId": "uuid"
  }
}
```

- `requestId` از middleware در body و header `x-request-id` باقی می‌ماند.
- `GET /api/health` (liveness) با `@SkipThrottle()` خارج شده است: نه headerهای rate limit می‌گیرد و نه تحت تأثیر burst قبلی همان IP قرار می‌گیرد.
- `GET /api/health/ready` (#68) سقف اختصاصی و سخاوتمندانه‌ی ۶۰ درخواست در ۶۰ ثانیه دارد. Compose هر ۱۰ ثانیه (۶ در دقیقه) probe می‌کند، پس ۱۰ برابر فضای اضافی برای probeهای دیگر و بررسی دستی باقی می‌ماند. نتیجه‌ی کاوش DB/Redis هم برای `HEALTH_READY_CACHE_TTL_MS` (پیش‌فرض ۵۰۰۰ میلی‌ثانیه؛ `0` خاموش می‌کند) cache می‌شود و درخواست‌های هم‌زمان داخل این پنجره یک promise مشترک را await می‌کنند (single-flight)، بنابراین burst به یک round trip برای هر وابستگی تبدیل می‌شود. فاصله‌ی ۱۰ ثانیه‌ای Compose از TTL ۵ ثانیه‌ای بزرگ‌تر است، پس هر probe همچنان وضعیت تازه می‌بیند. پاسخ عمومی فقط `{ "status": "ready" | "not_ready" }` است و جزئیات وابستگی‌ها را لو نمی‌دهد.

### Redis و تصمیم fail-open

storage از همان کلاینت مشترک `RedisService` استفاده می‌کند؛ کلاینت دوم ساخته نمی‌شود و `disconnectRequired` فعال نیست تا اتصال اصلی API بسته نشود.

اگر Redis در دسترس نباشد یا timeout بدهد، تصمیم **fail-open** است:

- request بلاک نمی‌شود و پاسخ `500` نمی‌گیرد.
- موقتاً محدودیت اعمال نمی‌شود تا قطعی Redis دسترسی کاربران را قطع نکند.
- فقط یک event امن log می‌شود: `rate_limit_storage_unavailable` همراه با `errorName`. هیچ key، tracker، IP، header یا secret در log نمی‌آید.

دلیل: rate limit یک کنترل abuse است، نه authorization؛ در قطعی Redis، از دست رفتن موقت محدودیت هزینهٔ کمتری از قطع سرویس برای همهٔ کاربران دارد. رفتار fail-open در `apps/api/src/modules/rate-limit/redis-throttler.storage.ts` و تست unit همان فایل پوشش داده شده است.

### `THROTTLE_ENABLED`

- پیش‌فرض `true` است و در `infra/.env.example` هم مستند شده است.
- در `NODE_ENV=production` مقدار `false` در startup رد می‌شود: `validateEnv` خطای `THROTTLE_ENABLED must not be false when NODE_ENV=production` می‌دهد (هم‌راستا با guardهای `BILLING_MODE=manual` و `MAIL_MODE=log`). سرویس api در Compose با `NODE_ENV=production` اجرا می‌شود و `THROTTLE_ENABLED` را از `infra/.env` می‌گیرد (پیش‌فرض `true` وقتی تنظیم نشده باشد)، بنابراین خاموش‌کردن throttle فقط در تست‌ها/E2E که `NODE_ENV` تست است مجاز است.
- فقط برای تست‌ها و E2E خاموش می‌شود: `apps/api/test/setup-env.ts` و `setup-auth-env.ts` مقدار `false` می‌گذارند و overlay `infra/compose.e2e.yml` برای سرویس API `THROTTLE_ENABLED=false` همراه `NODE_ENV=test` دارد.
- spec اختصاصی `apps/api/test/rate-limit.e2e-spec.ts` قبل از ساخت app مقدار را `true` می‌کند و burst/header/health را روی Postgres و Redis واقعی می‌سنجد.
- برای تست دستی با stack اصلی، مقدار `THROTTLE_ENABLED=true` را در `infra/.env` نگه دارید و API را restart کنید.

### محدودیت‌ها

- rate limit جای authorization را نمی‌گیرد.
- این محدودیت جای quota پلن را نمی‌گیرد؛ سهمیهٔ روزانه/ماهانه و هم‌زمانی در T24 (`modules/metering`) است.
- retry/backoff و DLQ replay در T62 و retention دیتابیس در T64 اضافه شدند و به T61 مربوط نیستند.

## ۲۶. Retry، DLQ و trim (T62)

T62 خطاهای گذرا را با backoff دوباره در صف می‌گذارد، ابزار replay برای DLQ اضافه می‌کند و stream نتیجه را فقط در شرایط امن trim می‌کند. این تسک job جدید نمی‌سازد و قرارداد wire v1 را تغییر نمی‌دهد.

### attempt و سیاست retry

- `attempt` صفر-based است. اولین اجرای هر job مقدار `0` دارد و در JobMessage v1 همان مقدار فرستاده می‌شود.
- `FORECAST_MAX_ATTEMPTS` سقف تعداد تلاش‌هاست؛ مقدار پیش‌فرض `3` یعنی attemptهای `0`، `1` و `2` مجازند.
- فقط وقتی خطای `ERROR` با `retryable=true` برسد و `attempt + 1 < FORECAST_MAX_ATTEMPTS` باشد، retry برنامه‌ریزی می‌شود.
- فرمول backoff:

```text
delay = min(FORECAST_RETRY_BASE_SECONDS * 2^(nextAttempt - 1), FORECAST_RETRY_MAX_SECONDS)
nextAttempt = attempt + 1
```

مثال با base=5 و max=300: خطای attempt=0 → ۵ ثانیه، attempt=1 → ۱۰ ثانیه، attempt=2 → ۲۰ ثانیه.

رفتار نتیجه:

- خطای retryable → همان job (بدون ساخت job جدید) به `QUEUED` برمی‌گردد، `attempt` یکی زیاد می‌شود، `nextAttemptAt` در آینده ست می‌شود، `publishedAt` و `startedAt` و `finishedAt` پاک می‌شوند و آخرین `errorCode`/`errorMessage`/`errorRetryable` برای diagnostics می‌ماند.
- خطای non-retryable، رسیدن به سقف attempt، یا `FORECAST_RETRY_ENABLED=false` → `FAILED` با جزئیات خطا؛ در همین حالت رزرو سهمیه (`usage_ledger`) آزاد می‌شود و retryهای میانی آن را نگه می‌دارند.
- نتیجه `OK` هم `nextAttemptAt` را پاک می‌کند.
- نتیجه مربوط به attempt قدیمی (مثلاً ERROR با attempt=0 بعد از اینکه job به attempt=1 رفته) ignore و ACK می‌شود و هیچ overwrite یا DLQ ناخواسته‌ای ندارد.
- `RUNNING` از attempt قدیمی هم job را از `QUEUED` به `RUNNING` نمی‌برد.
- ACK فقط بعد از commit موفق DB انجام می‌شود؛ خطای DB باعث ACK نمی‌شود.
- log فقط `jobId`، `attempt`، `nextAttemptAt` و `errorCode` دارد و payload یا secret چاپ نمی‌شود.

### outbox و `nextAttemptAt`

`JobPublisherSweeper` فقط jobهای `QUEUED` با `publishedAt=null` و `createdAt` قدیمی‌تر از grace را انتخاب می‌کند که یا `nextAttemptAt=null` دارند یا `nextAttemptAt` آن‌ها رسیده باشد. بنابراین retry زودتر از موعد publish نمی‌شود. بعد از publish موفق، `publishedAt` جدید ست و `nextAttemptAt=null` می‌شود. اگر Redis پایین باشد، job با `nextAttemptAt` گذشته در DB می‌ماند و sweep بعدی دوباره تلاش می‌کند.

### DLQ replay

`apps/api/scripts/requeue-dlq.ts` با `ts-node` داخل image API اجرا می‌شود. پیش‌فرض dry-run است و هیچ تغییری در Redis نمی‌دهد.

```bash
docker compose --env-file infra/.env -f infra/compose.yml exec -T api \
  npm run dlq:requeue -- --dry-run

docker compose --env-file infra/.env -f infra/compose.yml exec -T api \
  npm run dlq:requeue -- --apply --limit=100
```

- `--limit=<n>` حداکثر تعداد entry خوانده‌شده با `XRANGE` است (پیش‌فرض ۱۰۰، حداکثر ۱۰۰۰۰).
- Jobs-source بدون تغییر: فقط entryهای کامل `dlq.v1` که `sourceStream` آن‌ها برابر `FORECAST_JOBS_STREAM` باشد و `originalPayload` آن‌ها JSON معتبر با `schemaVersion="job.v1"` و `jobId` غیرخالی باشد به jobs stream replay می‌شوند.
- Results-source: entryهای `forecast:results` ساخته‌شده توسط API consumer وقتی replay می‌شوند که `originalPayload` آن‌ها با اعتبارسنجی `contracts/v1` ‏(`result-envelope` + `forecast-result`، همان validator consumer) معتبر باشد؛ در این صورت پیام به results stream ‏`XADD` می‌شود و consumer آن را idempotent پردازش می‌کند. payload نامعتبر/بدون validator با علت `invalid_result_payload`/`result_validation_unavailable` skip می‌شود و در DLQ می‌ماند (re-drive آن فقط DLQ دوباره می‌ساخت و job قابل‌استخراج قبلاً با `CONTRACT_ERROR` نهایی شده است).
- stream ناشناخته، JSON خراب و فیلدهای ناقص با reason امن skip می‌شوند.
- در حالت `--apply` ترتیب `XADD` روی stream مقصد ← ثبت audit ‏`DLQ_REPLAYED` ‏(`AdminAuditService`) ← ‏`XDEL` روی DLQ است؛ برای هر replay موفق یک ردیف audit نوشته می‌شود و اگر ثبت audit شکست بخورد entry در DLQ می‌ماند (`audit_failed`). apply به `DATABASE_URL` و اتصال دیتابیس قبل از هر تغییر stream نیاز دارد؛ هویت auditor از `DLQ_REPLAY_ACTOR_ID` (اختیاری) و `DLQ_REPLAY_ACTOR_EMAIL` (پیش‌فرض `dlq-replay@system.local`) می‌آید. dry-run هیچ تغییر Redis/DB و audit ندارد. اگر `XADD` خطا بدهد entry در DLQ می‌ماند.
- خروجی یک JSON خلاصه است: `event`, `mode`, `scanned`, `replayed`, `audited`, `skipped`, `failed` و لیست `entryId`/`reason` برای موارد skip/failed. هیچ payload، secret یا Redis URL چاپ نمی‌شود.
- replay در حالت عادی idempotent است: بعد از `XDEL` اجرای دوباره همان entry را نمی‌بیند. اگر بین `XADD`/`XDEL` پروسه crash کند، ممکن است پیام duplicate شود؛ worker با `jobId` و result consumer با attempt/status idempotent هستند و دوباره‌کاری مخرب ندارند.
- خطای اتصال یا خطای غیرمنتظره exit code غیرصفر می‌دهد و فقط `event=dlq_requeue_failed` و `errorName` را چاپ می‌کند.

### trim ایمن streamها

API مالک ACK روی `FORECAST_RESULTS_STREAM` است؛ بنابراین همین stream را trim می‌کند. `forecast:jobs` هرگز از سمت API trim نمی‌شود، چون ACK آن در worker است و trim می‌تواند پیام pending worker را از بین ببرد. از issue #32 خود worker با همین الگوریتم `forecast:jobs` را trim می‌کند و `forecast:dlq` هم سقف `MAXLEN ~` و alert دارد؛ سیاست کامل در بخش ۲۴ راهنمای عملیات (`SAAS_OPERATIONS_FA.md`) آمده است.

- بعد از هر ACK موفق یک counter داخلی زیاد می‌شود و فقط هر `FORECAST_RESULTS_TRIM_EVERY` پیام (پیش‌فرض ۱۰۰) یک بار شرط trim بررسی می‌شود.
- قبل از trim، `XPENDING` گرفته می‌شود؛ اگر هر pending وجود داشته باشد trim انجام نمی‌شود.
- سپس `XINFO GROUPS` خوانده می‌شود و `last-delivered-id` گروه `FORECAST_RESULTS_CONSUMER_GROUP` پیدا می‌شود. اگر ID پیام ACK‌شده از آن کوچک‌تر باشد، trim انجام نمی‌شود.
- IDها با parse عددی `ms-seq` و `BigInt` مقایسه می‌شوند، نه compare رشته‌ای.
- در حالت امن، `XTRIM <stream> MINID <next-id>` اجرا می‌شود که فقط entryهای قبل از ID بعدی را حذف می‌کند.
- خطای trim هرگز ACK یا پردازش پیام را fail نمی‌کند؛ فقط `stream_trim_failed` log می‌شود.
- `FORECAST_RESULTS_TRIM_ENABLED=false` کل trim را خاموش می‌کند.

### envهای جدید

```text
FORECAST_RETRY_ENABLED=true
FORECAST_MAX_ATTEMPTS=3
FORECAST_RETRY_BASE_SECONDS=5
FORECAST_RETRY_MAX_SECONDS=300
FORECAST_RESULTS_TRIM_ENABLED=true
FORECAST_RESULTS_TRIM_EVERY=100
FORECAST_JOBS_TRIM_ENABLED=true
FORECAST_JOBS_TRIM_EVERY=100
FORECAST_DLQ_MAXLEN=10000
FORECAST_DLQ_ALERT_AT=
```

- `FORECAST_MAX_ATTEMPTS` بین ۱ تا ۱۰ است.
- `FORECAST_RETRY_BASE_SECONDS` بین ۱ تا ۳۶۰۰ است.
- `FORECAST_RETRY_MAX_SECONDS` بین base و ۸۶۴۰۰ است؛ مقدار کمتر از base در startup رد می‌شود.
- اگر retry فعال و `FORECAST_MAX_ATTEMPTS>1` باشد، `FORECAST_JOB_TIMEOUT_SECONDS` باید بزرگ‌تر از `FORECAST_RETRY_MAX_SECONDS` باشد؛ در غیر این صورت startup رد می‌شود (پیش‌فرض‌ها `900` و `300` هستند).
- `FORECAST_RESULTS_TRIM_EVERY` و `FORECAST_JOBS_TRIM_EVERY` بین ۱ تا ۱۰۰۰۰ هستند.
- `FORECAST_DLQ_MAXLEN` بین ۱ تا ۱۰۰۰۰۰۰۰ است و `FORECAST_DLQ_ALERT_AT` (اختیاری) بین ۱ تا همان سقف؛ خالی یعنی ۸۰٪ سقف.
- در `apps/api/test/setup-env.ts` و `setup-auth-env.ts` مقدارهای تست صریح ست شده‌اند.

> هشدار: T62 فقط retry/backoff، DLQ replay و stream trim است. backup/restore در T63 (بخش ۲۷) و retention دیتابیس در T64 (بخش ۲۸) اضافه شدند.

## ۲۷. Backup و restore (T63)

backup منطقی Postgres با `pg_dump -Fc` و restore با `pg_restore` انجام می‌شود. Redis، `infra/.env` و cert جزو backup نیستند. dumpها در `backups/` (یا `BACKUP_DIR`) با mode `600` ذخیره می‌شوند و `/backups/` و `*.dump` در `.gitignore` هستند.

```bash
# backup دیتابیس اصلی
make backup

# backup دیتابیس تست (بدون دست‌زدن به داده‌ی اصلی)
BACKUP_DATABASE=signalo_test make backup

# restore روی دیتابیس disposable و از صفر
make restore-test BACKUP_FILE=backups/<file>.dump

# دیدن فایل‌ها و بررسی اعتبار dump
ls -lh backups/
docker compose --env-file infra/.env -f infra/compose.yml exec -T postgres \
  pg_restore --list < backups/<file>.dump | head
```

- `make backup` نام فایل را `signalo-YYYYmmddTHHMMSSZ.dump` می‌گذارد؛ برای دیتابیس غیر از `signalo` نام دیتابیس هم در filename می‌آید.
- `make restore-test` به‌صورت پیش‌فرض `signalo_restore_test` را با `--recreate --yes` می‌سازد و بعد از restore یک `SELECT 1` می‌زند. نام دیگر: `RESTORE_TEST_DB=signalo_restore_check make restore-test ...`.
- restore دیتابیس اصلی با `RESTORE_PRIMARY=1` و فقط بعد از توقف `api` و `worker` انجام می‌شود: `RESTORE_PRIMARY=1 ./scripts/db-restore.sh <dump> --target-db signalo --recreate --yes`.
- `scripts/db-backup.sh` و `scripts/db-restore.sh` هر دو `ENV_FILE` و `COMPOSE_FILE` را از env می‌پذیرند و secret را چاپ نمی‌کنند.

هشدار: dump شامل email، password hash و API key hash است و باید محدود و ترجیحاً رمزنگاری‌شده نگهداری شود. برای deploy، rollback، queue/DLQ، retry/timeout، rotate secret، scale worker و incident checklist به [`SAAS_OPERATIONS_FA.md`](SAAS_OPERATIONS_FA.md) مراجعه کنید.

## ۲۸. Retention دیتابیس (T64)

`JobsRetentionSweeper` روزانه UTC 03:00 فقط jobهای `DONE`/`FAILED`/`EXPIRED` قدیمی‌تر از `FORECAST_RETENTION_DAYS` را در batch حذف می‌کند. `forecast_results` با cascade پاک می‌شود، اما ردیف‌های `usage_ledger` مربوط به jobهای موفق می‌مانند و `job_id` آن‌ها `NULL` می‌شود؛ ردیف jobهای ناموفق پیش‌تر هنگام شکست نهایی آزاد شده است. jobهای `QUEUED`/`RUNNING` حذف نمی‌شوند.

```text
FORECAST_RETENTION_ENABLED=true
FORECAST_RETENTION_DAYS=30
FORECAST_RETENTION_BATCH_SIZE=500
FORECAST_RETENTION_MAX_BATCHES=20
```

- در `apps/api/test/setup-env.ts` و `setup-auth-env.ts` مقدار `FORECAST_RETENTION_ENABLED=false` است تا cron در تست‌های موجود اجرا نشود.
- `AuthRetentionSweeper` (issue #14) هم روزانه UTC 03:00 و با همان الگوی batch/flag اجرا می‌شود: ردیف‌های `auth_tokens` قدیمی‌تر از کات‌آف ثابت ۷ روزه‌ی `deleteStale()` (`expires_at`/`used_at`) و ردیف‌های `refresh_tokens` که revoke (یا اگر هرگز revoke نشده‌اند منقضی) شدنشان از `REFRESH_TOKEN_RETENTION_DAYS` گذشته باشد حذف می‌شوند؛ سشن فعال هرگز حذف نمی‌شود. پیش‌فرض grace ‏۳۰ روز است (= پیش‌فرض `REFRESH_TOKEN_TTL_DAYS`) تا با تشخیص reuse (issue #34) سازگار بماند. در `setup-env.ts` و `setup-auth-env.ts` مقدار `AUTH_RETENTION_ENABLED=false` است تا cron در تست‌ها اجرا نشود. تست‌های واحد در `auth-retention.sweeper.spec.ts` و `auth-token.service.spec.ts` هستند؛ جزئیات env و منطق grace در [`SAAS_OPERATIONS_FA.md`](SAAS_OPERATIONS_FA.md) بخش ۱۵ است.

```text
AUTH_RETENTION_ENABLED=true
AUTH_RETENTION_BATCH_SIZE=500
AUTH_RETENTION_MAX_BATCHES=20
REFRESH_TOKEN_RETENTION_DAYS=30
REFRESH_TOKEN_REUSE_GRACE_SECONDS=10
```
- `REFRESH_TOKEN_REUSE_GRACE_SECONDS` (issue #34) پنجره‌ی هم‌زمانی refresh است: replay توکن revoked شده داخل آن فقط `401` می‌گیرد، ولی بعد از آن کل خانواده‌ی session revoke می‌شود. تست‌های واحد در `auth.service.spec.ts` و سناریوی DB e2e در `auth.e2e-spec.ts` هستند؛ جزئیات در [`SAAS_OPERATIONS_FA.md`](SAAS_OPERATIONS_FA.md) بخش ۱۵.
- `PaymentsReconciliationSweeper` (issue #31، ماژول payments) با interval قابل تنظیم (`PAYMENTS_RECONCILE_INTERVAL_SECONDS`، پیش‌فرض ۳۰۰ ثانیه) پرداخت‌های `PAID` بدون `subscription_id` را با همان `activatePaidPayment` قفل‌دار دوباره فعال می‌کند؛ backoff نمایی in-memory، سقف batch در هر اجرا و لاگ با id پرداخت دارد. در `setup-env.ts` و `setup-auth-env.ts` مقدار `PAYMENTS_RECONCILE_ENABLED=false` است. جزئیات env، alerting و query بررسی در [`SAAS_OPERATIONS_FA.md`](SAAS_OPERATIONS_FA.md) بخش ۲۳.

```text
PAYMENTS_RECONCILE_ENABLED=true
PAYMENTS_RECONCILE_INTERVAL_SECONDS=300
PAYMENTS_RECONCILE_BATCH_SIZE=50
PAYMENTS_RECONCILE_MAX_BATCHES=4
PAYMENTS_RECONCILE_MIN_AGE_SECONDS=60
PAYMENTS_RECONCILE_RETRY_BASE_SECONDS=30
PAYMENTS_RECONCILE_RETRY_MAX_SECONDS=3600
PAYMENTS_RECONCILE_ALERT_AFTER_ATTEMPTS=5
```
- هیچ endpoint عمومی برای retention وجود ندارد. سناریوی e2e `apps/api/test/jobs-retention.e2e-spec.ts` مستقیماً `sweepOnce(now)` را صدا می‌زند و حذف/cascade/`SET NULL` را با Postgres واقعی بررسی می‌کند.
- migration `20261116180000_add_jobs_retention_index` یک index جزئی `jobs_retention_created_at_idx` برای scan مرتب retention اضافه می‌کند. جزئیات env، EXPLAIN و queryهای بررسی در [`SAAS_OPERATIONS_FA.md`](SAAS_OPERATIONS_FA.md) بخش ۱۵ است.

## ۲۹. OpenAPI و Swagger (T67)

OpenAPI پیش‌فرض خاموش است. برای دیدن آن در stack محلی:

```text
ENABLE_SWAGGER=true
```

را در `infra/.env` بگذارید و API را recreate کنید:

```bash
docker compose --env-file infra/.env -f infra/compose.yml up -d --force-recreate api
```

سپس:

```text
https://localhost/api/docs
https://localhost/api/docs-json
```

اگر API را مستقیم روی میزبان اجرا می‌کنید، همان مسیرها روی `http://127.0.0.1:3001` در دسترس‌اند. بعد از بررسی، مقدار را به `ENABLE_SWAGGER=false` برگردانید و `infra/.env` را commit نکنید.

- فقط `true` فعال می‌کند؛ `ENABLE_SWAGGER` در `validateEnv` با همان قواعد strict boolean بررسی می‌شود.
- در حالت false هیچ route docs ثبت نمی‌شود و هر دو مسیر `404` می‌دهند.
- `npm --prefix apps/api run test:e2e` حالا `app.e2e-spec.ts` و `openapi.e2e-spec.ts` را با mock اجرا می‌کند؛ تست دوم schema درخواست forecast را با `contracts/v1/forecast-request.schema.json` مقایسه می‌کند.
- **هشدار:** در حالت فعال، UI و JSON عمومی‌اند و guard ندارند. این حالت برای توسعه/onboarding مصرف‌کننده است، نه پیش‌فرض production.

راهنمای کامل مسیرها، auth schemeها، مثال curl و envelope خطا: [`SAAS_API_FA.md`](SAAS_API_FA.md).

## ۳۰. پرداخت زرین‌پال (T70)

پرداخت پلن‌های paid با درگاه زرین‌پال و حالت sandbox پیاده شده است. کد در `apps/api/src/modules/payments/` است و `PaymentProvider` را از منطق دامنه جدا می‌کند؛ `ZarinpalPaymentProvider` فقط request/verify شبکه‌ای را انجام می‌دهد.

جریان:

1. کاربر واردشده `POST /api/payments/checkout` با `{ "planId": "pro" }` می‌فرستد. سرور پلن و مبلغ تومانی را می‌خواند، purchase تکراری پلن فعال را با `409 PLAN_ALREADY_ACTIVE` رد می‌کند، checkoutهای `PENDING` قبلی همان پلن را `FAILED` می‌کند تا ردیف رهاشده انبار نشود و سپس یک ردیف `payments` با وضعیت `PENDING` می‌سازد.
2. API درخواست `payment/request.json` زرین‌پال را با `amount` تومانی، `currency=IRT`، `callback_url` و `metadata.order_id=payment.id` می‌فرستد و `authority` و `redirectUrl` را برمی‌گرداند. URL سندباکس به `https://sandbox.zarinpal.com/pg/StartPay/<authority>` اشاره می‌کند.
3. مرورگر به درگاه می‌رود و زرین‌پال با `GET /api/payments/callback?Authority=...&Status=OK|NOK` برمی‌گردد. این route عمومی است چون مرورگر در آن لحظه Bearer token ندارد؛ اعتبار با `authority` یکتا و verify سمت سرور تأمین می‌شود.
4. برای `Status=OK`، API متد `verify.json` را با همان `amount` و `authority` صدا می‌زند. کد `100` یا `101` موفق است. سپس در یک transaction ردیف payment به `PAID` می‌رود (`ref_id` و `paid_at`) و subscription پلن مقصد فعال می‌شود. callback تکراری idempotent است و پلن را دوباره فعال نمی‌کند. `Status=NOK` ردیف `PENDING` را `CANCELED` می‌کند.
5. مرورگر به `/plans?payment=success&ref=<refId>` یا `payment=canceled|failed|invalid` هدایت می‌شود و UI پیام فارسی نمایش می‌دهد.
6. رسید/فاکتور ساده با `GET /api/payments/:paymentId` و احراز هویت مالک برمی‌گردد. زرین‌پال webhook ندارد؛ callback تأییدشده جای آن را می‌گیرد.

مدل داده:

- `payments`: `user_id`، `plan_id`، `provider`، `authority` (unique)، `ref_id`، `amount_toman`، `currency=IRT`، `status` (`PENDING/PAID/FAILED/CANCELED`)، `paid_at`، timestamps.
- `plans.price_toman` و `plans.currency=IRT` جای `price_cents/USD` را گرفته‌اند. seed مقدار `pro=190000` تومان و `free=0` دارد.
- migration: `apps/api/prisma/migrations/20261117180000_add_payments_and_toman_prices`.

تنظیمات sandbox:

```text
BILLING_MODE=zarinpal
ZARINPAL_MERCHANT_ID=00000000-0000-4000-8000-000000000000
ZARINPAL_SANDBOX=true
ZARINPAL_CALLBACK_URL=https://localhost/api/payments/callback
WEB_PUBLIC_URL=https://localhost
```

- در sandbox هر UUID دلخواه به‌عنوان merchant id پذیرفته می‌شود و authorityها با `S` شروع می‌شوند؛ مبلغ واقعی کسر نمی‌شود.
- برای پرداخت واقعی `ZARINPAL_SANDBOX=false` و merchant id واقعی ۳۶ کاراکتری بگذارید. پیش‌فرض sandbox امن‌تر است.
- `ZARINPAL_CALLBACK_URL` باید از مرورگر قابل دسترس و به API برسد؛ در stack محلی همان `https://localhost/api/payments/callback` است. برای اجرای مستقیم API روی میزبان `http://localhost:3001/api/payments/callback` را بگذارید.
- اگر `NODE_ENV=production` و `BILLING_MODE=manual` باشد startup شکست می‌خورد؛ `zarinpal` مجاز است.

تست‌ها:

- `apps/api/src/modules/payments/zarinpal-payment.provider.spec.ts`: شکل request/verify، IRT، کدهای 100/101، خطای امن provider.
- `apps/api/src/modules/payments/payments.service.spec.ts`: checkout، idempotency، NOK، verify ناموفق و فعال‌سازی تک‌باره.
- `apps/api/test/payments.e2e-spec.ts` با provider جعلی و Postgres واقعی: checkout، callback، رسید، replay، callbackهای موازی هم‌زمان روی یک Authority (تمدید دقیقاً یک‌باره؛ فعال‌سازی با `SELECT ... FOR UPDATE` روی ردیف payment سریال می‌شود) و عدم فعال‌سازی در لغو.
- `npm --prefix apps/web run test` پیام‌های callback، قیمت تومانی و checkout صفحه پلن‌ها را پوشش می‌دهد.

## ۳۱. پروفایل، ادمین و ایمیل (نسخه جدید)

- بعد از `make up` یک کاربر از `/register` بسازید، سپس اولین ادمین را با `make admin-grant EMAIL=user@example.com` ارتقا دهید. `make admin-list` و `make admin-revoke EMAIL=...` هم موجودند.
- مسیرهای کاربر: `/profile`، `/profile/security`، `/profile/subscription`، `/profile/payments`، `/profile/api-keys`؛ مسیرهای auth: `/forgot-password`، `/reset-password`، `/verify-email`، `/confirm-email-change`.
- مسیرهای ادمین: `/admin`، `/admin/users`، `/admin/users/[id]`، `/admin/subscriptions`، `/admin/payments`، `/admin/plans`، `/admin/jobs`، `/admin/audit`، `/admin/operations`.
- ایمیل: `MAIL_MODE` پیش‌فرض `disabled` است. Compose سرویس API را با `NODE_ENV=production` اجرا می‌کند و حالت `log` را رد می‌کند. برای ایمیل واقعی `MAIL_MODE=smtp` و `SMTP_*` را تنظیم کنید (مثلاً Mailpit روی `mailpit:1025`). اینباکس محلی Mailpit با `docker compose --profile mail up -d --wait mailpit` بالا می‌آید (UI روی `http://127.0.0.1:8025`)؛ سرویس healthcheck روی `/readyz` پورت ۸۰۲۵ دارد و `--wait` تا healthy شدن آن صبر می‌کند. حالت `log` فقط برای اجرای host-side با `NODE_ENV=development` است و فایل‌های دارای توکن را در `data/mail-outbox` می‌نویسد. در تست‌ها fake mailer استفاده می‌شود و توکن در log چاپ نمی‌شود.
- `seed.sql` از این نسخه `ON CONFLICT DO NOTHING` است؛ تغییرات پلن از پنل ادمین با `make migrate` پاک نمی‌شوند.
- E2E ادمین/پروفایل از داده‌ی seed‌شده استفاده می‌کند (`e2e-admin@example.com` و `e2e-customer@example.com`، فقط disposable E2E). رمزها literal و tracked نیستند: `make test-e2e` آن‌ها را per-run با `openssl rand` تولید و در فایل موقت gitignored نگه می‌دارد و بعد از اجرا حذف می‌کند (issue #29، بخش E2E همین سند). کاربرانی هم که در تست از UI ثبت‌نام می‌شوند رمز تصادفی per-registration دارند.
