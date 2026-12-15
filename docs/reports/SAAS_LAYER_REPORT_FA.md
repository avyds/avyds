# گزارش پذیرش MVP لایه SaaS سیگنالو

- **تسک:** T53 — پذیرش MVP
- **تاریخ پذیرش:** ۲۰۲۶-۱۱-۱۶
- **مبنا:** [`docs/plans/SAAS_LAYER_TASKS_FA.md`](../plans/SAAS_LAYER_TASKS_FA.md)
- **وضعیت:** **Accepted** — همه gateهای P0 سبز، چک‌لیست بخش ۱۰ کامل و هیچ FAIL یا PARTIAL باز بدون تصمیم ثبت‌شده وجود ندارد.

## ۱. خلاصه اجرایی

MVP لایه SaaS تحویل شد: کاربر از مرورگر ثبت‌نام/ورود می‌کند، سهمیه پلن رایگان را می‌بیند، یک forecast می‌سازد، job در Postgres ثبت و در Redis Streams publish می‌شود، worker پایتون آن را در حافظه محاسبه می‌کند و نتیجه JSON v1 از طریق consumer در Postgres ذخیره می‌شود؛ فرانت با polling نتیجه را می‌گیرد و چارت/کارت‌های قیمت، سیگنال، ریسک، سطوح و مدل‌ها را رندر می‌کند. مصرف روزانه بعد از job در داشبورد افزایش می‌یابد.

مرز بیرونی فقط nginx روی 80/443 است. Postgres، Redis، API، Web و worker هیچ published port ندارند؛ worker با `read_only: true` و `tmpfs /tmp` اجرا می‌شود و هیچ فایل/PNG نمی‌نویسد.

همه gateهای P0 در این تسک واقعاً اجرا شدند. E2E دو بار متوالی سبز شد و هیچ container/network/volume مربوط به project جداگانه `signalo-e2e` باقی نماند. تنها skip مشاهده‌شده، skip شرطی ماژول integration در نبود `TEST_REDIS_URL` است که در اجرای integration با Redis واقعی کامل اجرا و سبز شد.

## ۲. دامنه و معماری

```text
browser
  │ HTTPS
  ▼
nginx (تنها پورت‌های 80/443)
  ├── /      → Next.js (web:3000)
  └── /api   → NestJS (api:3001)
                   │
                   ├── Postgres (backend-net، بدون published port)
                   └── Redis Streams (backend-net، بدون published port)
                             │
                             ▼
                   Python worker (بدون port، read-only، مقیاس‌پذیر)
```

جریان job:

1. `POST /api/forecast` در یک transaction سهمیه را بررسی می‌کند، job را `QUEUED` می‌سازد و `usage_ledger` را می‌نویسد.
2. بعد از commit، `JobMessage v1` در `forecast:jobs` publish می‌شود. اگر Redis پایین باشد job در DB می‌ماند و sweeper بعداً publish می‌کند.
3. worker با consumer group پیام را می‌خواند، `RUNNING` را در `forecast:results` می‌نویسد، محاسبه pure انجام می‌دهد و `OK/ERROR` را می‌نویسد؛ ACK فقط بعد از نوشتن موفق نتیجه انجام می‌شود.
4. consumer Nest با group جداگانه `forecast-api` نتیجه را validate می‌کند، `forecast_results` را upsert و job را terminal می‌کند و بعد از commit موفق ACK می‌دهد؛ پیام خراب به DLQ می‌رود.
5. فرانت با polling نتیجه را از `GET /api/forecast/:jobId` می‌گیرد و چارت را از `series` JSON v1 می‌سازد.

نقشه کامل ماژول‌ها و مسیرهای بحرانی: [`docs/STRUCTURE.md`](../STRUCTURE.md). دیاگرام‌های معماری: [`docs/diagrams/`](../diagrams/).

## ۳. تسک‌های تحویل‌شده

فازهای P0 طبق سند پلن کامل شده‌اند. SHAها از خروجی `git log --oneline` همین repo گرفته شده‌اند و با همان دستور قابل بررسی‌اند.

| فاز | تسک‌ها | commitهای کلیدی |
|---|---|---|
| ۰ — قرارداد و worker | T00–T05 | `3a4fffc`، `3cb377f`، `d45ef5e`، `0e3bd58`، `34c5e05`، `a24d443` |
| ۱ — data plane | T10 | `60287bc` |
| ۲ — NestJS | T20–T27 | `ad0631b`، `ebbf2ec`، `6cf6e1f`، `ec27ff1`، `87c2ecc`، `7057832`، `b524293`، `2479e54` |
| ۳ — Next.js | T40–T46 | `8567fa9`، `c57f595`، `fe59004`، `9ce734f`، `c1e844e`، `27dc043`، `a0de0e6` |
| ۴ — تحویل E2E | T50–T53 | `39c0d23`، `80afe6b`، `ea82b91` و commit همین گزارش |

تعریف تسک‌ها، دامنه و تصمیم‌ها در [`docs/plans/SAAS_LAYER_TASKS_FA.md`](../plans/SAAS_LAYER_TASKS_FA.md) بدون تغییر باقی مانده است.

## ۴. نتایج gateها

همه دستورها از ریشه repo اجرا شدند. مدت‌ها از خروجی `time` همان اجرا هستند.

| دستور | نتیجه | تعداد تست/بررسی | مدت و نکته |
|---|---|---|---|
| `pytest -q` | PASS | ۱۹۳ passed، ۱ skipped | ۸۵۱٫۵۷s؛ skip شرطی ماژول integration بدون `TEST_REDIS_URL` |
| `pytest src/signalo/strategies -q` | PASS | ۲۱۶ passed | ۳۳٫۷۶s |
| `pytest -q tests/saas` | PASS | ۱۷۰ passed، ۱ skipped | ۸۰٫۶۷s؛ همان skip شرطی integration |
| `python3 scripts/validate_contracts.py` | PASS | ۶ schema، ۸ valid، ۱۸ invalid → ۲۶ بررسی | ۰٫۲۲s |
| `pytest -q -o addopts="" -m integration tests/saas` | PASS | ۶ passed، ۱۷۰ deselected | ۶٫۲۳s؛ Redis واقعی روی loopback تست |
| `npm --prefix apps/api run lint` | PASS | — | ۶٫۹۹s |
| `npm --prefix apps/api run test` | PASS | ۱۵ suite، ۱۶۷ test | ۱۰٫۰۵۸s |
| `npm --prefix apps/api run test:e2e` | PASS | ۱ suite، ۱۰ test | ۴٫۳۰۸s؛ mock |
| `npm --prefix apps/api run build` | PASS | — | ۵٫۰۹s |
| `make migrate-test` | PASS | بدون migration معوق | ۱٫۰۹s |
| `make test-api-auth` | PASS | ۷ suite، ۵۰ test | ۸٫۳۹۸s؛ Postgres/Redis واقعی |
| `make test-web` | PASS | ۲۰ فایل، ۱۳۶ test؛ build standalone | ۱۹٫۳۳s؛ شامل lint/typecheck/test/build |
| `make test-contract` | PASS | ۸۲ passed + ۲۶ بررسی validator | ۱٫۰۸s |
| `make test-e2e` (اجرای اول) | PASS | ۴ test | ۲۱٫۴s؛ Playwright Chromium |
| `make test-e2e` (اجرای دوم) | PASS | ۴ test | ۲۶٫۳s؛ تکرارپذیری |
| `make test-all` | PASS | ۱۹۳ passed، ۱ skipped؛ contract ۸۲ + validator ۲۶؛ web ۱۳۶ | ۱۱۵۱٫۲۳s کل؛ Python ۱۱۱۸٫۵۰s (بار سیستم بالاتر از اجرای مستقل) |

اجرای E2E شامل `apps/web/e2e/auth.spec.ts` (redirect ناشناس و register→dashboard/usage) و `apps/web/e2e/forecast.spec.ts` (forecast→DONE→chart/summary و not-found) بود.

