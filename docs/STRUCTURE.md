# نقشه ساختار پروژه (STRUCTURE)

## هسته (`src/signalo/core/`)

| ماژول | مسئولیت |
|---|---|
| `data_pipeline` | دریافت کندل (Binance/Wallex/Nobitex)، نرمال‌سازی و ساخت دیتاست‌های تکنیکال/فاندامنتال/کندلی |
| `models` | موتور پیش‌بینی ML/DL بدون نشت داده + گیت کیفیت `accepted_predictions` |
| `indi` | اندیکاتورها (EMA، MACD، RSI، Bollinger، ATR، ...) و کانال قیمت |
| `newsSentiments` | سنتیمنت اخبار دارایی و بازار با fallback آفلاین |
| `leverage` | پیشنهاد محافظه‌کارانه لوریج (مدل + قانون نوسان) |
| `reporting` | ذخیره خلاصه اجراها (`summary.txt/json`) |
| `terminal_report` | رندر گزارش ترمینال اجراهای fasttest |
| `result_store` | ذخیره‌سازی نتایج اجراها |
| `market_discovery` / `asset_discovery` | کشف بازارها و دارایی‌های قابل اسکن |
| `data_validator` | اعتبارسنجی کیفیت داده ورودی |
| `cost_model` | مدل هزینه (کارمزد، اسپرد، لغزش) |
| `robustness` | امتیاز پایداری و دسته‌بندی متریک‌ها |
| `ranking` | رتبه‌بندی نتایج استراتژی‌ها |
| `strategy_registry` | رجیستری استراتژی‌های بک‌تست |
| `strategy_catalog` | کاتالوگ واحد ۱۵ استراتژی اجرایی، timeframe و preset |
| `strategy_charts` | چارت‌های اختیاری price/equity/drawdown برای بک‌تست legacy |
| `timeframe_registry` | تایم‌فریم‌های استاندارد Binance |
| `chart_artifacts` | یافتن امن چارت‌های PNG تولیدشده |

## استراتژی‌ها (`src/signalo/strategies/`)

| پکیج | مسئولیت |
|---|---|
| `scalp` | سه ستاپ اسکالپ: breakout_retest، vwap_pullback، support_resistance_rejection |
| `technicalview` | ویو تکنیکال + چارت و فیبوناچی روی LEG |
| `candlepattern` | الگوهای کندلی/چارتی و پایپ‌لاین تشخیص |
| `alirezastrategy` | استراتژی سه‌گام فیبوناچی + Order Block |
| `fast_signal_finder` | اسکن سریع ۲۴ساعته و رتبه‌بندی سیگنال |
| `personal_full_run` | ارکستراسیون اسکن کامل (روی `legacy_run.py` سوار است) |
| `market_predictor` | موتور پیش‌بینی general (قبلاً `NewPredictor`) |

## سرویس‌ها و اجرا

| مسیر | مسئولیت |
|---|---|
| `src/signalo/cli.py` | `run_prediction()` — نقطه ورود اصلی پیش‌بینی |
| `src/signalo/app.py` | FastAPI پیش‌بینی (`POST /predict`، `GET /health`) |
| `src/signalo/runners/` | اجراهای آماده: `testfinal` (CLI اصلی)، `fasttest*` |
| `src/signalo/api/` | روترهای مالی، ترکیبی و fasttest |
| `src/signalo/scheduler/` | اجرای چرخه‌ای روی استراتژی‌ها |
| `src/signalo/finance/` | موتور مدیریت مالی شخصی (+ دانش در `config/knowledge_base/`) |
| `src/signalo/intelligence/` | لایه هوشمند زنده: `assistant_service` (lazy)، `signal_engine`/`confidence_engine`، `data_quality`/`target_engine`، `walk_forward`/`monte_carlo`، `probability_engine`/`uncertainty_engine`، `regime_engine`/`structure_engine`، `position_sizing` |

## لایه SaaS

