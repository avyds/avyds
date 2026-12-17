# راهنمای CI و branch protection — لایه SaaS (T66)

این سند pipeline GitHub Actions، gateهای امنیتی، artifactهای شکست، check نهایی `ci-success` و وضعیت branch protection اعمال‌شده روی `main` را توضیح می‌دهد. فایل workflow: [`.github/workflows/ci.yml`](../../.github/workflows/ci.yml).

> **وضعیت (#23، 2026-12-16): gateهای supply-chain در job `audit` فعال شدند** — `pip-audit` پین‌شده روی `requirements.txt` + `requirements-worker.txt` (حل‌شده، بدون baseline)، پین SHA کامل همه‌ی actionها با `persist-credentials: false` برای همه‌ی checkoutها، و secret scan گسترده‌تر روی فایل‌های tracked (فقط نام فایل + برچسب الگو چاپ می‌شود). جزئیات در بخش‌های ۲، ۳ («جزئیات `audit`») و ۸.
>
> **وضعیت (#22، 2026-12-16): branch protection روی `main` فعال و راستی‌آزمایی شده است.**
> در 2026-12-16 با `PUT /repos/avyds/avyds/branches/main/protection`، check الزامی `ci-success` (با `strict: true`) و `enforce_admins: true` اعمال شد؛ `GET` بعدی همین مقادیر را نشان می‌دهد و آزمون push مستقیم commit خالی روی `main` با خطای `GH006` رد شد (SHA ریموت `4a1f70f...` بدون تغییر ماند؛ جزئیات در بخش ۵). سابقه تاریخی T66: اولین run واقعی پس از رفع یک باگ تست (مسیر fixture در `test_worker.py`) با run [`44054436976`](https://github.com/mohammad-fazeli/signalo/actions/runs/44054436976) سبز شده بود.

## ۱. دامنه

- workflow فقط gateهای موجود repo را روی GitHub runner اجرا می‌کند؛ deploy/CD، registry، Kubernetes و ابزار سنگین SAST/DAST/Trivy/Snyk در دامنه نیستند.
- هیچ secret واقعی در workflow نیست. مقادیر Postgres/Redis در job `api` صرفاً credentialهای disposable و ثابت CI هستند و فقط داخل همان job و دیتابیس موقت استفاده می‌شوند.
- فایل `infra/.env` فقط داخل runner توسط `make env` ساخته می‌شود، در `.gitignore` است و هرگز به artifact آپلود نمی‌شود.
- workflow از `pull_request` (نه `pull_request_target`) استفاده می‌کند و permission آن فقط `contents: read` است.

## ۲. trigger، permission و concurrency

| مورد | مقدار |
|---|---|
| نام | `CI` |
| اجرا | push روی `main`، همه‌ی `pull_request`ها و `workflow_dispatch` |
| permission | `contents: read` (بدون write، بدون secret) |
| concurrency | `ci-${{ github.workflow }}-${{ github.ref }}` با `cancel-in-progress: true` |
| env سراسری | `CI=true`، `NEXT_TELEMETRY_DISABLED=1` |
| runner | همه‌ی jobها `ubuntu-latest` |
| پین actionها (#23) | همه‌ی `uses:` با SHA کامل commit پین شده‌اند و کامنت نسخه (major فعلی) کنارشان است؛ هیچ ref متغیری (برچسب major) در workflowها نیست. به‌روزرسانی: resolve برچسب با `gh api repos/{owner}/{repo}/commits/{tag}`، راستی‌آزمایی SHA و جایگزینی در همان PR؛ هرگز برنگردید به برچسب متغیر |
| credential توکن checkout (#23) | همه‌ی stepهای `actions/checkout` در `ci.yml` و `deploy-staging.yml` با `persist-credentials: false` اجرا می‌شوند؛ هیچ jobی به credential توکار push نیاز ندارد. اگر روزی jobای push کند، آن استثنا باید صریح، مستند و محدود به همان job باشد |

`cancel-in-progress` فقط اجرای قبلی همان ref را لغو می‌کند؛ بنابراین push جدید روی یک PR از ادامه‌ی اجرای قدیمی و اشغال بی‌دلیل runner جلوگیری می‌کند.

## ۳. jobها

| job | timeout | needs | چه چیزی اجرا می‌شود | cache |
|---|---:|---|---|---|
| `python` | ۴۰ دقیقه | — | `ruff check .` (نسخه پین‌شده، issue #58)، `pytest -q` (fast)، `pytest src/signalo/strategies -q`، `pytest -q tests/saas`، `python scripts/validate_contracts.py`، و در پایان step جدا `pytest -q -o addopts="" -m "slow"` با timeout ۲۵ دقیقه | pip با `requirements.txt` + `requirements-dev.txt` |
| `python-integration` | ۱۵ دقیقه | — | `pytest -q -o addopts="" -m integration tests/saas` با Redis 7 واقعی روی `127.0.0.1:6379/15` | pip با دو فایل requirements |
| `api` | ۳۰ دقیقه | — | Prisma generate، lint، unit، mock e2e، build، migrate deploy، seed (دو بار برای اثبات idempotency)، auth/DB e2e | npm با `apps/api/package-lock.json` |
| `web` | ۲۰ دقیقه | — | `npm --prefix apps/web run verify` و بررسی وجود `apps/web/.next/standalone/server.js` | npm با `apps/web/package-lock.json` |
| `audit` | ۲۰ دقیقه | — | audit runtime npm در High/Critical، `pip-audit` پین‌شده روی requirements حل‌شده (#23)، audit کامل dev به‌صورت informational، secret scan گسترده روی فایل‌های tracked | pip با `requirements.txt` + `requirements-worker.txt` (فقط setup-python)؛ `npm audit` از lockfile کار می‌کند |
| `e2e` | ۴۵ دقیقه | `python`, `api`, `web` | Playwright Chromium، `make env`، `make test-e2e` روی Compose project جدا | npm با lockfile وب + cache مرورگرهای Playwright |
| `ci-success` | ۵ دقیقه | همه‌ی jobهای بالا | aggregator نهایی برای branch protection | ندارد |

jobهای `python`، `python-integration`، `api`، `web` و `audit` موازی‌اند. `e2e` عمداً بعد از سه gate اصلی شروع می‌شود تا در صورت شکست سریع، هزینه‌ی build/آزمون مرورگر پرداخت نشود. `ci-success` همیشه (`if: always()`) اجرا می‌شود تا بتواند شکست dependencyها را گزارش کند.

### جزئیات `python`

Python 3.12 نصب می‌شود، سپس:

```bash
python -m pip install --upgrade pip
pip install -r requirements-dev.txt
pip install -e .
ruff check .                      # lint پایتون؛ نسخه پین‌شده در requirements-dev.txt
pytest -q
pytest src/signalo/strategies -q
pytest -q tests/saas
python scripts/validate_contracts.py
pytest -q -o addopts="" -m "slow"   # step جدا با timeout ۲۵ دقیقه
```

`pytest -q` به‌دلیل `addopts = "-m 'not integration and not slow'"` تست‌های integration و slow را deselect می‌کند؛ integration در job جدا با Redis و slow در step صریح انتهای همین job اجرا می‌شوند.

### جزئیات `python-integration`

service:

```yaml
redis:
  image: redis:7-alpine
  ports: ["6379:6379"]
  options: --health-cmd "redis-cli ping" ...
```

سپس با `TEST_REDIS_URL=redis://127.0.0.1:6379/15` و `-o addopts=""` مارکر integration صریحاً اجرا می‌شود. این job به `python` وابسته نیست تا موازی بماند.

### جزئیات `api`

serviceها:

- `postgres:16-alpine` با کاربر/پسورد/دیتابیس `signalo`/`signalo`/`signalo_test` و healthcheck `pg_isready`.
- `redis:7-alpine` با healthcheck `redis-cli ping`.

envهای job:

```yaml
DATABASE_URL: postgresql://signalo_runtime:<ci-only>@127.0.0.1:5432/signalo_test?schema=public
DIRECT_URL: postgresql://signalo:signalo@127.0.0.1:5432/signalo_test?schema=public
AUTH_TEST_DATABASE_URL: postgresql://signalo_runtime:<ci-only>@127.0.0.1:5432/signalo_test?schema=public
RUNTIME_DB_USER: signalo_runtime
RUNTIME_DB_PASSWORD: <ci-only>
AUTH_TEST_REDIS_URL: redis://127.0.0.1:6379/15
```

از #21 اتصال runtime/test با نقش کم‌مجوز `signalo_runtime` است و `DIRECT_URL` اتصال
owner فقط برای bootstrap/migrate/seed قدم‌های پایین؛ پسوردهای CI disposable و فقط
داخل همین job معتبرند.

ترتیب:

1. `npm ci --prefix apps/api`
2. `npm --prefix apps/api run prisma:generate`
3. `npm --prefix apps/api run lint`
4. `npm --prefix apps/api run test`
5. `npm --prefix apps/api run test:e2e` (mock)
6. `npm --prefix apps/api run build`
7. `npm --prefix apps/api run prisma:migrate:deploy` (اول bootstrap نقش runtime با owner از طریق `DIRECT_URL`، بعد migrationها)
8. `npm --prefix apps/api run prisma:seed`
9. همان seed دوباره برای اثبات idempotent بودن
10. `npm --prefix apps/api run db:verify-runtime` — اثبات #21: اتصال نقش runtime کار می‌کند ولی `DROP TABLE` برای آن permission denied است (probe در تراکنش rollback‌شده)
11. `npm --prefix apps/api run test:e2e:auth` (DB/Redis واقعی، با اتصال runtime)

هیچ migration یا seed روی دیتابیس توسعه یا production اجرا نمی‌شود؛ دیتابیس service container disposable است و با پایان job از بین می‌رود.

### جزئیات `web`

```bash
npm ci --prefix apps/web
npm --prefix apps/web run verify   # lint + typecheck + vitest + next build
test -f apps/web/.next/standalone/server.js
```

E2E در این job اجرا نمی‌شود؛ `e2e` job جدا با Docker Compose دارد.

### جزئیات `audit`

- gate اصلی npm: `npm --prefix apps/api audit --omit=dev --audit-level=high` و همان برای `apps/web`. طبق T65، runtimeها صفر High/Critical دارند.
- audit کامل (شامل dev) با `continue-on-error: true` اجرا می‌شود؛ Moderateهای dev که T65 پذیرفته است باعث قرمز شدن pipeline نمی‌شوند.
- gate پایتون (#23): `pip-audit==2.10.1` (نسخه پین‌شده) در یک venv ایزوله زیر `RUNNER_TEMP` نصب می‌شود و با `--strict` روی هر دو فایل `requirements.txt` و `requirements-worker.txt` اجرا می‌شود؛ pip-audit هر دو فایل را به‌صورت union حل می‌کند (شامل dependencyهای انتقالی؛ برای نمونه قیدهای بازه‌ای به آخرین نسخه سازگار حل می‌شوند و قید `pandas>=2.0,<3` فایل worker روی union غالب است). `--strict` یعنی خطای جمع‌آوری اطلاعات هر dependency هم gate را قرمز می‌کند (fail closed). نصب ابزار در env جدا از env پروژه انجام می‌شود تا dependencyهای خود pip-audit با dependencyهای پروژه قاطی نشوند.
  - شواهد محلی #23 (2026-12-16): روی درخت تمیز، هم نصب واقعی union در venv موقت و اجرای env-mode و هم حالت حل‌شده با `--strict -r` برای هر دو فایل نتیجه «No known vulnerabilities found» دادند؛ پس **هیچ baselineای وجود ندارد و gate سخت‌گیرانه (strict) است**. برای اثبات قرمز شدن gate، یک فایل requirements موقت با نسخه آسیب‌پذیر شناخته‌شده پین شد و همان دستور pip-audit با exit code 1 و ده‌ها مورد آسیب‌پذیری تمام شد (fixture پس از آزمون حذف شد و commit نشد).
  - رویه baseline (فقط وقتی آسیب‌پذیری فعلی با ارتقای امن رفع نمی‌شود): در همان PR یک فایل tracked به نام `.github/pip-audit-baseline.txt` ساخته شود؛ هر خط آن فقط شناسه آسیب‌پذیری باشد و step برای هر شناسه یک `--ignore-vuln` بفرستد؛ بالای هر شناسه کامنتی با دلیل توجیه (چرا فعلاً قابل قبول است)، مالک بررسی و تاریخ بازبینی بعدی نوشته شود؛ ترجیح همیشه ارتقای dependency است و baseline فقط پل موقت تا نسخه fixدار. چرخش baseline: در هر PRای که requirements را دست می‌زند (و دست‌کم دوره‌ای) baseline بدون `--ignore-vuln`ها دوباره اجرا شود؛ شناسه‌ای که دیگر match نمی‌شود یا نسخه fixدارش در محیط حل‌شده آمده است باید از baseline حذف شود؛ baseline کهنه با شناسه‌های بی‌مورد نباید نگه داشته شود.
- secret scan گسترده (#23):
  - فقط فایل‌های **tracked** را با `git grep` (بدون حساسیت به بزرگی/کوچکی حروف، `-lIiE`، `-- .`) بررسی می‌کند؛ فایل‌های untracked محلی (مثل گزارش‌های موقت) اسکن نمی‌شوند و gate را trip نمی‌کنند.
  - فقط **نام فایل + برچسب الگو** را چاپ می‌کند، نه خط match و نه خود مقدار؛ بنابراین secret واقعی در log عمومی چاپ نمی‌شود. در صورت match، job با exit code 1 قرمز می‌شود. خطای خود `git grep` (غیر از «بدون match») هم fail closed است.
  - الگوها (به ترتیب برچسب در log): headerهای private key؛ کلید کامل `sgk_`؛ انتساب کلیدهای حساس (نام شامل PASSWORD/PASSWD/SECRET/TOKEN/API_KEY) با مقدار hex بلند (دست‌کم ۳۲ کاراکتر hex)؛ همان انتساب حساس با مقدار literal بلند (دست‌کم ۲۰ کاراکتر)؛ انتساب‌های `.env`-شکل در ابتدای خط با مقدار الفبایی‌عددی بلند (دست‌کم ۳۲ کاراکتر)؛ کلیدهای سبک OpenAI (`sk-` و ادامه بلند)؛ شناسه کلید دسترسی AWS؛ توکن‌های GitHub. regex کامل همه الگوها در بخش ۷ آمده است.
  - شکل الگوها placeholderها را نادیده می‌گیرد: مقدار خالی، placeholderهای `__...__` در `.env.example`، placeholderهای `<...>` مستندات، ارجاع متغیر شل (`$...`)، میان‌یابی f-string (آکولاد)، fixtureهای تست نقل‌قول‌شده با فاصله در دو سوی `=` و کلمات literal کوتاه (مثل کلماتی که اسکریپت‌ها به‌جای مقدار چاپ می‌کنند) match نمی‌شوند. مقادیر جعلی `testonly-...` در `tests/saas/unit/test_runtime_db_env.py` به همین شکل‌ها زیر آستانه می‌مانند؛ آن فایل از اسکن حذف نشده است.
  - اثبات محلی #23: یک فایل موقت tracked با انتساب حساس و مقدار hex ساختگی ۶۴کاراکتری ساخته و staged شد؛ اسکن آن را با نام فایل و برچسب الگو گرفت (exit 1) و مقدار در خروجی نبود؛ سپس fixture حذف و اسکن روی درخت تمیز سبز شد.

### جزئیات `e2e`

1. `npm ci --prefix apps/web`
2. `cd apps/web && npx playwright install --with-deps chromium`
3. `make env` — ساخت `infra/.env` با secretهای تصادفی و موقت
4. `make test-e2e`

`make test-e2e` خودش Compose project جدا `signalo-e2e`، دیتابیس disposable، fixture mode، HTTP 8080 روی loopback و nginx-e2e را مدیریت می‌کند. بعد از اجرا trap آن project را down و volumeها را پاک می‌کند.

جزئیات #29: `nginx-e2e` فقط روی `127.0.0.1:${E2E_HTTP_PORT:-8080}` bind می‌شود و سرویس `nginx` اصلی در overlay پروفایل opt-in به نام `e2e-off` دارد تا در E2E هرگز بالا نیاید. رمزهای seed‌شده‌ی `E2E_ADMIN_PASSWORD`/`E2E_CUSTOMER_PASSWORD` literal و tracked نیستند؛ target آن‌ها را per-run با `openssl rand -hex 24` تولید، در فایل موقت gitignored به نام `infra/.env.e2e.XXXXXX` (حالت 600) می‌نویسد و به Compose و Playwright export می‌کند و trap در پایان فایل را حذف می‌کند. چون job CI همین `make test-e2e` را اجرا می‌کند، رفتار CI از نظر مراحل تغییری نکرده و فقط رمزها دیگر ثابت/قابل‌حدس نیستند؛ اگر openssl نباشد و مقادیر از قبل export نشده باشند، target با پیام مشخص fail-fast می‌شود. اجرای مستقیم overlay/Playwright بدون این envها هم در لایه‌های compose (`:?`)، seed و `helpers.ts` fail-fast است.

در شکست، فقط این مسیرها آپلود می‌شوند:

```yaml
name: playwright-artifacts
path: |
  apps/web/playwright-report
  apps/web/test-results
if-no-files-found: ignore
retention-days: 7
```

هیچ env، secret، dump دیتابیس یا `infra/.env` آپلود نمی‌شود؛ فایل موقت رمزهای E2E (issue #29) هم جزو artifactها نیست و trap قبل از پایان job آن را حذف می‌کند. لاگ Compose هم آپلود نمی‌شود تا احتمال نشت secret در artifact از بین برود.

### جزئیات `ci-success`

- `needs: [python, python-integration, api, web, audit, e2e]`
- `if: always()`
- اگر هر dependency نتیجه‌ی `failure`، `cancelled` یا `skipped` داشته باشد، step اول با `contains(needs.*.result, ...)` شکست می‌خورد.
- فقط وقتی همه موفق باشند، پیام موفقیت چاپ می‌شود.

این job تنها check الزامی branch protection است (اعمال‌شده در #22، 2026-12-16). با این کار افزودن job جدید به workflow نیازی به تغییر required checkها ندارد؛ فقط کافی است job جدید در `needs` و شرط aggregator اضافه شود.

## ۴. cache، artifact و retry

| مورد | سیاست |
|---|---|
| pip | `actions/setup-python` cache با hash دو فایل requirements (jobهای `python`/`python-integration` با requirements متنی+dev و job `audit` با هر دو فایل runtime) |
| npm | `actions/setup-node` cache با lockfile مربوط به هر app |
| Playwright | `actions/cache` روی `~/.cache/ms-playwright` با hash lockfile وب؛ در mismatch، `playwright install` نسخه‌ی لازم را نصب می‌کند |
| Docker build | cache پایدار layer بین runnerها وجود ندارد؛ در هر اجرا imageهای `signalo-api`, `signalo-web`, `signalo-worker` دوباره build می‌شوند. cache npm/pip/Playwright فقط بخشی از هزینه را کم می‌کند. این محدودیت تا افزودن registry یا buildx cache backend باقی است. |
| artifact | فقط Playwright report/results در شکست، ۷ روز |
| retry | retry دستی با «Re-run failed jobs» در GitHub. Playwright در `CI=true` خودش `retries=1` دارد (تنظیم `playwright.config.ts`). هیچ retry مخفی برای pytest/Jest وجود ندارد. |
| timeout | هر job timeout مستقل دارد؛ job گیرکرده runner را تا ابد اشغال نمی‌کند. |

## ۵. gate امنیتی و branch protection اعمال‌شده روی `main` (#22)

پیش‌نیازهای فعال‌سازی (remote واقعی GitHub، اجرای سبز workflow روی `main` و دیده‌شدن نام check `ci-success`) تا 2026-12-16 برقرار بودند و branch protection در همان تاریخ در قالب #22 اعمال شد.

تنظیمات اعمال‌شده برای `main` (2026-12-16):

- Require status checks to pass before merging؛ check موردنیاز: `ci-success` با `strict: true`.
- Require branches to be up to date before merging (`strict: true`).
- `enforce_admins: true`؛ حتی adminها هم ملزم‌اند و bypass ندارند.
- `required_pull_request_reviews: null`؛ هیچ تعداد approveای تحمیل نشده است (تصمیم #22: review count ابداع نشود). در پاسخ `GET` این فیلد (و `restrictions: null`) برنمی‌گردد.
- `required_linear_history: false` و `required_conversation_resolution: false` (سند قبلی درباره conversation resolution ساکت بود).
- Block force pushes (`allow_force_pushes: false`).
- Block deletions (`allow_deletions: false`).

Payload اعمال‌شده با `gh api` (2026-12-16، #22؛ هیچ secretای در این سند نیست):

```bash
gh api \
  --method PUT \
  -H "Accept: application/vnd.github+json" \
  -H "X-GitHub-Api-Version: 2022-11-28" \
  /repos/avyds/avyds/branches/main/protection \
  --input - <<'JSON'
{
  "required_status_checks": {
    "strict": true,
    "contexts": ["ci-success"]
  },
  "enforce_admins": true,
  "required_pull_request_reviews": null,
  "restrictions": null,
  "required_linear_history": false,
  "allow_force_pushes": false,
  "allow_deletions": false,
  "required_conversation_resolution": false
}
JSON
```

نکته‌ها:

- `strict: true` همان «Require branches to be up to date» است؛ PR باید پیش از merge روی آخرین `main` باشد و `ci-success` روی همان head سبز شده باشد.
- چون `required_pull_request_reviews: null` اعمال شد، `dismiss_stale_reviews` و `require_code_owner_reviews` موضوعیت ندارند و در پاسخ `GET` برنمی‌گردند.
- `allow_force_pushes: false` و `allow_deletions: false` force-push و حذف branch را می‌بندند.
- `enforce_admins: true` حتی adminها را هم ملزم می‌کند و bypass وجود ندارد. تغییر این مقدار باید آگاهانه، مستند و با تاریخ در همین بخش ثبت شود.
- نمونه پیشنهادی قبلی `required_approving_review_count: 1` و `dismiss_stale_reviews: true` بود؛ در اعمال #22 عمداً `null` گذاشته شد تا review count ابداع نشود (repo تک‌مالکه و نویسنده PR نمی‌تواند PR خودش را approve کند). اگر در آینده approval الزامی شود، باید صریح و مستند تصمیم‌گیری شود؛ تا آن زمان gate عملی همان `ci-success` الزامی + رد push مستقیم است (شواهد پایین).
- GitHub Rulesets جایگزین مدرن branch protection است؛ در این سند همان API کلاسیک branch protection توصیف شده است.

### شواهد راستی‌آزمایی (#22، 2026-12-16)

- قبل از اعمال: `GET /repos/avyds/avyds/branches/main/protection` برگرداند `404` با پیام `Branch not protected`.
- `PUT` با payload بالا موفق بود.
- `GET` بعد از اعمال نشان داد: `required_status_checks.contexts=["ci-success"]` و `strict=true` (شامل check `ci-success`)، `enforce_admins.enabled=true`، `allow_force_pushes.enabled=false`، `allow_deletions.enabled=false`، `required_conversation_resolution.enabled=false`؛ `required_pull_request_reviews` و `restrictions` در پاسخ برنمی‌گردند (همان `null` ارسالی).
- آزمون push مستقیم (ایمن): در worktree موقت روی `origin/main` در `4a1f70fe49e4744d031bece6f7d0751f685a4a6c` یک commit خالی محلی (`aee721659f0a7d41430185852d0c74a430ba182a`) ساخته و `git push origin HEAD:main` تلاش شد. ریموت آن را رد کرد: `GH006: Protected branch update failed` و `Required status check "ci-success" is expected` (`protected branch hook declined`). SHA `main` روی ریموت قبل و بعد هر دو `4a1f70fe49e4744d031bece6f7d0751f685a4a6c` ماندند؛ یعنی بدون تغییر. worktree موقت حذف شد و commit آزمایشی هرگز به ریموت نرسید.

> **اثر عملی:** push مستقیم commit روی `main` رد می‌شود (شواهد بالا)؛ توسعه باید روی branch جدا و از مسیر PR انجام شود و merge فقط پس از سبز شدن `ci-success` روی head به‌روز PR ممکن است. این وضعیت در 2026-12-16 در قالب #22 خواسته و اعمال شد.

## ۶. وضعیت remote و گام‌های بعد از push

وضعیت فعلی:

- remote `origin` = `github.com/avyds/avyds` است (در زمان نگارش #22، `git ls-remote origin` برای `main` به `4a1f70f...` رسید).
- `main` روی GitHub push شده و run تاریخی [`44054436976`](https://github.com/mohammad-fazeli/signalo/actions/runs/44054436976) با موفقیت کامل شد.
- اولین run (`44050823011`) فقط در job `python` قرمز شد؛ علت مسیر hardcoded fixture در `tests/saas/unit/test_worker.py` بود و در commit `fae929b` اصلاح شد.
- `act` نصب نیست؛ بنابراین شبیه‌سازی کامل runner محلی انجام نشد.
- branch protection روی `main` در 2026-12-16 در قالب #22 فعال و با `GET` و آزمون push مستقیم راستی‌آزمایی شده است (بخش ۵).
- وضعیت T66 از **CI green / branch protection pending** به **CI green / branch protection active (#22)** تغییر کرد؛ جزئیات تاریخی runها برای حفظ سابقه دست‌نخورده می‌مانند.

گام‌های باقی‌مانده:

1. هر تغییر معنادار روی branch جدا + PR انجام شود. run واقعی event `pull_request` برای PR مستندات #22 نتیجه‌اش در خود PR گزارش می‌شود؛ در این سند پیش از اجرا سبز اعلام نشده است.
2. تنظیمات بخش ۵ اعمال شده‌اند (2026-12-16). هر تغییر آینده در protection باید در همان بخش با تاریخ ثبت شود.
3. باقی‌مانده اختیاری: یک PR آزمایشی با یک تست عمداً شکسته ساخته شود و تأیید شود `ci-success` قرمز می‌شود؛ سپس تغییر برگردانده شود. این تنها راه تأیید واقعی red/green است و در #22 انجام نشد (آزمون #22، `GET` و رد push مستقیم بود).
4. مسیر توسعه از این پس branch جدا + PR است؛ push مستقیم به `main` رد می‌شود و admin bypass وجود ندارد (`enforce_admins: true`).

## ۷. دستورهای معادل محلی

از ریشه‌ی repo:

```bash
# Python legacy + SaaS + contract + web (بدون API و E2E)
make test-all

# Python integration با Redis
# پیش‌نیاز: Redis در دسترس روی 127.0.0.1:6379
TEST_REDIS_URL=redis://127.0.0.1:6379/15 \
  pytest -q -o addopts="" -m integration tests/saas

# Python slow (آموزش مدل/smoke؛ همان step صریح CI)
pytest -q -o addopts="" -m "slow"

# API
npm --prefix apps/api run lint
npm --prefix apps/api run test
npm --prefix apps/api run test:e2e
npm --prefix apps/api run build

# API auth/DB e2e با Postgres/Redis واقعی
make test-db-up
make migrate-test
make test-api-auth
make test-db-down

# Web
npm --prefix apps/web run verify
test -f apps/web/.next/standalone/server.js

# Audit
npm --prefix apps/api audit --omit=dev --audit-level=high
npm --prefix apps/web audit --omit=dev --audit-level=high
npm --prefix apps/api audit || true
npm --prefix apps/web audit || true

# pip-audit پین‌شده (#23، همان step در job audit؛ venv ایزوله موقت)
python -m venv /tmp/pip-audit-venv
/tmp/pip-audit-venv/bin/pip install "pip-audit==2.10.1"
/tmp/pip-audit-venv/bin/pip-audit --strict -r requirements.txt -r requirements-worker.txt

# Secret scan گسترده (#23، همان الگوهای workflow؛ فقط نام فایل‌ها چاپ می‌شود
# و نبود match یعنی exit code 1 برای git grep)
git grep -lIiE -e '-----BEGIN (RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----' -- .
git grep -lIiE -e 'sgk_[a-f0-9]{16}_[a-f0-9]{64}' -- .
git grep -lIiE -e '[A-Z0-9_]*(PASSWORD|PASSWD|SECRET|TOKEN|API_KEY)[A-Z0-9_]*=[A-F0-9]{32,}' -- .
git grep -lIiE -e '[A-Z0-9_]*(PASSWORD|PASSWD|SECRET|TOKEN|API_KEY)[A-Z0-9_]*=[A-Za-z0-9][A-Za-z0-9_.\-]{19,}' -- .
git grep -lIiE -e '^[A-Z][A-Z0-9_]{2,}=[A-Za-z0-9]{32,}' -- .
git grep -lIiE -e 'sk-[A-Za-z0-9_-]{20,}' -- .
git grep -lIiE -e '(AKIA|ASIA)[A-Z0-9]{16}' -- .
git grep -lIiE -e 'gh[pousr]_[A-Za-z0-9]{30,}' -- .

# E2E
make env        # فقط اگر infra/.env وجود ندارد
make test-e2e

# اعتبارسنجی YAML
python3 - <<'PY'
import yaml
for path in ('.github/workflows/ci.yml', '.github/workflows/deploy-staging.yml'):
    with open(path, encoding='utf-8') as f:
        data = yaml.safe_load(f)
    assert data and 'jobs' in data and data.get('permissions') == {'contents': 'read'}
    print(path + ': valid YAML, jobs:', ', '.join(data['jobs']))
PY
```

توجه: `make test-all` شامل API و E2E نیست. همچنین `make test-api-auth` به `make test-db-up` و `make migrate-test` نیاز دارد و خودش seed idempotent را اجرا می‌کند.

## ۸. اعتبارسنجی انجام‌شده و محدودیت‌ها

- YAML با `yaml.safe_load` معتبر است و jobهای `python`، `python-integration`، `api`، `web`، `audit`، `e2e` و `ci-success` را دارد.
- `actionlint v1.7.12` روی workflow اجرا شد و بدون خطا/هشدار تمام شد (binary موقت در `/tmp`، خارج از repo).
- `act` نصب نیست؛ اجرای محلی runner انجام نشد.
- GitHub Actions واقعی روی push به `main` اجرا شد: run [`44054436976`](https://github.com/mohammad-fazeli/signalo/actions/runs/44054436976) با همه‌ی ۸ job سبز. اولین run (`44050823011`) به‌دلیل fixture path قرمز شده بود و پس از fix سبز شد.
- branch protection در 2026-12-16 (#22) فعال شد و با `GET` (شامل `contexts=["ci-success"]`، `strict=true`، `enforce_admins=true`) و آزمون push مستقیم ردشده (`GH006`، SHA ریموت بدون تغییر) راستی‌آزمایی شد؛ شواهد در بخش ۵.
- event `pull_request`: PR مستندات #22 اولین شاهد ثبت‌شده در این تغییر است؛ نتیجه CI آن در PR گزارش می‌شود و تا پیش از اجرا در این سند سبز اعلام نمی‌شود.
- local manual gates با Python 3.14.4 و Node 24.19.0 اجرا می‌شوند؛ workflow نسخه‌های Python 3.12 و Node 22 را pin می‌کند. نتیجه‌ی محلی معادل کامل runner نیست و این تفاوت در گزارش T66 ثبت شده است.
- Playwright فقط Chromium است؛ cross-browser matrix در دامنه‌ی T52/T66 نیست.
- Docker layer cache بین اجراها پایدار نیست؛ cacheهای npm/pip/Playwright پوشش اصلی هستند.
- از #23: `pip-audit==2.10.1` gate سخت job `audit` است (`--strict` روی union حل‌شده هر دو requirements؛ بدون baseline). اجرای محلی روی درخت تمیز سبز بود و فایل موقت با نسخه آسیب‌پذیر پین‌شده gate را قرمز کرد (جزئیات در «جزئیات `audit`»). requirements همچنان lockfile ندارند؛ قیدها بازه‌ای‌اند و pip-audit آن‌ها را هنگام حل به نسخه‌های مشخص تبدیل می‌کند، پس نتیجه به تاریخ حل وابسته است — این محدودیت در #23 رفع نشده و فقط gate روی محیط حل‌شده اضافه شده است.
- از #23: همه‌ی `uses:` در هر دو workflow با SHA کامل پین شده‌اند (همان majorهای قبلی) و با `gh api` راستی‌آزمایی شدند؛ grep روی workflowها هیچ ref متغیر `@v…`ای نشان نمی‌دهد و همه‌ی checkoutها `persist-credentials: false` دارند.
- از #23: secret scan گسترده روی درخت تمیز سبز است (از جمله `.env.example` و fixtureهای `testonly-...` بدون حذف فایل از اسکن) و انتساب حساس ساختگی با مقدار hex بلند در فایل tracked موقت را فقط با نام فایل گرفت (exit 1، بدون چاپ مقدار)؛ fixture پس از آزمون حذف شد.

## ۹. سیاست secret

- هیچ `${{ secrets.* }}` در workflow نیست.
- هیچ فایل `infra/.env`، cert، dump یا token در repo/artifact نیست.
- credentialهای `signalo/signalo` در serviceهای `api` فقط disposable CI هستند و نباید در محیط واقعی استفاده شوند.
- اگر secret scan موردی پیدا کرد، فقط نام فایل را نشان می‌دهد؛ خود secret را در issue/chat/log کپی نکنید. ابتدا secret را rotate کنید، سپس تاریخچه را بررسی کنید.