شمارش collect‌شده:

- `pytest --collect-only -q` → **۱۹۳** تست
- `pytest src/signalo/strategies --collect-only -q` → **۲۱۶** تست
- `pytest --collect-only -q tests/saas` → **۱۷۰** تست

`make test-all` فقط `test-python` (شامل legacy و tests/saas)، `test-contract` و `test-web` را اجرا می‌کند؛ API، API-DB-E2E و E2E مرورگر جداگانه اجرا شدند. `pytest src/signalo/strategies` هم جداگانه اجرا شد.

پس از هر دو اجرای E2E، این بررسی دستی انجام شد و هر سه خروجی خالی بود؛ هیچ container/network/volume مربوط به E2E باقی نماند:

```bash
docker ps -a --filter 'label=com.docker.compose.project=signalo-e2e' --format '{{.Names}}'
docker volume ls --filter 'label=com.docker.compose.project=signalo-e2e' --format '{{.Name}}'
docker network ls --filter 'label=com.docker.compose.project=signalo-e2e' --format '{{.Name}}'
```

project توسعه `signalo` بعد از `make test-db-down` با `DOCKER_BUILDKIT=0 make up` دوباره بالا آمد. تنها volumeهای باقی‌مانده `signalo_pgdata` و `signalo_redisdata` هستند که volumeهای مشترک data plane توسعه‌اند و طبق طراحی `make test-db-down` حفظ می‌شوند؛ volume اختصاصی test/E2E وجود ندارد.

## ۵. چک‌لیست پذیرش MVP

| # | معیار | وضعیت | شاهد |
|---|---|---|---|
| ۱ | فقط nginx پورت 80/443 دارد؛ Postgres/Redis/API/worker پورت منتشرشده ندارند | PASS | `infra/compose.yml:125-132` فقط برای nginx `ports` دارد؛ `docker inspect` برای api/web/worker/postgres/redis مقدار `PortBindings={}` و برای nginx `80/443` را نشان داد. `docker compose port api 3001` در Compose v5 مقدار `:0` می‌دهد؛ معیار قطعی `HostConfig.PortBindings` است (در راهنما هم ثبت شده). در overlay موقت E2E فقط `nginx-e2e` روی 8080 منتشر می‌شود و پس از تست پاک می‌شود. |
| ۲ | worker با filesystem read-only اجرا می‌شود و فایل/PNG نمی‌سازد | PASS | `infra/compose.yml:175-179`؛ `docker inspect signalo-worker-1` → `ReadonlyRootfs=true`، `Tmpfs={"/tmp":""}`، `no-new-privileges:true`، user=`app`. تست no-file: `tests/saas/unit/test_forecast_core.py:213`؛ تست worker: `tests/saas/integration/test_worker_redis.py:284`. نتیجه فقط در Redis نوشته می‌شود. |
| ۳ | ثبت‌نام/ورود/refresh/logout کار می‌کند؛ token در localStorage نیست | PASS | API e2e: `apps/api/test/auth.e2e-spec.ts:131` (register)، `:204` (login)، `:281` (rotation)، `:342` (logout)؛ E2E ثبت‌نام و redirect: `apps/web/e2e/auth.spec.ts:6,19`؛ web unit برای refresh/logout: `apps/web/src/lib/auth-session.test.ts` و `apps/web/src/providers/auth-provider.test.tsx`. هیچ `localStorage`/`sessionStorage`/`document.cookie` برای token در `apps/web/src` یا `apps/web/e2e` پیدا نشد. |
| ۴ | کاربر free به‌صورت خودکار subscription فعال دارد | PASS | `apps/api/test/subscriptions.e2e-spec.ts:140` (register/issue token)، `:159` (`GET /api/me` با دوره فعال free)، `:195` (دقیقاً یک ACTIVE). |
| ۵ | `POST /api/forecast` سهمیه daily/monthly/concurrent/max_candles را enforce می‌کند | PASS | `apps/api/test/metering.e2e-spec.ts:224` (daily/monthly/concurrent و آزادسازی سهمیه پس از FAILED)، `:253` (maxCandles و allowlist)، `:300` و `:334` (race با `Promise.all`). |
| ۶ | job قبل از publish در DB ثبت می‌شود؛ Redis down باعث گم‌شدن job نمی‌شود | PASS | `apps/api/test/jobs.e2e-spec.ts:158` (job durable + ledger + publish)، `apps/api/test/jobs-outbox.e2e-spec.ts:75` (Redis down → `publishedAt=null` و job باقی می‌ماند)، `jobs.e2e-spec.ts:307` (sweeper دوباره publish می‌کند). |
| ۷ | worker `RUNNING` و سپس `OK/ERROR` می‌نویسد؛ ACK درست است | PASS | `tests/saas/integration/test_worker_redis.py:136-164` → وضعیت‌های `["RUNNING","OK"]` و pending=0؛ `tests/saas/unit/test_worker.py:358,374,390` → خرابی نوشتن نتیجه/DLQ/RUNNING باعث ACK نمی‌شود؛ `apps/api/src/modules/jobs/result-consumer.service.ts:340-431` → transaction نتیجه + ACK بعد از commit. |
| ۸ | نتیجه تکراری/دیررس داده را خراب نمی‌کند؛ job timeout می‌شود | PASS | `apps/api/test/results.e2e-spec.ts:253` (duplicate OK)، `:298` (late OK بعد از EXPIRED)؛ `apps/api/test/jobs-timeout.e2e-spec.ts:120` (EXPIRED + idempotent + دست‌نزدن به fresh/DONE)؛ `tests/saas/integration/test_worker_redis.py:248` (duplicate delivery). |
| ۹ | کاربر دیگر به job دیگری 404 می‌گیرد | PASS | `apps/api/test/jobs.e2e-spec.ts:252`. |
| ۱۰ | UI نتیجه، مدل‌ها، ریسک، سطوح و چارت را از JSON v1 نشان می‌دهد | PASS | `apps/web/e2e/forecast.spec.ts:44-62` → DONE، headingهای قیمت/سیگنال/ریسک/سطوح/مدل‌ها/هشدارها، هشدار news offline و چارت؛ component tests در `apps/web/src/components/forecast/*.test.tsx`. |
| ۱۱ | چارت SSR نمی‌شود و resize/dispose درست است | PASS | `apps/web/src/components/forecast/forecast-result-view.tsx:13-19` → `dynamic(..., {ssr:false})`؛ `apps/web/src/components/charts/price-chart.tsx:72` → `autoSize:true` و `:137` → `chart.remove()` در cleanup؛ build standalone و E2E چارت سبز. تست canvas-level در jsdom ساخته نشد چون layout/ResizeObserver معتبر ندارد و طبق بخش ۶٫۴ پلن، internals کتابخانه chart تست نمی‌شود. |
| ۱۲ | usage بعد از job افزایش می‌یابد و در داشبورد دیده می‌شود | PASS | `apps/web/e2e/forecast.spec.ts:75-79` → progressbar مصرف روزانه با `aria-valuenow` بزرگ‌تر از صفر بعد از job. |
| ۱۳ | quota/plan limit پیام واضح می‌دهد | PASS | `apps/web/src/components/forecast/forecast-form.tsx:114-123` برای `QUOTA_EXCEEDED`، `CONCURRENCY_LIMIT` و `PLAN_LIMIT`؛ تست‌ها: `forecast-form.test.tsx:309-320`. |
| ۱۴ | malformed job → DLQ + ACK؛ schema drift → DLQ | PASS | worker: `tests/saas/unit/test_worker.py:224,258` و `tests/saas/integration/test_worker_redis.py:215`؛ consumer: `apps/api/test/results.e2e-spec.ts:321` (malformed JSON) و `:340` (wrong version → DLQ + CONTRACT_ERROR). |
| ۱۵ | worker restart → pending claim و ادامه کار | PASS | `tests/saas/integration/test_worker_redis.py:167` (claim پس از crash)؛ `apps/api/test/results.e2e-spec.ts:382` (claim نتیجه pending توسط consumer دیگر). |
| ۱۶ | logها JSON، دارای jobId/requestId و بدون secret | PASS | worker: `src/signalo/saas/logging.py` + `tests/saas/unit/test_logging.py:25,53,70` (JSON، redaction و حذف فیلد حساس)؛ نمونه واقعی `docker logs signalo-worker-1` خطوط JSON با `message=job_running` و سپس `message=job_failed` همراه `jobId`، `errorCode` و `durationMs` داشت. API: `apps/api/src/common/interceptors/logging.interceptor.ts:53-71` فقط method/path/status/duration/requestId را log می‌کند و body را log نمی‌کند؛ نمونه واقعی `docker logs signalo-api-1` شامل `event=http_request` و `requestId` است. هیچ log خطی هر دو شناسه را با هم ندارد؛ همبستگی بین سرویس‌ها با `jobId` در پیام/DB است. |
| ۱۷ | `pytest -q`، strategies، tests/saas، API/Web gateها و E2E سبزند | PASS | جدول بخش ۴. |
| ۱۸ | docs/README/STRUCTURE/گزارش نهایی همگام‌اند | PASS | همین گزارش + `docs/README.md` + `docs/STRUCTURE.md` + `README.md` + جدول فازها + راهنمای محلی. |