| مسیر | مسئولیت |
|---|---|
| `apps/api` | NestJS؛ auth/JWT و refresh، API Key و guard ترکیبی JWT/API Key، rate limit سراسری، پلن‌ها و subscription، metering/quota، ساخت job و outbox، consumer نتیجه، sweeperهای publish و timeout، پرداخت زرین‌پال |
| `apps/api/src/modules/payments` | `PaymentProvider`، پیاده‌سازی Zarinpal sandbox/production، checkout امن، callback عمومی با verify سمت سرور، فعال‌سازی idempotent و رسید `payments` (T70)، sweeper آشتی‌دادن پرداخت‌های `PAID` بدون اشتراک (issue #31) |
| `apps/api/src/swagger.ts` | setup اختیاری OpenAPI با `ENABLE_SWAGGER=true`؛ `/api/docs`، `/api/docs-json` و schemeهای bearer/api-key/refresh-cookie (T67) |
| `apps/api/src/common/swagger/` | decoratorهای مشترک `ApiAuth`، `ApiJwtAuth` و `ApiStandardErrors` برای security و envelope خطا در spec |
| `apps/api/test/openapi.e2e-spec.ts` | تست تولید spec، security routeها، نمونه‌ها، نبود secret/internal route و drift با `contracts/v1/forecast-request.schema.json` |
| `apps/api/src/modules/api-keys` | ساخت/فهرست/revoke کلید API؛ ذخیره فقط prefix و SHA-256 secret؛ احراز هویت با `X-API-Key` |
| `apps/api/src/modules/rate-limit` | `ApiThrottlerGuard` سراسری، `RedisThrottlerStorage` با fail-open و سقف‌های login/register/forecast؛ tracker per-user برای احراز هویت‌شده و per-IP برای routeهای عمومی |
| `apps/api/src/modules/auth/guards/auth.guard.ts` + `decorators/jwt-only.decorator.ts` | guard ترکیبی JWT/API Key؛ routeهای `@JwtOnly()` مثل مدیریت API key فقط با Bearer JWT قابل استفاده‌اند و `X-API-Key` در آن‌ها `403` می‌گیرد؛ وقتی `REQUIRE_VERIFIED_EMAIL=true` باشد ورود و refresh برای ایمیل تأییدنشده با `403 EMAIL_NOT_VERIFIED` رد می‌شود و `register` هم نشست صادر نمی‌کند |
| `apps/api/src/modules/blog` | بلاگ: مسیر عمومی فقط پست‌های منتشرشده، شمارش تگ فقط منتشرشده‌ها؛ CRUD ادمین با audit (`BLOG_*`) — راهنما: [`guides/SAAS_BLOG_FA.md`](guides/SAAS_BLOG_FA.md) |
| `apps/api/src/modules/mail` | ایمیل تراکنشی (verification/reset/email-change) با حالت‌های `disabled`/`log`/`smtp`؛ `log` در production رد می‌شود و خروجی آن فایل‌های با مجوز محدود زیر `MAIL_OUTBOX_DIR` است |
| `apps/api/test/security.e2e-spec.ts` | تست امنیتی cross-cutting: cache-control، JSON خراب/نوع اشتباه، عدم auth با cookie/query و envelope امن (T65) |
| `apps/api/src/modules/jobs/retry-policy.ts` | تصمیم retry و محاسبه backoff نمایی با سقف؛ `attempt` صفر-based |
| `apps/api/src/modules/jobs/stream-trim.ts` | trim ایمن `forecast:results` فقط بدون pending و بعد از ACK آخرین entry تحویل‌شده؛ مقایسه ID با BigInt |
| `apps/api/scripts/requeue-dlq.ts` | replay اپراتوری DLQ با dry-run/apply و limit؛ ‏`job.v1` به jobs stream و `result.v1` معتبرِ contracts/v1 به results stream، با audit ‏`DLQ_REPLAYED` در apply |
| `apps/api/src/modules/jobs/jobs-retention.sweeper.ts` | retention روزانه UTC 03:00؛ حذف batchی jobهای terminal قدیمی، cascade نتیجه و حفظ ledger با `job_id=NULL` (T64) |
| `scripts/db-backup.sh` | backup منطقی Postgres با `pg_dump -Fc`، نام‌گذاری timestamp، permission امن، بررسی TOC، sidecar ‏SHA-256 و هرس ۷/۴/۱۲ (T63، #33) |
| `scripts/db-backup-prune.sh` | هرس GFS فایل‌های backup با dry-run؛ فقط نام‌گذاری خودمان، حفظ جدیدترین dump و sidecarها (#33) |
| `scripts/db-restore.sh` | restore امن dump با `--target-db`، `--create`/`--recreate`، بررسی checksum قبل از هر DROP، safety rail برای دیتابیس اصلی و تأیید اتصال (T63، #33) |
| `scripts/deploy-staging.sh` | deploy سرور استیجینگ؛ تک‌نمونه با `flock` روی کل deploy (#33) |
| `infra/systemd/` | timer/service روزانه‌ی backup و نمونه‌ی env کپی off-host؛ نصب idempotent توسط `scripts/staging-host-setup.sh` (#33) |
| `apps/web` | Next.js App Router؛ صفحات ورود/ثبت‌نام، داشبورد/usage، فرم forecast، نتیجه و چارت، پلن‌ها؛ access token فقط در memory |
| `contracts/v1` | تنها منبع قرارداد wire بین NestJS، Python worker و Next.js؛ schemaها، fixtureهای معتبر و نامعتبر |
| `infra/` | Compose اصلی و E2E، Dockerfileهای api/web/worker، nginx/TLS و راه‌اندازی data plane |
| `src/signalo/saas` | worker مصرف‌کننده Redis Streams، مدل‌های Pydantic قرارداد، result builder، logging JSON، settings و healthcheck |
| `src/signalo/strategy_core.py` | اجرای pure استراتژی‌های legacy بدون فایل/PNG برای worker |
| `src/signalo/strategy_result_builder.py` | ساخت `forecast.v1` توسعه‌یافته با `strategy` و overlay چارت |
| `apps/api/src/modules/strategies` | کاتالوگ `GET /api/strategies` از `config/strategy_catalog.json` |
| `tests/saas` | تست‌های unit، contract و integration (Redis واقعی) برای worker و قرارداد |

### مسیرهای بحرانی SaaS

1. **ثبت‌نام/ورود**: `apps/web` → nginx → `apps/api` (`modules/auth`) → Postgres؛ access token کوتاه‌عمر در memory و refresh token در cookie با `HttpOnly`. از T60 `AuthGuard` ترکیبی به‌صورت global ثبت شده و به‌جای guard قبلی، JWT یا `X-API-Key` را می‌پذیرد.
2. **ساخت job**: `POST /api/forecast` → `MeteringService.assertQuota` و insert job/ledger (رزرو سهمیه) در یک transaction → commit → publish `JobMessage v1` در `forecast:jobs`؛ در صورت خرابی Redis، job با `published_at=NULL` می‌ماند و `JobPublisherSweeper` آن را دوباره publish می‌کند.
3. **اجرای job**: worker با `XREADGROUP` از `forecast:jobs` می‌خواند → `RUNNING` را در `forecast:results` می‌نویسد → محاسبه pure در حافظه → `OK/ERROR` را می‌نویسد → `XACK` فقط بعد از نوشتن موفق نتیجه.
4. **ثبت نتیجه**: consumer Nest با group جداگانه `forecast-api` از `forecast:results` می‌خواند → schema/version را validate می‌کند → `forecast_results` را upsert و job را `DONE/FAILED` می‌کند → بعد از commit موفق `XACK`؛ پیام خراب یا نسخه ناشناخته به `forecast:dlq` و سپس ACK می‌رود و اگر `jobId` از آن قابل استخراج باشد (برای payload oversized/غیر-JSON فقط از prefix محدود) job با `CONTRACT_ERROR` و در صورت وجود `attempt` عددی فقط با attempt برابر فوراً نهایی و سهمیه آزاد می‌شود. خطای `retryable=true` در T62 همان job را با `attempt+1` و `nextAttemptAt` به `QUEUED` برمی‌گرداند؛ نتیجه attempt قدیمی ignore و ACK می‌شود. در پایان نهایی `FAILED` (و همچنین `CONTRACT_ERROR`) ردیف `usage_ledger` در همان transaction حذف و سهمیه آزاد می‌شود؛ retryهای میانی رزرو را نگه می‌دارند.
5. **نمایش نتیجه**: `apps/web` با polling روی `GET /api/forecast/:jobId` نتیجه JSON v1 را می‌گیرد و چارت را با dynamic import و `ssr:false` از `series` و در حالت استراتژی از `chart` overlay می‌سازد. هر دو مسیر بدون PNG و بدون فایل‌سیستم کار می‌کنند.
6. **انقضا**: `JobsTimeoutSweeper` jobهای `QUEUED/RUNNING` را بر اساس آخرین فعالیتشان (برای `QUEUED` با احترام به `nextAttemptAt` آینده، برای `RUNNING` با `startedAt`/`updatedAt`) قدیمی‌تر از `FORECAST_JOB_TIMEOUT_SECONDS` `EXPIRED` می‌کند و ردیف `usage_ledger` را در همان transaction آزاد می‌کند؛ گارد `updateMany` همین شرط‌ها را دوباره چک می‌کند و نتیجه دیررس ignore و ACK می‌شود.
7. **API Key**: `POST /api/api-keys` یک key با فرمت `sgk_<prefix>_<secret>` می‌سازد و secret را فقط یک‌بار برمی‌گرداند؛ مدیریت key (`POST`/`GET`/`DELETE` روی `/api/api-keys`) فقط با JWT است و `X-API-Key` در این routeها `403` می‌گیرد تا key لو رفته نتواند key جدید بسازد. `DELETE` فقط key همان کاربر را revoke می‌کند. در دیتابیس فقط `prefix` و `secretHash` (SHA-256) ذخیره می‌شود. جدول `api_keys` با migration `apps/api/prisma/migrations/20261116105001_add_api_keys` ساخته می‌شود و `X-API-Key` روی سایر routeهای محافظت‌شده همان `{ id, email }` را در `request.user` می‌گذارد.
8. **Rate limit**: `ApiThrottlerGuard` بعد از `AuthGuard` اجرا می‌شود تا `request.user` آماده باشد؛ tracker برای درخواست احراز هویت‌شده `user:<id>` و برای routeهای عمومی `ip:<ip>` است. شمارنده‌ها با `RedisThrottlerStorage` روی کلاینت مشترک `RedisService` ذخیره می‌شوند و در قطعی Redis به‌صورت fail-open اجازهٔ عبور می‌دهند. `HealthController` با `@SkipThrottle()` خارج شده است.
9. **Retry/DLQ/trim**: `JobPublisherSweeper` فقط retryهای due (`nextAttemptAt`) را publish می‌کند؛ `retry-policy.ts` سقف و backoff را تعیین می‌کند. `apps/api/scripts/requeue-dlq.ts` با dry-run/apply ورودی‌های معتبر `job.v1` را از DLQ به `forecast:jobs` و ورودی‌های results معتبر (`result.v1` طبق `contracts/v1`) را به `forecast:results` برمی‌گرداند و در apply برای هر replay یک audit ‏`DLQ_REPLAYED` ثبت می‌کند؛ ورودی نامعتبر سمت نتایج در DLQ skip می‌ماند. `ResultsStreamTrimmer` بعد از ACK و فقط در نبود pending، `forecast:results` را با `XTRIM MINID` trim می‌کند؛ `forecast:jobs` از API trim نمی‌شود.
10. **Backup/Restore**: `scripts/db-backup.sh` با `docker compose exec -T postgres pg_dump -Fc` فقط دیتابیس Postgres را در `backups/` (یا `BACKUP_DIR`) با mode `600` می‌نویسد و با `pg_restore --list` اعتبارسنجی می‌کند. `scripts/db-restore.sh` dump را از stdin به `pg_restore --clean --if-exists --no-owner --no-privileges --exit-on-error` می‌دهد، برای دیتابیس اصلی `RESTORE_PRIMARY=1` و توقف `api`/`worker` را الزام می‌کند و در پایان `SELECT 1` می‌زند. Redis، `.env` و cert جزو backup نیستند؛ retention دیتابیس در T64 اضافه شد.
11. **Retention دیتابیس**: `JobsRetentionSweeper` روزانه UTC 03:00 و با `FORECAST_RETENTION_ENABLED=true` اجرا می‌شود. فقط jobهای `DONE`/`FAILED`/`EXPIRED` قدیمی‌تر از `FORECAST_RETENTION_DAYS` در batchهای `FORECAST_RETENTION_BATCH_SIZE` و حداکثر `FORECAST_RETENTION_MAX_BATCHES` حذف می‌شوند. `forecast_results` با FK cascade پاک می‌شود، اما ردیف‌های `usage_ledger` مربوط به jobهای موفق می‌مانند و `job_id=NULL` می‌شوند (ردیف jobهای `FAILED`/`EXPIRED` هنگام شکست نهایی آزاد شده‌اند). jobهای `QUEUED`/`RUNNING` هرگز حذف نمی‌شوند؛ index جزئی `jobs_retention_created_at_idx` برای scan مرتب retention اضافه شده است. `AuthRetentionSweeper` (issue #14، ماژول auth) با همان الگو روزانه UTC 03:00 اجرا می‌شود: `AuthToken`ها با کات‌آف ثابت ۷ روزه‌ی `deleteStale()` و `RefreshToken`های revoke/منقضی‌شده‌ی قدیمی‌تر از `REFRESH_TOKEN_RETENTION_DAYS` (پیش‌فرض ۳۰ روز، سازگار با reuse-detection آینده‌ی #34) در batchهای `AUTH_RETENTION_BATCH_SIZE`/`AUTH_RETENTION_MAX_BATCHES` حذف می‌شوند؛ سشن فعال هرگز حذف نمی‌شود.
12. **OpenAPI**: `main.ts` فقط وقتی `ENABLE_SWAGGER=true` است `setupSwagger(app)` را صدا می‌زند؛ `createDocument` از DTO/controllerها ساخته می‌شود و `/api/docs` و `/api/docs-json` را ثبت می‌کند. این routeها خارج از guardهای Nest و در حالت فعال عمومی‌اند؛ پیش‌فرض false است.
13. **پرداخت**: `POST /api/payments/checkout` یک ردیف `payments` با وضعیت `PENDING` و مبلغ `price_toman`/`IRT` می‌سازد و request زرین‌پال را می‌فرستد. callback عمومی `/api/payments/callback` با `Authority`/`Status` برمی‌گردد؛ API با `verify` مبلغ و authority را تأیید می‌کند، payment را `PAID` و subscription مقصد را در یک transaction فعال می‌کند و مرورگر را به `/plans?payment=...` هدایت می‌کند. callback تکراری idempotent است و `NOK` payment را `CANCELED` می‌کند. زرین‌پال webhook ندارد؛ رسید با `GET /api/payments/:paymentId` است. اگر فعال‌سازی شکست بخورد، `PaymentsReconciliationSweeper` پرداخت‌های `PAID` بدون `subscription_id` را با backoff و همان فعال‌سازی قفل‌دار retry می‌کند (issue #31).

مرز بیرونی فقط nginx روی 80/443 است؛ Postgres، Redis، API، Web و worker هیچ published port ندارند و worker با root filesystem خواندنی اجرا می‌شود. جزئیات و شاهدها در [`reports/SAAS_LAYER_REPORT_FA.md`](reports/SAAS_LAYER_REPORT_FA.md) و گزارش امنیتی T65 در [`reports/SAAS_SECURITY_REVIEW_FA.md`](reports/SAAS_SECURITY_REVIEW_FA.md) است.

## مسیرهای بحرانی legacy

1. **پیش‌بینی تکی**: `cli.run_prediction` → `core.data_pipeline.CandleCrawler` → `core.models.ForecastEngine` + `core.indi` + `core.newsSentiments` → `core.leverage` → `core.reporting`
2. **اسکن استراتژی**: `strategies/<name>.core.Service` → `core.data_pipeline` → detector/strategy → `core.chart_artifacts` (PNG) → `data/outputs/`
3. **بک‌تست چنداستراتژی**: `runners.fasttest_final2` → `core.strategy_registry` + `intelligence.walk_forward/monte_carlo` + `core.cost_model/ranking/robustness` → `core.result_store`
4. **مالی**: `api.fastapi_managment` → `finance.engine.analyze_finances` → `config/knowledge_base`

## وضعیت تست‌ها (سریع: ۲۰۲۶-۱۲-۱۷ — slow/API/Web از ممیزی ۲۰۲۶-۱۲-۱۵)

| suite | نتیجه تأییدشده |
|---|---|
| `pytest -q` | ۴۷۲ passed، ۱ skipped، ۶ deselected در ۱۰۰٫۳۰ ثانیه (integration و slow با marker حذف می‌شوند؛ شامل ۲۰ تست گارد گراف ایمپورت) |
| `pytest -m slow -q` | ۶ تست کند (آموزش مدل/smoke) در ~۵۹۷ ثانیه؛ سوئیت کامل با slow: ۴۵۸ passed، ۱ skipped در ۶۹۸٫۳۷ ثانیه |
| `pytest src/signalo/strategies -q` | ۲۱۶ passed در ۳۴٫۷ ثانیه |
| `python3 scripts/validate_contracts.py` | ۶ schema، ۱۱ fixture معتبر و ۱۸ fixture نامعتبر؛ ۲۹ بررسی سبز |
| API (`apps/api`) | پس از `prisma:generate`: lint سبز، typecheck سبز، unit ‏۳۸۴ تست در ۲۹ suite سبز، e2e mock ‏۲۷ تست در ۲ suite سبز، build سبز. e2e با Postgres/Redis واقعی در این محیط اجرا نشد (Docker ناموجود) — BLOCKED |
| Web (`apps/web`) | `npm run verify` (lint + typecheck + vitest + build standalone) سبز |
| E2E (Playwright روی Compose) | در این محیط اجرا نشد (Docker ناموجود) — BLOCKED |
| audit وابستگی | Web ‏runtime در سطح high/critical صفر؛ API ‏runtime ‏۴ مورد high باقی (critical ‏`cross-spawn` رفع شد) — جزئیات در [`KNOWN_ISSUES_FA.md`](KNOWN_ISSUES_FA.md) |

سوئیت پیش‌فرض `pytest` فقط `tests/` را شامل می‌شود (integration و slow با marker حذف شده‌اند؛
معیار `slow`: زمان اندازه‌گیری‌شده ≥۳۰ ثانیه).
تست‌های داخلی استراتژی‌ها زیر `src/signalo/strategies/` فقط با مسیر صریح جمع می‌شوند؛
فایل‌های `test.py` همان‌جا تست pytest نیستند، اسکریپت CLI دستی‌اند.
جزئیات ممیزی و شواهد: [`reports/PROJECT_AUDIT_2026-12-15_FA.md`](reports/PROJECT_AUDIT_2026-12-15_FA.md).

قراردادهای اعمال‌شده در استراتژی alireza: بدون جهت HTF leg ساخته نمی‌شود،
فیبوناچی چارت فقط وقتی HTF با leg هم‌جهت باشد، گیت directionality اکیداً
غالب‌بودن مسیر را می‌خواهد (نسبت > آستانه)، و انتخاب پیش‌فرض جدیدترین leg
هم‌جهت HTF است.