شاهد دستی log در T53 (خروجی خام ذخیره نشد؛ فرمان‌ها copy-pasteپذیرند):

- `docker logs signalo-worker-1 --tail 50 | grep '<jobId>'` → خطوط JSON با `message":"job_running"` و سپس `message":"job_failed"`، همراه `jobId`، `errorCode":"COMPUTE_ERROR"` و `durationMs`.
- `docker logs signalo-api-1 --tail 100 | grep 'event":"http_request'` → خط JSON با `event":"http_request"` و `requestId`؛ هیچ body/token در log نبود.

## ۶. تصمیمات و انحراف‌ها

تصمیمات دامنه مطابق بخش ۲ پلن بدون تغییر اجرا شدند: worker فقط JSON در حافظه در Redis می‌نویسد؛ حذف سراسری chart/PNG و `data/outputs` به T73 موکول شد؛ صف داخلی Nest با `@nestjs/schedule` است؛ Redis cache و API key و پلن پرداختی در P0 نیستند؛ قرارداد `allowed_analyses`/`allowed_methods` و بدون `futures`/`leverage` ورودی است؛ ستون‌های Postgres `snake_case` و wire `camelCase` است؛ MVP تک‌instance API و بدون SSE است.

انحراف‌ها/تصمیم‌های اجرایی ثبت‌شده:

| موضوع | تصمیم/مشاهده | دلیل و تأثیر |
|---|---|---|
| خروجی `docker compose port` | در Compose v5.6.1 برای portهای expose-only مقدار `:0` چاپ می‌شود. | رفتار compose است، نه publish شدن port. معیار قطعی `docker inspect` و خالی بودن `HostConfig.PortBindings` است؛ این نکته در راهنمای محلی ثبت شده است. |
| پوشش auth در E2E | Playwright ثبت‌نام و redirect ناشناس را پوشش می‌دهد؛ login/refresh/logout با API e2e واقعی و unitهای web پوشش داده می‌شوند. | دامنه T52 فقط register، forecast و unauthorized redirect بود؛ برای جلوگیری از PARTIAL، شاهد API/unit به‌عنوان پوشش مکمل ثبت شد. |
| شناسه لاگ بین سرویس‌ها | worker `jobId` و API `requestId` را log می‌کند؛ یک خط log واحد هر دو را ندارد. | هر سرویس شناسه متناسب خود را دارد و `jobId` در پیام/DB قابل ردیابی است؛ افزودن requestId به worker تغییر رفتار و خارج از T53 بود. |
| `make test-db-down` | این target کل project Compose را پایین می‌آورد (نه فقط سرویس‌های overlay) و volumeها را حفظ می‌کند. | overlay و stack توسعه نام project یکسان دارند. بعد از آن `make up-data` یا `make up` لازم است؛ در بازتولید آمده است. |
| build با `COMPOSE_BUILD_NETWORK=host` | `make up` در این محیط بدون `DOCKER_BUILDKIT=0` با خطای privilege-related متوقف می‌شود. | Compose v5.6.1 برای `build.network: host` به builder کلاسیک نیاز دارد؛ اجرای مستندشده `DOCKER_BUILDKIT=0 make up` سبز شد و در راهنما ثبت شده است. این مورد به رفتار runtime مربوط نیست. |
| `make test-all` | فقط Python legacy + tests/saas، contract و web را اجرا می‌کند. | API، API-DB-E2E، strategies و E2E جداگانه gate شده‌اند؛ ادعای پوشش کامل بدون این تفکیک مطرح نمی‌شود. |
| skip مشاهده‌شده | تنها skip، ماژول integration بدون `TEST_REDIS_URL` است. | با `-o addopts="" -m integration` و Redis واقعی، ۶ تست integration کامل اجرا و سبز شدند؛ skip پنهان یا تست معیوب نیست. |
| E2E فقط Chromium | مطابق دامنه T52. | cross-browser matrix در P0 نبود و ادعای آن نمی‌شود. |

## ۷. محدودیت‌ها و بدهی‌های شناخته‌شده

- **single API instance:** schedulerها و کش پلن in-process هستند؛ scale افقی API و leader election به P2 موکول است.
- **polling به‌جای SSE/WebSocket:** فرانت با backoff polling می‌کند؛ SSE در P2 (T71) است.
- **paid plans:** در MVP فقط پلن free فعال می‌شد؛ T70 بعد از MVP درگاه زرین‌پال (sandbox/production) را با checkout، callback/verify سمت سرور، جدول `payments` و فعال‌سازی idempotent اضافه کرد. قیمت‌ها اکنون تومانی هستند (`price_toman` و `currency=IRT`؛ `pro=190000`). جزئیات در [`SAAS_LOCAL_DEV_FA.md`](../guides/SAAS_LOCAL_DEV_FA.md) بخش ۳۰ است.
- **API key و rate limit:** در T60/T61 اضافه شدند؛ جزئیات در [`SAAS_LOCAL_DEV_FA.md`](../guides/SAAS_LOCAL_DEV_FA.md) بخش‌های ۲۴ و ۲۵ است.
- **backup/retention عملیاتی:** backup/restore منطقی Postgres در T63 و retention دیتابیس در T64 اضافه و با داده‌ی واقعی تست شدند (بخش‌های ۱۲ و ۱۳)؛ حذف کاربر/usage ledger همچنان خارج از دامنه است.
- **نبود observability سنگین و CI:** JSON log و healthcheck هست؛ Prometheus/Grafana/Sentry (T75) باز است. workflow CI در T66 روی GitHub با remote واقعی سبز شده است (run `44054436976`)؛ فقط branch protection باقی مانده است. OpenAPI در T67 اضافه شد و پیش‌فرض خاموش است.
- **OpenAPI اختیاری:** docs فقط با `ENABLE_SWAGGER=true` روی `/api/docs` و `/api/docs-json` سرو می‌شود و در حالت فعال عمومی است (بدون guard)؛ راهنما: [`SAAS_API_FA.md`](../guides/SAAS_API_FA.md).
- **رفتار timeout worker:** sweeper job را `EXPIRED` می‌کند ولی process پایتون را kill نمی‌کند؛ نتیجه دیررس ignore می‌شود.
- **مسیرهای legacy chart/file:** حذف سراسری `matplotlib`/`Pillow` و `data/outputs` تا T73 باقی است؛ worker image از مسیر pure و requirements سبک استفاده می‌کند.
- **E2E فقط Chromium:** Firefox/WebKit و visual regression در P0 نیستند.
- **حالت live داده/خبر:** E2E با fixture و news=off اجرا می‌شود؛ کیفیت/تأخیر منابع live به شبکه و provider وابسته است.
- **همبستگی لاگ:** requestId و jobId در یک خط واحد نیستند (بخش ۶).

## ۸. ریسک‌های باقی‌مانده

از بخش ۱۱ پلن، این موارد هنوز باز هستند:

| ریسک | وضعیت باقی‌مانده | کاهش فعلی |
|---|---|---|
| داده شبکه کند/قطعی در حالت live | باز (خارج از fixture) | timeout منبع، `DATA_UNAVAILABLE`/`UPSTREAM_TIMEOUT`، fixture mode در تست |
| timeout نتواند process را kill کند | باز | sweeper + ignore نتیجه دیررس؛ restart container در incident |
| single API instance | باز تا P2 | مستندسازی محدودیت؛ scale افقی API در P0/P1 انجام نمی‌شود |
| نبود CI/observability | CI سبز، observability باز تا P2 | backup/restore در T63، retention دیتابیس در T64، rate limit در T61، API key در T60 و OpenAPI در T67 اضافه شدند؛ T65 (security review) انجام شد و صفر High/Critical باز دارد؛ T66 روی GitHub سبز شد (run `44054436976`) و فقط branch protection باقی است (بخش ۱۵)؛ observability سنگین (T75) باز است. |
| حذف legacy chart/file | باز تا T73 | worker ایزوله با requirements سبک |
| E2E فقط Chromium | باز تا نیاز واقعی | fixture mode، DB جدا، اجرای مکرر بدون flake مشاهده‌شده |
| secret leak در log/image | کنترل‌شده؛ T65 تأیید کرد | env-only، redaction، non-root/read-only، اسکن history/image و log؛ secret scan خودکار در workflow T66 روی GitHub اجرا شد (run `44054436976`). |

## ۹. بازتولید

```bash
# پیش‌نیاز
make env          # فقط بار اول
make config
# اگر COMPOSE_BUILD_NETWORK=host در infra/.env است:
# DOCKER_BUILDKIT=0 make up

# Python legacy و SaaS
pytest -q
pytest src/signalo/strategies -q
pytest -q tests/saas
python3 scripts/validate_contracts.py

# Python integration با Redis واقعی
make test-db-up
set -a; . infra/.env; set +a
export TEST_REDIS_URL="redis://:${REDIS_PASSWORD}@127.0.0.1:${REDIS_TEST_PORT:-56379}/15"
pytest -q -o addopts="" -m integration tests/saas
make test-db-down
# make test-db-down کل project را پایین می‌آورد؛ برای ادامه:
make up-data   # یا make up برای stack کامل

# API
npm --prefix apps/api run lint
npm --prefix apps/api run test
npm --prefix apps/api run test:e2e
npm --prefix apps/api run build

make test-db-up
make migrate-test
make test-api-auth
make test-db-down
make up-data   # یا make up برای stack کامل

# Web و قرارداد
make test-web
make test-contract
# یا معادل web:
npm --prefix apps/web run verify

# E2E (نیازمند Chromium: make e2e-install)
make test-e2e

# Full gate
make test-all
```

هیچ password، token، cert یا مقدار کامل env در این گزارش چاپ نشده است. برای جزئیات env به [`docs/guides/SAAS_LOCAL_DEV_FA.md`](../guides/SAAS_LOCAL_DEV_FA.md) مراجعه کنید.

## ۱۰. گام‌های بعدی

ترتیب پیشنهادی P1 (طبق بخش ۹ پلن):

1. **T60 — API Key:** جدول و create/list/revoke، نمایش یک‌باره secret.
2. **T61 — Rate limit:** throttler با Redis برای login/register/forecast.
3. **T62 — Retry/backoff + DLQ replay + retention:** جبران خطاهای گذرا و ابزار ops.
4. **T63 — Backup/restore + operations guide:** `pg_dump`/`pg_restore` و runbook — انجام شد و نتیجه در بخش ۱۲ ثبت شده است.
5. **T64 — Retention و نگهداری DB:** حذف نتیجه/job قدیمی با حفظ ledger — انجام شد و نتیجه در بخش ۱۳ ثبت شده است.
6. **T65 — Security review:** IDOR، CSRF/CORS، cookie، header، secret، dependency audit — انجام شد؛ گزارش: [`SAAS_SECURITY_REVIEW_FA.md`](SAAS_SECURITY_REVIEW_FA.md).
7. **T66 — CI pipeline:** workflow و gateها روی GitHub با remote واقعی اجرا و سبز شدند (run `44054436976`)؛ فقط branch protection و آزمون event `pull_request` باقی مانده است (بخش ۱۵).
8. **T67 — OpenAPI:** انجام شد؛ docs فقط با `ENABLE_SWAGGER=true` فعال می‌شود و drift با contracts در تست e2e پوشش داده شده است (بخش ۱۶).

T70 (پرداخت زرین‌پال + قیمت تومانی + رسید ساده) پیاده شده است. بقیه P2 (T71–T75) فقط با شاهد واقعی طبق بخش ۱۲ پلن مجاز است: ترافیک/صف، incident، نیاز درآمدی یا بدهی فنی مستند.

## ۱۱. پیوست فایل‌های کلیدی

| مسیر | توضیح |
|---|---|
| `apps/api/src/modules/auth/` | ثبت‌نام/ورود، JWT، refresh rotation و logout |
| `apps/api/src/modules/metering/` | سهمیه daily/monthly/concurrent/max_candles و ledger |
| `apps/api/src/modules/payments/` | checkout/callback زرین‌پال، verify سمت سرور، فعال‌سازی idempotent و رسید (T70) |
| `apps/api/src/modules/jobs/` | ساخت job، outbox، consumer نتیجه، sweeperهای publish و timeout |
| `apps/api/src/swagger.ts` + `src/common/swagger/` | setup اختیاری OpenAPI، decoratorهای auth/error و schemeهای T67 |
| `apps/api/test/openapi.e2e-spec.ts` | تست spec، security routeها و drift با `contracts/v1` |
| `apps/api/prisma/` | schema، migration و seed پلن‌های free/pro |
| `apps/web/src/app/` | صفحات App Router: auth، dashboard، forecast، result، plans |
| `apps/web/src/components/charts/` | mapper داده چارت و کامپوننت lightweight-charts |
| `apps/web/src/lib/auth-session.ts` | refresh single-flight و access token در memory |
| `apps/web/e2e/` | سناریوهای Playwright ثبت‌نام، forecast تا DONE و not-found |
| `contracts/v1/` | schemaها و fixtureهای wire v1 |
| `src/signalo/forecast_core.py` | محاسبه pure و بدون I/O |
| `src/signalo/saas/worker.py` | حلقه worker، RUNNING/OK/ERROR، ACK و DLQ |
| `src/signalo/saas/streams.py` | Redis Streams، claim و heartbeat |
| `tests/saas/` | unit/contract/integration worker و قرارداد |
| `infra/compose.yml` | stack توسعه، شبکه‌ها، worker read-only و nginx |
| `infra/compose.e2e.yml` | overlay ایزوله E2E با project جداگانه |
| `infra/nginx/` | TLS، routing، headerها و body limit |
| `.github/workflows/ci.yml` | pipeline T66: jobهای python، python-integration، api، web، audit، e2e و aggregator `ci-success` |
| `docs/guides/SAAS_CI_FA.md` | راهنمای CI، cache/artifact، secret scan، branch protection و محدودیت remote |
| `Makefile` | gateها، DB تست، migrate/seed و E2E |
| `docs/guides/SAAS_LOCAL_DEV_FA.md` | راه‌اندازی و عملیات محلی |
| `docs/guides/SAAS_API_FA.md` | راهنمای مصرف‌کننده API، OpenAPI و auth schemeها |
| `docs/plans/SAAS_LAYER_TASKS_FA.md` | دامنه، اولویت، تسک‌ها و معیار پذیرش |

## ۱۲. به‌روزرسانی P1 — T63 (۲۰۲۶-۱۱-۱۶)

این بخش وضعیت بعد از T63 را ثبت می‌کند و جدول فازهای سند پلن را تغییر نمی‌دهد؛ T63 تنها بخشی از P1 است. retention دیتابیس بعداً در T64 اضافه شد (بخش ۱۳).

| مورد | نتیجه |
|---|---|
| `bash -n scripts/db-backup.sh` و `bash -n scripts/db-restore.sh` | PASS |
| `make config` | PASS؛ secret چاپ نشد |
| `BACKUP_DATABASE=signalo_test make backup` | PASS؛ `backups/signalo-signalo_test-20261116T164552Z.dump` با حجم ۲۲۰۵۰ بایت (24K)، مدت ۱s و mode `600`؛ پوشه `700` |
| بررسی `pg_restore --list` روی dump | PASS؛ فرمت CUSTOM و TOC قابل خواندن |
| `make restore-test BACKUP_FILE=...` | PASS؛ `signalo_restore_test` از صفر ساخته شد، `RESTORE_OK` در ۱s |
| تأیید schema و FK بعد از restore | PASS؛ ۹ جدول، ۳ migration اعمال‌شده، صفر ردیف یتیم در `usage_ledger` و `forecast_results` |
| تأیید داده‌ی fixture | PASS؛ UUIDهای user/job/ledger/result/api_key، `status=DONE`، `params_json.symbol=BTCUSDT`، `params_json.candles=500`، `usage_ledger.candles=500`، `cost_units=1`، `period_start=2026-11-01T00:00:00+00`، `schema_version=forecast.v1` و prefix کلید API دقیقاً با source یکسان بودند |
| restore دوم با `--recreate` | PASS؛ idempotent و بدون خطا؛ countهای user/job/usage برابر ۱/۱/۱ |
| `make backup` پیش‌فرض (دیتابیس `signalo`) | PASS؛ `backups/signalo-20261116T165208Z.dump` با حجم ۴۶۹۸۵ بایت (48K)، مدت ۰s |
| restore dump پیش‌فرض | PASS؛ `RESTORE_OK` در ۱s و countهای user/job/result/ledger/API key دقیقاً برابر دیتابیس اصلی (۳/۲/۱/۲/۰) |
| safety rail دیتابیس اصلی | PASS؛ بدون `RESTORE_PRIMARY=1` و همچنین در حالت api/worker روشن، restore رد شد و هیچ دیتابیسی تغییر نکرد |
| dump نامعتبر | PASS؛ archive نامعتبر قبل از هر تغییر DB رد شد و target ساخته نشد |
| cleanup | کاربر و ردیف‌های `t63-` از `signalo_test` حذف شدند؛ `signalo_restore_test` drop شد؛ dumpهای تست از `backups/` حذف شدند. دیتابیس `signalo` بدون ردیف `t63` و با countهای ۳ user، ۲ job، ۱ result و ۲ ledger بدون تغییر ماند. |
| `make test-api-auth` | PASS؛ ۱۰ suite، ۷۴ test |
| `make verify-db` | PASS؛ `DB_VERIFY_OK` |
| `make test-web` | PASS؛ ۲۰ فایل، ۱۳۶ test؛ lint/typecheck/build standalone |
| `make test-e2e` | PASS؛ ۴ test Playwright در ۲۲٫۱s |
| `make test-all` | PASS؛ ۱۹۳ passed، ۱ skipped در ۱۳۳۶٫۳۳s؛ contract ۸۲ passed + ۲۶ بررسی validator؛ web ۲۰ فایل/۱۳۶ test |

مستندات T63:

- [`docs/guides/SAAS_OPERATIONS_FA.md`](../guides/SAAS_OPERATIONS_FA.md) — runbook deploy/rollback، backup/restore، migrate، صف/DLQ، retry/timeout، log، rotate secret، scale worker، incident checklist و cron.
- [`docs/guides/SAAS_LOCAL_DEV_FA.md`](../guides/SAAS_LOCAL_DEV_FA.md) بخش ۲۷ — دستورهای کوتاه backup/restore.
- `scripts/db-backup.sh` و `scripts/db-restore.sh` — backup custom-format، restore امن و safety rail دیتابیس اصلی.
- `Makefile` — targetهای `backup` و `restore-test`.
- `.gitignore` و `.dockerignore` — backupها از git و از build context ایمیج‌ها حذف می‌شوند.

هیچ secret، URL کامل، محتوای dump یا فایل env در این گزارش یا commit نیست. dumpهای تست بعد از ثبت نتایج پاک شده‌اند و backupها هرگز commit نمی‌شوند.

## ۱۳. به‌روزرسانی P1 — T64 (۲۰۲۶-۱۱-۱۶)

این بخش retention دیتابیس را ثبت می‌کند. T64 فقط jobهای terminal قدیمی را حذف می‌کند؛ backup/restore همچنان در T63 است و حذف کاربر/usage ledger در دامنه نیست.

| مورد | نتیجه |
|---|---|
| envهای جدید | `FORECAST_RETENTION_ENABLED`, `FORECAST_RETENTION_DAYS`, `FORECAST_RETENTION_BATCH_SIZE`, `FORECAST_RETENTION_MAX_BATCHES` با بازه‌های ۱–۳۶۵۰، ۱–۵۰۰۰ و ۱–۱۰۰۰ |
| migration | `apps/api/prisma/migrations/20261116180000_add_jobs_retention_index` — index جزئی `jobs_retention_created_at_idx` روی `(created_at) WHERE status IN ('DONE','FAILED','EXPIRED')` |
| migration از DB خالی | PASS؛ `make reset-test-db` هر ۴ migration را روی `signalo_test` اعمال کرد و `make migrate-test` بدون pending بود |
| `npm --prefix apps/api run prisma:validate` | PASS |
| `npm --prefix apps/api run lint` | PASS |
| `npm --prefix apps/api run test` | PASS؛ ۲۳ suite، ۳۱۴ test |
| `npm --prefix apps/api run test:e2e` | PASS؛ ۱۰ test mock |
| `npm --prefix apps/api run build` | PASS |
| `make test-api-auth` | PASS؛ ۱۱ suite، ۷۸ test؛ شامل `jobs-retention.e2e-spec.ts` |
| `make test-web` | PASS؛ ۲۰ فایل، ۱۳۶ test |
| `make test-e2e` | PASS؛ ۴ test Playwright در ۲۲٫۷s؛ retention در overlay با `FORECAST_RETENTION_ENABLED=false` خاموش است |
| `make test-all` | PASS؛ ۱۹۳ passed، ۱ skipped در ۸۰۷٫۲۴s؛ contract ۸۲ passed + ۲۶ بررسی validator؛ web ۲۰ فایل/۱۳۶ test |

### رفتار تأییدشده در E2E

- کاربر `t64-` با ۶ job ساخته شد: سه terminal قدیمی (۴۰ روز)، یک terminal جدید (۵ روز)، یک `QUEUED` قدیمی و یک `RUNNING` قدیمی.
- برای job قدیمی `DONE` یک `forecast_results` و یک `usage_ledger` با `candles=500`، `costUnits=3` و `periodStart` ثابت ساخته شد.
- `sweepOnce(now)` دقیقاً ۳ job قدیمی terminal را حذف کرد؛ `forecast_results` آن با cascade پاک شد؛ `usage_ledger` باقی ماند و `job_id=NULL` شد؛ `candles`/`costUnits`/`periodStart` دست‌نخورده بودند.
- terminal جدید و jobهای `QUEUED`/`RUNNING` قدیمی باقی ماندند.
- اجرای دوباره `sweepOnce(now)` مقدار ۰ برگرداند و idempotent بود.
- `GET /api/forecast` jobهای حذف‌شده را نشان نداد و `GET /api/forecast/:id` برای job حذف‌شده `404 NOT_FOUND` داد.
- cleanup با حذف کاربر `t64-` انجام شد؛ jobها، resultها و ledgerهای باقی‌مانده با cascade پاک شدند.

### EXPLAIN و index

داده‌ی representative در `signalo_test`: ۲۰٬۰۰۰ job با statusهای ترکیبی و تاریخ‌های ۱ ساعت تا ۲۰٬۰۰۰ ساعت گذشته، سپس `ANALYZE jobs`.

- retention قبل از migration: `Bitmap Index Scan` روی status، `Bitmap Heap Scan` و `Sort` با top-N heapsort؛ ۱۱٬۵۶۹ ردیف اسکن و `Execution Time: 13.356 ms`.
- retention بعد از index جزئی: `Index Scan using jobs_retention_created_at_idx` با `Index Cond: (created_at < now() - interval '30 days')` و `Execution Time: 0.362 ms`.
- dashboard: `Index Scan using jobs_user_id_created_at_idx` برای `WHERE user_id = ... ORDER BY created_at DESC LIMIT 20` با `Execution Time: 0.114 ms`.
- `forecast_results` PK روی `job_id` و `usage_ledger.job_id` unique index برای cascade/set-null کافی‌اند.

### لاگ و خطا

- اجرای موفق: `retention_sweep deletedJobs=<n> batches=<n> durationMs=<n> cutoff=<ISO>`.
- خطای interval: `retention_sweep_failed errorName=<name> durationMs=<n>`؛ app crash نمی‌کند.
- هیچ user ID، payload، email یا secret در log نوشته نمی‌شود.

هیچ secret، داده‌ی واقعی کاربر یا env کامل در این بخش نیست.

## ۱۴. به‌روزرسانی P1 — T65 (۲۰۲۶-۱۱-۱۷)

T65 (Security review) انجام شد و گزارش کامل با شواهد در [`SAAS_SECURITY_REVIEW_FA.md`](SAAS_SECURITY_REVIEW_FA.md) است. نتیجه‌ی پذیرش: **هیچ یافته‌ی Critical/High باز وجود ندارد**؛ دو High، یک Medium و یک Low اصلاح شدند و ریسک‌های Medium/Low باقی‌مانده با owner/target ثبت شده‌اند. در زمان T65، T66 (CI) و T67 (OpenAPI) باز بودند. T67 بعداً انجام شد (بخش ۱۶) و T66 روی GitHub سبز شد (بخش ۱۵)؛ فقط branch protection باقی است؛ بنابراین P1 هنوز کامل نیست.

| مورد | نتیجه |
|---|---|
| `npm --prefix apps/api run lint` | PASS |
| `npm --prefix apps/api run test` | PASS؛ ۲۳ suite، ۳۱۵ test (شامل تست جدید JWT-only) |
| `npm --prefix apps/api run test:e2e` | PASS؛ ۱۰ test mock |
| `npm --prefix apps/api run build` | PASS |
| `npm --prefix apps/web run verify` | PASS؛ ۲۰ فایل، ۱۳۶ test؛ lint/typecheck/build standalone |
| `make reset-test-db` و `make migrate-test` | PASS؛ ۴ migration روی دیتابیس خالی و بدون pending |
| `make test-api-auth` | PASS؛ ۱۲ suite، ۸۴ test (شامل `security.e2e-spec.ts`) |
| `make test-e2e` | PASS؛ ۴ test Playwright در ۲۱.۵s و cleanup کامل |
| `npm --prefix apps/api audit --omit=dev --audit-level=high` | PASS؛ ۰ vulnerability |
| `npm --prefix apps/web audit --omit=dev --audit-level=high` | PASS؛ ۰ vulnerability |
| `docker compose ... config --quiet` | PASS؛ بدون چاپ secret |
| manual runtime checks | PASS؛ فقط nginx port، non-root، worker read-only، header/TLS/cookie/body limit/CORS طبق گزارش امنیتی |
| `make test-all` | PASS؛ Python ۱۹۳ passed، ۱ skipped در ۸۳۸٫۶۴s؛ contract ۸۲ passed + ۲۶ validator؛ web ۲۰ فایل/۱۳۶ test |

### یافته‌های اصلاح‌شده

- **SEC-01 (High):** مدیریت API key با `X-API-Key` ممکن بود؛ اکنون `@JwtOnly()` است و API key در `/api/api-keys` پاسخ `403` می‌گیرد تا key لو رفته نتواند key جایگزین بسازد.
- **SEC-02 (High):** `deepmerge-ts@7.1.5` در درخت runtime دارای advisory High بود؛ با override به `8.0.2` و تست Prisma/API/build برطرف شد.
- **SEC-03 (Medium):** Compose برای API صریحاً `NODE_ENV=production` ست می‌کند؛ در نتیجه refresh cookie در production پرچم `Secure` دارد و guardهای production فعال‌اند.
- **SEC-04 (Low):** همه‌ی پاسخ‌های API اکنون `Cache-Control: no-store` دارند.

### محدودیت‌های باقی‌مانده

- access token به‌صورت stateless تا TTL ۹۰۰ ثانیه قابل revoke نیست؛ logout فقط refresh را باطل می‌کند (Low Accepted).
- CSP سخت‌گیرانه برای Web وجود ندارد؛ API CSP دارد و در Web هیچ sink خطرناک XSS پیدا نشد (Medium Accepted، target P2).
- enumeration ایمیل از register-409 و timing login باقی است؛ rate limit کاهش‌دهنده است (Low Accepted، target P2).
- root filesystem برای API/Web نوشتنی است؛ worker read-only و همه non-root هستند (Low Accepted، target P2).
- symbol کاربر در URL ثابت provider اثر می‌گذارد؛ host ثابت است و SSRF به host دلخواه ممکن نیست (Low Accepted، target contract v2).
- rate limit در قطعی Redis fail-open است؛ تصمیم آگاهانه T61 و authorization مستقل است (Low Accepted).
- تلاش‌های API key نامعتبر قبل از throttler رد می‌شوند و rate limit نمی‌گیرند؛ secret ۲۵۶ بیتی brute-force را غیرعملی می‌کند و pre-auth rate limit در P2 است (Low Accepted).
- `pip-audit` نصب نبود و اجرا نشد؛ Trivy/Snyk/image signing هم در T65 الزامی نبود.

## ۱۵. به‌روزرسانی P1 — T66 (۲۰۲۶-۱۱-۱۷)

**وضعیت: CI green on GitHub؛ branch protection pending.** workflow و مستندات CI آماده شدند و اولین اجرای واقعی پس از رفع یک باگ تست (مسیر مطلق fixture در `test_worker.py`) با run `44054436976` روی GitHub سبز شد. تنها معیار باقی‌مانده‌ی T66، فعال‌سازی و آزمون branch protection روی `main` است.

اولین run (`44050823011`) فقط در job `python` قرمز شد؛ علت، مسیر hardcoded `/home/mohammad/...` در `tests/saas/unit/test_worker.py` بود. تست به `signalo.paths.SAMPLE_CRYPTO_CSV` منتقل شد و در commit `fae929b` اصلاح شد. دومین run همه‌ی jobها از جمله `e2e` و `ci-success` را سبز کرد.

### چه چیزی اضافه شد

- [`.github/workflows/ci.yml`](../../.github/workflows/ci.yml) با هفت job: `python`، `python-integration`، `api`، `web`، `audit`، `e2e` و aggregator نهایی `ci-success`.
- [`docs/guides/SAAS_CI_FA.md`](../guides/SAAS_CI_FA.md) شامل جدول jobها، cache/artifact، secret scan، branch protection پیشنهادی، گام‌های بعد از remote و دستورهای معادل محلی.
- بخش کوتاه CI/security gate در [`SAAS_OPERATIONS_FA.md`](../guides/SAAS_OPERATIONS_FA.md) و لینک راهنما در [`docs/README.md`](../README.md) و `README.md` ریشه.
- هیچ dependency جدید، تغییر منطق اپ، deploy/CD یا secret واقعی اضافه نشد.

### jobها و gateها

| job | gate اصلی | dependency |
|---|---|---|
| `python` | `pytest -q`، strategy tests، `tests/saas`، contract validator | — |
| `python-integration` | integration tests با Redis 7 واقعی | — |
| `api` | lint/unit/mock e2e/build + Prisma migrate deploy + seed idempotent + auth e2e با Postgres/Redis واقعی | — |
| `web` | `npm run verify` + بررسی standalone server | — |
| `audit` | `npm audit --omit=dev --audit-level=high` برای API/Web + secret scan | — |
| `e2e` | Playwright Chromium روی Compose project جدا | `python`, `api`, `web` |
| `ci-success` | fail روی `failure`/`cancelled`/`skipped` | همه‌ی jobهای بالا |

cacheها: pip بر اساس دو فایل requirements، npm بر اساس lockfile هر app و مرورگرهای Playwright بر اساس lockfile وب. artifact فقط `apps/web/playwright-report` و `apps/web/test-results` در شکست، با retention هفت روز.

### اعتبارسنجی محلی

| مورد | نتیجه | جزئیات |
|---|---|---|
| YAML workflow | PASS | `yaml.safe_load`؛ jobها: python، python-integration، api، web، audit، e2e، ci-success |
| بررسی ساختاری workflow | PASS | وجود actionهای pin‌شده، serviceها، timeoutها، `needs`ها، مسیر artifact و نبود `${{ secrets.* }}` |
| `actionlint` | PASS | v1.7.12؛ binary موقت در `/tmp`، خارج از repo |
| `act` | NOT RUN | نصب نیست؛ شبیه‌سازی runner محلی انجام نشد |
| API runtime audit | PASS | ۰ vulnerability؛ `npm --prefix apps/api audit --omit=dev --audit-level=high` |
| Web runtime audit | PASS | ۰ vulnerability؛ `npm --prefix apps/web audit --omit=dev --audit-level=high` |
| audit کامل dev (informational) | ثبت شد | API ۹ Moderate، Web ۷ Moderate؛ ۰ High/Critical؛ مطابق Acceptedهای T65 |
| secret scan | PASS | هیچ private key header یا کلید کامل `sgk_...` در فایل‌های tracked پیدا نشد |
| تست منفی secret scan | PASS | با فایل‌های ساختگی در git موقت، هر دو الگو پیدا شدند، فقط نام فایل چاپ شد و exit code غیر صفر بود |
| `make test-all` | PASS | pytest: ۱۹۳ passed، ۱ skipped، ۷ warning در ۹۶۱٫۵۱s؛ contract: ۸۲ passed + ۲۶ validator check؛ web: ۲۰ فایل/۱۳۶ test؛ standalone موجود |
| `pytest src/signalo/strategies -q` | PASS | ۲۱۶ passed، ۱ warning در ۳۰٫۳۶s |
| `pytest -q tests/saas` | PASS | ۱۷۰ passed، ۱ skip (integration بدون Redis) در ۲۲۴٫۲۲s |
| Python integration | PASS | ۶ passed، ۱۷۰ deselected در ۵۰٫۴۹s با Redis 7 واقعی |
| API lint/unit/mock e2e/build | PASS | ۲۳ suite/۳۱۵ test؛ ۱۰ mock e2e؛ build موفق |
| DB reset/migrate/seed | PASS | ۴ migration روی DB خالی؛ seed چند بار تکرار شد و idempotent ماند |
| `make test-api-auth` | PASS | ۱۲ suite/۸۴ test در ۲۰٫۹۶s با Postgres/Redis واقعی |
| `make test-e2e` | PASS | ۴ Playwright test در ۲۶٫۷s؛ پس از اجرا هیچ container/volume/network مربوط به `signalo-e2e` باقی نماند |
| GitHub Actions واقعی | PASS | run [`44054436976`](https://github.com/mohammad-fazeli/signalo/actions/runs/44054436976)؛ همه‌ی ۸ job سبز؛ remote `origin` = `github.com/mohammad-fazeli/signalo` |
| branch protection | NOT APPLIED | branch protection روی `main` فعال نشده است؛ `ci-success` هنوز required check نیست |
| شکست عمدی کل pipeline → red | NOT VERIFIED | با run واقعی قرمز (`44050823011`) مسیر red و سپس fix/green تأیید شد؛ شکست عمدی دستی انجام نشد |

محیط اجرای محلی: Python 3.14.4، Node 24.19.0، Docker 29.9.2 و Compose v5.6.1. workflow عمداً Python 3.12 و Node 22 را pin می‌کند؛ بنابراین اجرای محلی معادل کامل runner نیست.

### Prepared / Verified / Blocked

**آماده‌شده (Prepared):**

- workflow کامل با jobهای مستقل، serviceهای Postgres/Redis، cache، timeout، artifact شکست و aggregator `ci-success`.
- مستندات CI، branch protection پیشنهادی، هشدار مسدود شدن commit مستقیم روی `main` و گام‌های بعد از remote.
- secret scan با حالت fail-closed و عدم چاپ مقدار secret در log.

**تأییدشده (Verified on GitHub):**

- YAML معتبر و `actionlint` سبز.
- همه‌ی gateهای محلی Python/API/Web/audit/integration/E2E سبز.
- runtime audit صفر High/Critical.
- secret scan روی repo فعلی بدون match و مسیر شکست آن با داده‌ی ساختگی تأیید شد.
- اولین run واقعی GitHub Actions با remote `origin` اجرا شد و در run `44054436976` همه‌ی jobها شامل `python`، `python-integration`، `api`، `web`، `audit`، `e2e` و `ci-success` سبز شدند.

**تأیید نشده (Pending):**

- اجرای workflow روی event `pull_request` (run فعلی push به `main` بود).
- آپلود واقعی artifact در شکست Playwright (در run سبز artifact تولید نمی‌شود).
- فعال‌سازی و آزمایش branch protection و required check `ci-success`.
- نصب/اجرای `act`.

### پذیرش T66

| معیار | وضعیت |
|---|---|
| workflow معتبر با jobهای خواسته‌شده | PASS (GitHub) |
| API با Postgres/Redis واقعی، migration/seed و DB e2e | PASS (GitHub) |
| Python legacy/integration و Web gate در workflow | PASS (GitHub) |
| audit runtime High/Critical به‌عنوان gate | PASS (GitHub) |
| Playwright artifact در شکست | Prepared؛ آپلود واقعی در شکست تأیید نشد |
| `ci-success` تنها check قابل‌الزام | PASS در run؛ branch protection اعمال نشده |
| مستندات branch protection و remote limitation | PASS |
| merge بدون CI سبز ممکن نباشد | **NOT VERIFIED** — branch protection فعال نشده است |
| نبود secret در workflow/docs/artifact | PASS (اسکن محلی + audit job) |

نتیجه: T66 از نظر CI سبز است، اما تا فعال‌سازی و آزمون branch protection، «Done» علامت نمی‌خورد.

### محدودیت‌های باقی‌مانده

- branch protection روی `main` فعال نیست؛ commit مستقیم هنوز ممکن است.
- event `pull_request` هنوز واقعاً اجرا نشده است.
- artifact شکست Playwright در GitHub runner واقعاً آپلود/بازیابی نشده است.
- `act` نصب نیست؛ اجرای محلی runner انجام نشد.
- Docker layer cache بین اجراهای GitHub پایدار نیست؛ فقط cacheهای pip/npm/Playwright فعال‌اند.
- Playwright فقط Chromium را پوشش می‌دهد.
- `pip-audit` به‌دلیل نبود lock/pin در requirements، gate نیست و اجرا نشد (P2).

## ۱۶. به‌روزرسانی P1 — T67 (۲۰۲۶-۱۱-۱۷)

**وضعیت: Done (محلی).** OpenAPI/Swagger به‌صورت opt-in اضافه شد و هیچ رفتار API، contract v1، auth، rate limit یا صفحه‌ی Web تغییر نکرد.

### چه چیزی اضافه شد

- dependency دقیق `@nestjs/swagger@11.4.6` در `apps/api/package.json` و `package-lock.json`؛ `swagger-ui-dist@5.32.8` به‌صورت transitive آمد و جداگانه نصب نشد. چون نسخه‌ی 11.4.6 وابسته به `js-yaml@5.2.1` آسیب‌پذیر است، override محدود `@nestjs/swagger -> js-yaml@5.4.1` اضافه شد؛ `npm audit --omit=dev --audit-level=high` بعد از آن ۰ vulnerability داد.
- `apps/api/src/swagger.ts`: `DocumentBuilder` با title/version/server و سه scheme: `bearer`، `api-key` (`X-API-Key`) و `refresh-cookie` (cookie `signalo_refresh`).
- `ENABLE_SWAGGER` در `EnvConfig`/`validateEnv` با strict boolean و پیش‌فرض `false`؛ فقط `true` فعال می‌کند. `infra/.env.example` و `setup-env.ts`/`setup-auth-env.ts` صریحاً false دارند.
- `main.ts` بعد از `configureApp(app)` فقط در صورت true بودن flag، `setupSwagger(app)` را صدا می‌زند.
- `apps/api/src/common/swagger/`: `ApiAuth` (bearer + api-key)، `ApiJwtAuth` (فقط bearer) و `ApiStandardErrors`/`ApiErrorResponse` با نمونه‌های envelope.
- `@ApiProperty`/`@ApiPropertyOptional` روی DTOهای auth، forecast/list، subscription و API key؛ enum/min/max/pattern/default/exampleها با contract هم‌خوان‌اند.
- `@ApiTags`/`@ApiOperation`/`@ApiBody`/`@ApiParam`/`@ApiQuery` و response exampleها در auth، me، plans، subscriptions، usage، forecast، api-keys و health.
- `apps/api/test/openapi.e2e-spec.ts` با ۱۴ تست هدفمند: تولید spec، HTML UI، security schemeها، مسیرها، security هر route، مثال‌ها، نبود secret/config و drift با contract.
- `apps/api/test/app.e2e-spec.ts` تست 404 بودن `/api/docs` و `/api/docs-json` در حالت خاموش؛ `jest-e2e.json` هر دو فایل را اجرا می‌کند.
- مستندات: [`SAAS_API_FA.md`](../guides/SAAS_API_FA.md)، بخش OpenAPI در [`SAAS_LOCAL_DEV_FA.md`](../guides/SAAS_LOCAL_DEV_FA.md) و [`SAAS_OPERATIONS_FA.md`](../guides/SAAS_OPERATIONS_FA.md)، لینک در [`docs/README.md`](../README.md) و `README.md`، و به‌روزرسانی [`STRUCTURE.md`](../STRUCTURE.md).

### رفتار و امنیت

| مورد | نتیجه |
|---|---|
| `ENABLE_SWAGGER=false` | هیچ route docs ثبت نمی‌شود؛ `/api/docs` و `/api/docs-json` هر دو `404` با envelope `NOT_FOUND` |
| `ENABLE_SWAGGER=true` | `/api/docs` → `200 text/html` و `/api/docs-json` → `200 application/json` با title `Signalo API` و version `1.0.0` |
| auth schemeها | `bearer` (http/bearer/JWT)، `api-key` (header `X-API-Key`) و `refresh-cookie` (cookie `signalo_refresh`) |
| routeهای کاربر | `/api/me`، `/api/me/usage`، `/api/subscriptions` و `/api/forecast` هر دو bearer و api-key را نشان می‌دهند |
| API key management | `/api/api-keys` و `/api/api-keys/{id}` فقط `bearer` دارند و `api-key` در spec آن‌ها نیست |
| routeهای عمومی | `auth/register`، `auth/login`، `plans` و `health` هیچ security requirement ندارند |
| refresh/logout | فقط scheme `refresh-cookie` دارند، بدون bearer |
| route داخلی/test-only | هیچ‌کدام در spec نیستند؛ تست مسیرهای `test-only` و `/docs` را رد می‌کند |
| secret/config | spec شامل `JWT_ACCESS_SECRET`، `DATABASE_URL`، `REDIS_URL` یا کلید کامل `sgk_...` نیست؛ مثال API key فقط placeholder دارد |

هشدار: `SwaggerModule` خارج از guardهای Nest سرو می‌شود؛ در حالت فعال، docs عمومی است. این محدودیت در راهنمای API و operations ثبت شده است.

### drift با contract

`apps/api/test/openapi.e2e-spec.ts` فایل `contracts/v1/forecast-request.schema.json` را می‌خواند و component واقعی forecast request را (بدون وابستگی به نام ثابت) پیدا می‌کند. این موارد مقایسه می‌شوند:

- `required`های سطح بالا (بدون `session`)؛
- enumهای `market`، `timeframe`، `analysis`، `method` و `session`؛
- `minItems`/`maxItems`/`uniqueItems` آرایه‌های analysis و method؛
- `minLength`/`maxLength`/`pattern` نماد؛
- `type=integer`، `minimum=100` و `maximum=5000` برای `candles`؛
- `default=utc` و optional بودن session.

نتیجه: **PASS**؛ هیچ drift بین DTO/OpenAPI و contract v1 وجود ندارد. این تست بخشی از `npm --prefix apps/api run test:e2e` است و در CI (T66) هم از همین مسیر اجرا می‌شود.

### gateهای اجراشده

| دستور | نتیجه | جزئیات |
|---|---|---|
| `DATABASE_URL=... npm --prefix apps/api run prisma:validate` | PASS | schema معتبر؛ مقدار DATABASE_URL ساختگی بود |
| `npm --prefix apps/api run lint` | PASS | بدون warning |
| `npm --prefix apps/api run test` | PASS | ۲۳ suite، ۳۲۱ test |
| `npm --prefix apps/api run test:e2e` | PASS | ۲ suite، ۲۵ test (۱۱ app + ۱۴ openapi) |
| `npm --prefix apps/api run build` | PASS | Nest build |
| `make test-db-up && make reset-test-db && make migrate-test && make test-api-auth` | PASS | ۴ migration، seed idempotent، ۱۲ suite و ۸۴ test با Postgres/Redis واقعی |
| `make test-db-down` | PASS | container/network تست پاک شد |
| `make test-web` | PASS | lint/typecheck/test/build standalone |
| `make test-contract` | PASS | ۶ schema، ۸ valid، ۱۸ invalid، ۲۶ بررسی |
| `npm --prefix apps/api audit --omit=dev --audit-level=high` | PASS | ۰ vulnerability؛ `js-yaml` آسیب‌پذیر با override محدود به 5.4.1 پین شد |

### وضعیت P1

T67 تکمیل شد و T66 روی GitHub سبز شد (run `44054436976`)، اما **P1 هنوز کامل نیست**: branch protection فعال نشده و event `pull_request` واقعاً اجرا نشده است. بنابراین علامت P1 تا بسته شدن این دو مورد «کامل» نیست.

### محدودیت‌های باقی‌مانده T67

- docs در حالت فعال عمومی است و guard ندارد؛ محدودسازی شبکه/nginx مسئولیت اپراتور است.
- Swagger UI سفارشی سنگین، theme، CSP جداگانه و SDK/codegen خارج از دامنه‌اند.
- spec از DTOها تولید می‌شود؛ propertyهای جدید باید decorator صریح داشته باشند (plugin خودکار استفاده نشد).
- drift test فقط forecast request را با contract مقایسه می‌کند؛ schemaهای response نتیجه از طریق contract validator جداگانه پوشش داده می‌شوند.
- هیچ snapshot کامل spec نگه‌داری نمی‌شود تا تغییرات آینده به‌صورت هدفمند بررسی شوند.

هیچ token، API key، cookie، password یا مقدار کامل env در این گزارش، spec، مثال‌ها یا commit نیست.
