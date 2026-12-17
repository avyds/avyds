# راهنمای عملیات لایه SaaS سیگنالو (T63)

این runbook برای اپراتور stack سیگنالو است: deploy، migrate، backup/restore، بررسی صف، DLQ، retry/timeout، log، rotate secret، scale worker و چک‌لیست incident. همه دستورها از ریشه‌ی repo و روی همان hostی اجرا می‌شوند که Compose بالا است.

> این سند فقط عملیات single-instance فعلی را پوشش می‌دهد. HA، autoscaling API، PITR/WAL و backup Redis خارج از دامنه‌اند (بخش ۱۹).

## ۱. دامنه و پیش‌فرض‌ها

- تنها ورودی بیرونی `nginx` روی پورت‌های 80/443 است. `api`، `web`، `worker`، `postgres` و `redis` هیچ published port ندارند.
- `postgres` منبع حقیقت داده است: کاربر، subscription، job، result و usage ledger. `redis` فقط صف/stream، rate-limit و heartbeat است.
- یک API instance داریم؛ schedulerهای publish، timeout و result consumer داخل همان process اجرا می‌شوند.
- worker بدون port، با filesystem خواندنی و قابل scale است؛ قرارداد آن با API فقط Redis Streams است.
- همه‌ی سرویس‌های long-running سقف منابع (حافظه/CPU/PID) و `cap_drop: [ALL]` دارند و Redis سقف `--maxmemory` دارد (issue #28، بخش ۲۱)؛ یک کانتینر runaway فقط خودش را OOM/throttle می‌کند، نه کل میزبان مشترک را.
- فایل env عملیاتی `infra/.env` است و هرگز commit یا چاپ نمی‌شود. `infra/.env.example` فقط placeholder دارد.
- `infra/certs/` شامل TLS است و در `.gitignore` قرار دارد. `backups/` و `*.dump` هم از T63 ignore شده‌اند.

مسیرهای مرجع:

- معماری و جریان job: [`../STRUCTURE.md`](../STRUCTURE.md)
- راه‌اندازی محلی و خطاهای رایج: [`SAAS_LOCAL_DEV_FA.md`](SAAS_LOCAL_DEV_FA.md)
- تعریف سرویس‌ها و محدودیت شبکه: [`../../infra/compose.yml`](../../infra/compose.yml)
- قرارداد wire: [`../../contracts/README.md`](../../contracts/README.md)
- گزارش امنیتی T65 و ریسک‌های پذیرفته‌شده: [`../reports/SAAS_SECURITY_REVIEW_FA.md`](../reports/SAAS_SECURITY_REVIEW_FA.md)

## ۲. Deploy و update

اصل کار: **forward-fix**. migration و deploy باید همیشه به سمت جلو قابل تکرار باشند؛ down migration نداریم.

```bash
cd /srv/signalo

# ۱) وضعیت فعلی و بکاپ قبل از هر تغییر
make ps
make backup

# ۲) ساخت imageهای جدید
make build

# ۳) اعمال migrationها و seed idempotent
make migrate

# ۴) بالا آوردن/به‌روزرسانی سرویس‌ها و انتظار برای healthcheck
make up
```

نکته‌ها:

- استیجینگ `signalo.avyd.ir` (nginx هاست + overlay لوپ‌بک + CD گیت‌هاب) مسیر جدا دارد: [`SAAS_STAGING_FA.md`](SAAS_STAGING_FA.md). روی آن سرور به‌جای `make up` خالی از `scripts/deploy-staging.sh` استفاده کنید. اتصال CD با کلید هاست پین‌شده (`infra/staging-host-known-hosts`، بررسی fail-closed قبل از connect) و کاربر غیرروت `signalo-deploy` با `authorized_keys` محدود به اجرای همان اسکریپت است؛ چک‌لیست جابه‌جایی/روتیشن در بخش ۶ سند استیجینگ است.
- deploy تک‌نمونه است (issue #33): `scripts/deploy-staging.sh` با `flock` روی `/run/lock/signalo-deploy.lock` قفل می‌گیرد، پس deploy دستی و CI هم‌زمان نمی‌دوند و دومی صف می‌شود (انتظار پیش‌فرض ۳۰ دقیقه). دلیل انتظار به‌جای شکست سریع: deploy دوم روی همان درخت تازه‌ی pull‌شده اجرا می‌شود و با خطای مبهم هم‌زمانی متوقف نمی‌شود. override: `DEPLOY_LOCK_WAIT` و `DEPLOY_LOCK_FILE`.
- `make up` خودش `make certs` و `make migrate` را هم اجرا می‌کند؛ در updateهای کنترل‌شده ترتیب بالا صریح‌تر است.
- `make migrate` سرویس یک‌بارمصرف `migrate` را با `prisma migrate deploy` و `prisma db execute --file prisma/seed.sql` اجرا می‌کند. seed با `ON CONFLICT DO UPDATE` idempotent است.
- migrationها باید additive باشند تا در فاصله‌ی بین migrate و بالا آمدن نسخه‌ی جدید، نسخه‌ی قبلی هم بتواند کار کند. حذف/تغییر نام ستون در یک deploy انجام نمی‌شود.
- اگر build در این host به شبکه‌ی host نیاز دارد (طبق `COMPOSE_BUILD_NETWORK=host` در env)، از `DOCKER_BUILDKIT=0 make build` و `DOCKER_BUILDKIT=0 make up` استفاده کنید. جزئیات در [`SAAS_LOCAL_DEV_FA.md`](SAAS_LOCAL_DEV_FA.md) بخش ۲۱.

### `scripts/update-deploy.sh` — update و redeploy یک‌مرحله‌ای روی سرور

این اسکریپت برای سروری است که checkout را خودش به‌روز می‌کند و می‌خواهد در یک اجرا build، migrate و health-verify انجام دهد. سه مسیر را از هم جدا کنید:

| مسیر | چه‌وقت | چه می‌کند |
|---|---|---|
| `make up` | کار محلی/روی سرور با دسترسی عادی به شبکه | از درخت فعلی: `certs` + `migrate` + `up -d --wait`؛ git را به‌روز نمی‌کند و proxy انتخاب نمی‌کند |
| `./scripts/update-deploy.sh` | سروری که دسترسی خروجی‌اش فقط از proxy است و می‌خواهید branch فعلی هم fetch شود | proxy + fetch/ff-only + build + migrate + up --wait + health verify |
| `scripts/deploy-staging.sh` (و CD گیت‌هاب) | مسیر رسمی استیجینگ `signalo.avyd.ir` با nginx هاست و overlay لوپ‌بک | pull ff-only، backup (اگر Postgres بالا باشد)، build، migrate، up --wait، health |

```bash
# روی سرور، داخل checkout، با کاربری که به Docker دسترسی دارد (معمولاً root)
./scripts/update-deploy.sh
CHECK_ONLY=1 ./scripts/update-deploy.sh    # فقط proxy + fetch + compose preflight
```

چه می‌کند (به ترتیب): یک proxy خروجی قابل استفاده انتخاب و دسترسی GitHub/npm/PyPI/Debian را بررسی می‌کند (یا اگر proxy تنظیم نشده باشد دسترسی مستقیم را می‌آزماید)؛ commit جدید همان branch فعلی را fetch و worktree را fast-forward می‌کند؛ imageهای api/web/worker/migrate را build می‌کند (proxy فقط build arg است)؛ سرویس یک‌بارمصرف migrate/seed را اجرا می‌کند؛ postgres/redis را با compose فعلی recreate و healthy می‌کند و بعد stack را `up -d --wait` بالا می‌آورد؛ در پایان health ‏nginx و API را داخل کانتینرها verify می‌کند.

متغیرهای محیطی:

| متغیر | پیش‌فرض | کاربرد |
|---|---|---|
| `PROXY_URL` | خالی | یک proxy صریح |
| `UPDATE_DEPLOY_PROXIES` | خالی | لیست کاندیدهای proxy با ترتیب اولویت، جداشده با فاصله/کاما؛ مثال `http://proxy-a:3128 http://proxy-b:8888` |
| `GIT_FETCH_URL` | URL ‏origin | fetch از URL صریح (مثلاً مخزن خصوصی) |
| `CHECK_ONLY` | `0` | فقط proxy/fetch/compose preflight؛ بدون تغییر worktree/image/container |
| `ALLOW_DIRTY` | `0` | اجازه به تغییرات tracked محلی (توصیه نمی‌شود) |
| `GIT_RESET_HARD` | `0` | reset branch به remote (مخرب) |

اگر هیچ‌کدام از `PROXY_URL`/`UPDATE_DEPLOY_PROXIES` تنظیم نشده باشد، دسترسی مستقیم آزمایش می‌شود و در صورت شکست اسکریپت با پیام راهنما متوقف می‌شود. این متغیرها **در `infra/.env` نوشته نشوند**: `HTTP(S)_PROXY` آن فایل env زمان اجرای worker برای دیتای بازار است، نه proxy ابزار deploy. اسکریپت هیچ proxyای را در `infra/.env`، `.git/config` یا Docker daemon ذخیره نمی‌کند و در پایان پاک می‌کند.

گاردها:

- `flock` روی `${TMPDIR:-/tmp}/signalo-update-deploy.lock` (issue #33): دو اجرای هم‌زمان ممکن نیست و اجرای دوم فوراً با خطا متوقف می‌شود (صف نمی‌شود؛ برخلاف `deploy-staging.sh`).
- tracked worktree باید تمیز باشد (`ALLOW_DIRTY=1` برای override).
- اسکن نشت proxy در imageها بعد از build؛ در صورت نشت stack بالا نمی‌آید.
- اگر `infra/.env` نباشد ولی volume ‏`<project>_pgdata` وجود داشته باشد، به‌جای تولید secret تازه متوقف می‌شود (secret جدید یعنی قفل شدن داده‌ی Postgres فعلی).
- upgrade درجای env قدیمی pre-#21 با `scripts/ensure-runtime-db-env.sh`.
- قبل از migrate، postgres/redis با compose فعلی healthy می‌شوند (همان گارد issue #28 follow-up در `deploy-staging.sh`).

محدودیت‌ها: backup خودکار نمی‌گیرد (قبل از اجرا `make backup` بگیرید)، فقط branch فعلی را deploy می‌کند و overlay استیجینگ (`compose.staging.yml`) را اعمال نمی‌کند. برای این مسیر عمداً target ‏Makefile اضافه نشده است: `make` کاربر اجراکننده را عوض نمی‌کند و کنار `make up` بودن یک target دوم، مرز مسیر local و مسیر deploy سرور را مبهم می‌کند؛ `make up` همان runbook محلی می‌ماند.

### health check بعد از deploy

```bash
make ps
curl -k -fsS https://localhost/api/health
curl -k -fsS https://localhost/api/health/ready
curl -k -fsS https://localhost/healthz
```

انتظار:

- `docker compose ps` همه‌ی سرویس‌ها را `healthy`/`running` نشان دهد؛ `migrate` یک‌بارمصرف است و نباید بالا بماند.
- `/api/health/ready` سبز باشد (کاوش داخلی DB و Redis). پاسخ عمداً فقط وضعیت کلی `{ "status": "ready" | "not_ready" }` است؛ اگر ناسالم بود، برای تشخیص وابستگی از `make health-data` و وضعیت containerهای `postgres`/`redis` استفاده کنید. نتیجه تا `HEALTH_READY_CACHE_TTL_MS` (پیش‌فرض ۵ ثانیه) cache می‌شود، پس بعد از رفع مشکل ممکن است probe بعدی کمی دیرتر سبز شود؛ healthcheck ‏Compose هر ۱۰ ثانیه با retries اجرا می‌شود.
- `worker` healthy باشد (heartbeat در Redis).
- فقط nginx پورت منتشرشده داشته باشد:

```bash
docker compose --env-file infra/.env -f infra/compose.yml ps --format 'table {{.Service}}\t{{.Ports}}'
```

## ۳. Rollback

سه سطح rollback داریم و ترتیب ترجیح این است:

1. **Forward-fix با commit جدید:** سریع‌ترین و کم‌ریسک‌ترین راه برای باگ‌های کوچک.
2. **بازگشت به image/commit قبلی:** اگر نسخه‌ی جدید مشکل جدی دارد و migration additive بوده است.

   ```bash
   git log --oneline -10
   git checkout <previous-good-sha>
   DOCKER_BUILDKIT=0 make build
   make up
   ```

   بعد از تثبیت، با `git checkout main` و یک commit جدید (revert یا fix) به مسیر اصلی برگردید. روی server حل‌شده در detached HEAD نمانید.

3. **Restore دیتابیس:** آخرین راه‌حل و فقط وقتی داده خراب شده یا migration غیرقابل forward-fix است. هر نوشتن بعد از زمان backup از دست می‌رود.

قواعد rollback:

- **down migration اجرا نکنید.** schema باید با نسخه‌ی قبلی سازگار بماند؛ در غیر این صورت restore تنها گزینه است.
- قبل از rollback دیتابیس را متوقف کنید: `docker compose --env-file infra/.env -f infra/compose.yml stop api worker`.
- اگر migration جدید ستون/جدول اضافه کرده، نسخه‌ی قبلی معمولاً با ignore کردن آن کار می‌کند؛ اگر ستون حذف/تغییر کرده، rollback برنامه بدون restore ممکن نیست.
- بعد از restore، `make migrate` را اجرا کنید تا migrationهای جدیدتر از dump اعمال شوند.
- داده‌ی Redis (صف، rate-limit، heartbeat) جزو backup نیست و در restore دیتابیس بازنمی‌گردد.

## ۴. Backup

### اجرای عادی

```bash
make backup
```

پیش‌فرض‌ها:

- دیتابیس: `POSTGRES_DB` (معمولاً `signalo`).
- مسیر: `backups/` در ریشه‌ی repo.
- فرمت: `pg_dump -Fc` (custom format).
- نام فایل: `signalo-YYYYmmddTHHMMSSZ.dump`؛ برای دیتابیس غیر از `signalo`، نام دیتابیس هم در filename می‌آید.
- permission: پوشه `700`، فایل `600`.
- dump با temp file در همان پوشه ساخته و بعد به‌صورت atomic rename می‌شود؛ در خطا temp پاک می‌شود.
- بعد از dump، با `pg_restore --list` اعتبار TOC بررسی می‌شود؛ listing در log چاپ نمی‌شود.
- بعد از rename، sidecar با نام `signalo-<timestamp>.dump.sha256` (خروجی `sha256sum`) به‌صورت atomic نوشته و بلافاصله دوباره بررسی می‌شود. `scripts/db-restore.sh` قبل از هر DROP/restore همین checksum را validate می‌کند (بخش ۵).
- در پایان هر backup موفق، `scripts/db-backup-prune.sh` پوشه را هرس می‌کند (۷ روزانه/۴ هفتگی/۱۲ ماهانه؛ بخش «نگهداری»).

### دیتابیس تست یا مسیر دیگر

```bash
BACKUP_DATABASE=signalo_test make backup
BACKUP_DIR=/srv/signalo-backups make backup
```

متغیرهای قابل override: `ENV_FILE`، `COMPOSE_FILE`، `BACKUP_DIR`، `BACKUP_DATABASE`. اسکریپت نام دیتابیس را با `^[A-Za-z0-9_]+$` اعتبارسنجی می‌کند.

### بررسی فایل

```bash
ls -lh backups/
docker compose --env-file infra/.env -f infra/compose.yml exec -T postgres \
  pg_restore --list < backups/signalo-<timestamp>.dump | head -n 20
```

### نگهداری و انتقال

- backup فقط **Postgres** است. Redis، `infra/.env` و TLS certificate در آن نیستند؛ برای آن‌ها رویه‌ی جدا لازم است (Redis backup خارج از T63 است).
- dump شامل داده‌ی حساس است: email، password hash (Argon2)، API key hash، پارامتر/نتیجه‌ی job. آن را فقط روی storage محدود نگه دارید.
- قبل از انتقال off-host، ترجیحاً رمزنگاری کنید. مثلاً با `age` یا `gpg` و passphrase خارج از shell history:

  ```bash
  age -p -o /srv/signalo-backups/signalo-<timestamp>.dump.age backups/signalo-<timestamp>.dump
  rsync -a /srv/signalo-backups/signalo-<timestamp>.dump.age backup-host:/srv/backups/signalo/
  ```

  روش دقیق بستگی به ابزار و policy سازمان دارد؛ password/passphrase را در command line یا cron ننویسید.
- retention فایل backup (خودکار، issue #33): بعد از هر backup موفق، `scripts/db-backup-prune.sh` حداکثر ۲۳ dump نگه می‌دارد: ۷ نسخه‌ی روزانه، ۴ هفتگی و ۱۲ ماهانه. این با retention دیتابیس (بخش ۱۵) فرق دارد.
  - سن نسبت به **جدیدترین dump** حساب می‌شود، نه ساعت سیستم؛ جدیدترین dump هرگز حذف نمی‌شود.
  - فقط فایل‌هایی با نام‌گذاری خود backup (`signalo-<db?>-<timestamp>.dump`) و sidecar `.sha256` متناظرشان کاندید حذف‌اند؛ کپی رمزنگاری‌شده/دستی یا هر فایل دیگر دست نمی‌خورد.
  - preview بدون حذف:
    ```bash
    BACKUP_DIR=/root/srv/signalo-backups ./scripts/db-backup-prune.sh --dry-run
    ```
  - overrideها: `BACKUP_RETENTION_DAILY`، `BACKUP_RETENTION_WEEKLY`، `BACKUP_RETENTION_MONTHLY` و `BACKUP_PRUNE_DISABLED=1`.
- حداقل یک نسخه باید off-host باشد (کپی offsite در بخش ۱۴).
- فایل backup را در git نگذارید. `/backups/` و `*.dump` در `.gitignore` هستند.

## ۵. Restore

> **Checksum اجباری (issue #33):** `scripts/db-restore.sh` قبل از هر تغییر دیتابیس، sidecar `<dump>.sha256` را بررسی می‌کند. اگر sidecar نباشد، فرمت آن خراب باشد یا hash نخواند، restore با پیام روشن (`RESTORE_FAILED: ...`) و exit غیرصفر متوقف می‌شود و **هیچ DROP یا restore‌ای انجام نمی‌شود**. فقط برای dumpهای قدیمیِ بدون sidecar می‌توانید صریحاً `RESTORE_SKIP_CHECKSUM=1` بدهید (آخرین راه؛ dump دست‌کاری‌شده با sidecar موجود همچنان رد می‌شود). بعد از checksum، همان بررسی TOC با `pg_restore --list` هم انجام می‌شود.

### ۵.۱. تمرین روی دیتابیس خالی (توصیه‌شده برای هر backup مهم)

```bash
make restore-test BACKUP_FILE=backups/signalo-<timestamp>.dump
```

این target دیتابیس `signalo_restore_test` را با `--recreate --yes` از صفر می‌سازد. برای نام دیگر:

```bash
make restore-test BACKUP_FILE=backups/signalo-<timestamp>.dump RESTORE_TEST_DB=signalo_restore_check
```

معنای گزینه‌ها:

- `--target-db <name>`: اجباری.
- `--create`: اگر دیتابیس وجود ندارد بسازد.
- `--recreate`: دیتابیس تست را با `DROP DATABASE ... WITH (FORCE)` پاک و دوباره بسازد؛ برای دیتابیس اصلی `RESTORE_PRIMARY=1` لازم است و `FORCE` استفاده نمی‌شود.
- `--yes`: بدون prompt.
- `--help`: راهنما.

بررسی بعد از restore (نمونه):

```bash
docker compose --env-file infra/.env -f infra/compose.yml exec -T postgres sh -c '
  PGPASSWORD="$POSTGRES_PASSWORD" psql -U "$POSTGRES_USER" -d signalo_restore_test -c "
    SELECT count(*) AS users FROM users;
    SELECT count(*) AS jobs FROM jobs;
    SELECT count(*) AS results FROM forecast_results;
    SELECT count(*) AS ledger FROM usage_ledger;
  "
'
```

### ۵.۲. Restore در production (هشدار)

**قبل از restore، API و worker را متوقف کنید.** نوشتن هم‌زمان روی دیتابیس باعث خطای restore یا داده‌ی ناسازگار می‌شود. اینکار downtime دارد و داده‌ی بعد از زمان backup از دست می‌رود.

```bash
cd /srv/signalo

# ۱) در صورت امکان، از وضعیت فعلی هم یک backup بگیرید (حتی اگر خراب باشد، برای بررسی).
make backup

# ۲) نویسنده‌ها را متوقف کنید؛ Postgres و Redis باید بالا بمانند.
docker compose --env-file infra/.env -f infra/compose.yml stop api worker

# ۳) restore دیتابیس اصلی. script وجود سرویس‌های api/worker را هم چک می‌کند.
RESTORE_PRIMARY=1 ./scripts/db-restore.sh \
  backups/signalo-<timestamp>.dump \
  --target-db signalo --recreate --yes

# ۴) migrationهای جدیدتر از dump را اعمال کنید (اگر dump قدیمی است).
make migrate

# ۵) سرویس‌ها را برگردانید و health را چک کنید.
make up
curl -k -fsS https://localhost/api/health/ready
```

اگر `--target-db` برابر `POSTGRES_DB` باشد و `RESTORE_PRIMARY=1` ست نشده باشد، script refuse می‌کند.

### ۵.۳. restore دستی (بدون script)

برای دیتابیس موجود:

```bash
docker compose --env-file infra/.env -f infra/compose.yml exec -T postgres sh -c '
  PGPASSWORD="$POSTGRES_PASSWORD" pg_restore \
    --clean --if-exists --no-owner --no-privileges --exit-on-error \
    -U "$POSTGRES_USER" -d signalo
' < backups/signalo-<timestamp>.dump
```

این همان دستوری است که script اجرا می‌کند. dump از stdin خوانده می‌شود و داخل container کپی نمی‌شود. برای ساخت دیتابیس خالی از `psql -d postgres -c 'CREATE DATABASE ...'` استفاده کنید؛ نام دیتابیس را validate کنید و آن را مستقیم از ورودی نامعتبر در SQL نگذارید.

### ۵.۴. تأیید داده بعد از restore

حداقل این‌ها را بررسی کنید:

```bash
# migrationها و جدول‌ها
docker compose --env-file infra/.env -f infra/compose.yml exec -T postgres sh -c '
  PGPASSWORD="$POSTGRES_PASSWORD" psql -U "$POSTGRES_USER" -d signalo -c "
    SELECT count(*) FROM _prisma_migrations WHERE finished_at IS NOT NULL;
    SELECT to_regclass('"'"'public.jobs'"'"'), to_regclass('"'"'public.usage_ledger'"'"');
  "
'
```

- تعداد کاربر/job/result/ledger با منبع سازگار باشد.
- FKها سالم باشند؛ `usage_ledger.job_id` برای jobهای موجود حفظ شده باشد.
- `SELECT 1` بعد از restore توسط script انجام می‌شود، اما بررسی business data با اپراتور است.
- بعد از restore، API را بالا بیاورید و یک login/forecast ساده را در محیط غیرproduction تست کنید.

## ۶. Migrate

- **قبل از هر migrate یک backup بگیرید:** `make backup`.
- migration در سرویس جداگانه `migrate` اجرا می‌شود و بخشی از startup عادی API نیست:

  ```bash
  make migrate
  ```

  این target اول image API را build می‌کند، سپس `npm run prisma:migrate:deploy` و `npm run prisma:seed` را در سرویس `migrate` اجرا می‌کند.
- migrationهای Prisma در `apps/api/prisma/migrations/` هستند. وضعیت اعمال‌شده در `_prisma_migrations` است.
- seed پلن‌ها idempotent است و اجرای دوباره duplicate نمی‌سازد.
- در شکست migration:
  1. خروجی `make migrate` و log سرویس را بخوانید: `docker compose --env-file infra/.env -f infra/compose.yml logs migrate`.
  2. migration نیمه‌کاره را با SQL دستی «تعمیر» نکنید مگر با بررسی دقیق `_prisma_migrations`.
  3. سناریوی ترجیحی: یک migration جدید forward-fix بنویسید و دوباره `make migrate` بزنید.
  4. اگر داده خراب شده، restore آخرین backup و سپس migrate است؛ هشدار از دست رفتن داده را بپذیرید.
- `prisma migrate reset` یا `make reset-test-db` فقط برای دیتابیس تست است و روی production ممنوع است.

### چک‌لیست migrationهای پرخطر (issue #56)

قبل از merge و قبل از هر deploy، برای migrationی که روی **جدول موجود و populated** کار می‌کند (index/constraint جدید، ستون جدید، تغییر نوع/نام/حذف ستون، `SET NOT NULL`) این چک‌لیست را کامل کنید:

- [ ] SQL migration را خط‌به‌خط خوانده‌اید و عملیات قفل‌ساز (`CREATE INDEX` بدون `CONCURRENTLY`، `ALTER TABLE ... RENAME/DROP`، `SET NOT NULL` مستقیم) را علامت زده‌اید؟
- [ ] index جدید روی جدول بزرگ/پرحجم با `CREATE INDEX CONCURRENTLY` و **بیرون از تراکنش Prisma** ساخته می‌شود (pre-step دستی + migration `IF NOT EXISTS`/no-op)؟
- [ ] تغییر ستون به‌صورت expand → contract است و rename یا تغییر نوع در یک step انجام نمی‌شود؟
- [ ] backup تازه دارید؟ (`deploy-staging.sh` قبل از migrate خودش backup می‌گیرد؛ برای migrate دستی `make backup`.)
- [ ] برای migration قفل‌ساز، پنجره‌ی maintenance (توقف api/worker) برنامه‌ریزی و اعلام شده است؟
- [ ] بعد از deploy: health check، لاگ `migrate` و وضعیت `_prisma_migrations` بررسی شده است؟
- [ ] rollback یا forward-fix مشخص است؟ (restore آخرین راه است، نه اولین اقدام.)

### index جدید روی جدول populated: `CONCURRENTLY` بیرون از تراکنش Prisma

`prisma migrate deploy` هر migration را داخل یک تراکنش اجرا می‌کند. `CREATE INDEX CONCURRENTLY` داخل تراکنش مجاز نیست (خطای `CREATE INDEX CONCURRENTLY cannot run inside a transaction block`، SQLSTATE 25001). از طرف دیگر `CREATE INDEX` معمولی یک `ShareLock` می‌گیرد که تا پایان ساخت index همه‌ی `INSERT/UPDATE/DELETE` روی جدول را معطل می‌کند. پس برای جدول‌های populated:

1. **قبل از deploy** index را دستی و به‌صورت concurrent روی دیتابیس واقعی بسازید. روی استیجینگ از کانتینر postgres (نقش owner) و با heredoc تا quoting پیچیده نشود:

   ```bash
   COMPOSE="docker compose --env-file infra/.env -f infra/compose.yml -f infra/compose.staging.yml"
   $COMPOSE exec -T postgres sh -c '
     PGPASSWORD="$POSTGRES_PASSWORD" psql -U "$POSTGRES_USER" -d signalo -v ON_ERROR_STOP=1
   ' <<'SQL'
   CREATE INDEX CONCURRENTLY IF NOT EXISTS "jobs_retention_created_at_idx"
     ON "jobs" ("created_at")
     WHERE "status" IN ('DONE', 'FAILED', 'EXPIRED');
   SQL
   ```

   - هر statement را جداگانه اجرا کنید؛ `CONCURRENTLY` فقط در autocommit (بیرون از `BEGIN`) کار می‌کند.
   - این مرحله می‌تواند طولانی باشد ولی نوشتن روی جدول را قفل نمی‌کند؛ می‌تواند پشت تراکنش‌های باز طولانی بماند، پس همان زمان تراکنش باز طولانی نگه ندارید.

2. **اعتبار index را چک کنید.** اگر `CONCURRENTLY` خطا بخورد یا cancel شود، index به‌صورت `INVALID` باقی می‌ماند و `IF NOT EXISTS` بعدی آن را skip می‌کند:

   ```sql
   SELECT indexrelid::regclass AS index, indisvalid
   FROM pg_index
   WHERE indrelid = 'jobs'::regclass;
   ```

   اگر `indisvalid = false` بود: `DROP INDEX CONCURRENTLY IF EXISTS "jobs_retention_created_at_idx";` و دوباره بسازید.

3. **migration در Prisma** باید روی محیط populated عملاً no-op باشد. دو الگوی مجاز:

   - **ترجیحی: `IF NOT EXISTS`.** index در pre-step ساخته شده و migration فقط روی دیتابیس تازه/خالی (تست، `make up` اولیه) آن را می‌سازد که چون جدول خالی است قفل قابل‌توجهی ندارد:

     ```sql
     -- Pre-step (ops runbook, issue #56): this index is created CONCURRENTLY on
     -- populated databases before migrate. On a fresh database the table is
     -- empty and this plain build is instant.
     CREATE INDEX IF NOT EXISTS "jobs_retention_created_at_idx"
       ON "jobs" ("created_at")
       WHERE "status" IN ('DONE', 'FAILED', 'EXPIRED');
     ```

   - **no-op marker** اگر index عمداً بیرون از Prisma مدیریت می‌شود: migration فقط یک کامنت است تا `_prisma_migrations` آن را ثبت کند و ساخت index برای دیتابیس تازه هم در pre-step/bootstrap مستند شود (وگرنه دیتابیس تست هم index را ندارد).

   در هر دو الگو `@@index` در `schema.prisma` را هم‌راستا نگه دارید و قبل از merge خروجی `prisma migrate diff` را چک کنید تا migration بعدی index را دوباره نسازد یا حذف نکند.

4. **تأیید بعد از deploy:** با `EXPLAIN (COSTS OFF)` روی query واقعی (مثلاً retention) ببینید planner از index استفاده می‌کند و `indisvalid` برابر `true` است.

### ایندکس‌های دستی و جست‌وجوی substring (issue #57)

دو نوع ایندکس داریم که Prisma به‌تنهایی مدیریتشان نمی‌کند:

- **partial index رتنشن jobها:** `jobs_retention_created_at_idx` روی `jobs(created_at)` با شرط `status IN ('DONE','FAILED','EXPIRED')` در migration `20261116180000_add_jobs_retention_index` ساخته می‌شود. Prisma عبارت partial index را نمی‌فهمد؛ در `schema.prisma` کنار مدل `Job` کامنت شده است. `prisma migrate dev` فعلی این ایندکس را در introspection نمی‌بیند و برایش `DROP` پیشنهاد نمی‌کند (چک‌شده با `--create-only` روی دیتابیس disposable)، ولی قاعده‌ی بخش قبل پابرجاست: هر migration روی `jobs` را با `--create-only` بسازید و SQL را قبل از apply بخوانید تا ایندکس دستی قربانی نشود.
- **trgm برای جست‌وجو:** جست‌وجوی ادمین روی `users.email/display_name` و وبلاگ روی `blog_posts.title/excerpt` با `ILIKE '%term%'` انجام می‌شود و b-tree برای wildcard ابتدایی کاربرد ندارد. migration `20261217091500_add_trgm_search_indexes` ابتدا `CREATE EXTENSION IF NOT EXISTS pg_trgm` و سپس چهار GIN index (`gin_trgm_ops`) می‌سازد. ایندکس‌ها در `schema.prisma` با `type: Gin` و `ops: raw("gin_trgm_ops")` هم اعلام شده‌اند تا `migrate dev` آن‌ها را حذف نکند؛ extension را Prisma مدیریت نمی‌کند. pg_trgm روی PostgreSQL 13+ trusted است و نقش owner (`DIRECT_URL`) می‌تواند خودش extension را بسازد؛ روی نسخه‌های قدیمی‌تر pre-step با superuser لازم است.
  - اندازه‌گیری روی ۵۰k کاربر، ۱۰۰k پرداخت و ۵۰k پست: جست‌وجوی کاربر ۷۸ms → ۰.۵ms؛ جست‌وجوی وبلاگ ۸۸–۹۲ms → ۲.۴–۶.۵ms و count وبلاگ ۸۹ms → ۵ms؛ جست‌وجوی پرداخت ۹۸ms → ۵۷ms (به‌خاطر subplan ایمیل کاربر؛ خود ordered scan پرداخت‌ها تغییری نکرد).
  - برای `payments` ایندکس trgm اضافه نشد: کوئری `OR` روی چند ستون همراه `ORDER BY created_at DESC LIMIT` توسط planner با ordered index scan اجرا می‌شود و trgm انتخاب نمی‌شود. چون `payments` prune نمی‌شود این هزینه با رشد جدول بیشتر می‌شود؛ اگر shape کوئری در آینده عوض شد می‌توان ایندکس trgm پرداخت‌ها را اضافه کرد.
  - اگر جدول در production بزرگ بود، ایندکس‌ها را طبق بخش قبل با `CONCURRENTLY` بیرون از تراکنش بسازید؛ migration با `IF NOT EXISTS` عملاً no-op می‌شود.

### تغییر ستون: expand → contract (هرگز rename در یک step)

rename یا تغییر نوع ستون در یک migration، کد قدیمی را که هنوز سرویس می‌دهد می‌شکند: `deploy-staging.sh` اول migration را اجرا می‌کند و api/worker قدیمی تا `up -d --wait` بعدی زنده‌اند.

**پیشینه‌ی ضدالگو (فقط برای ارجاع؛ migration تاریخی را دست نزنید):** در `apps/api/prisma/migrations/20261117180000_add_payments_and_toman_prices/migration.sql` دستور `ALTER TABLE "plans" RENAME COLUMN "price_cents" TO "price_toman";` در یک step انجام شده است. در همان بازه api قدیمی هنوز `price_cents` را query می‌کند و تا بالا آمدن کد جدید خطا می‌دهد.

**الگوی صحیح:**

1. **Expand:** migration فقط ستون جدید **nullable** را اضافه می‌کند (`ADD COLUMN "price_toman" INTEGER`). کد جدیدی deploy کنید که هر دو را می‌خواند و هر دو را می‌نویسد؛ اگر فقط نام کد عوض می‌شود از `@map` استفاده کنید تا Prisma rename مخرب نسازد.
2. **Backfill:** داده را در batchهای کوچک پر کنید (مثلاً ۱۰k ردیف با commit بین batchها) تا lock طولانی و WAL انفجاری نگیرید.
3. **NOT NULL:** روی جدول بزرگ `SET NOT NULL` مستقیم نزنید (full scan با `ACCESS EXCLUSIVE`). الگوی امن:

   ```sql
   ALTER TABLE "plans" ADD CONSTRAINT "plans_price_toman_not_null"
     CHECK ("price_toman" IS NOT NULL) NOT VALID;
   ALTER TABLE "plans" VALIDATE CONSTRAINT "plans_price_toman_not_null"; -- فقط SHARE UPDATE EXCLUSIVE
   ALTER TABLE "plans" ALTER COLUMN "price_toman" SET NOT NULL;           -- سریع؛ از CHECK معتبر استفاده می‌کند
   ALTER TABLE "plans" DROP CONSTRAINT "plans_price_toman_not_null";
   ```

4. **Contract:** فقط بعد از اینکه کد قدیمی دیگر deploy نمی‌شود (حداقل یک release بعد)، ستون قدیمی را در migration جدا حذف کنید (`DROP COLUMN`).

**پیشینه‌ی الگوی امن:** `20261119001059_add_admin_profile_and_auth/migration.sql` برای `refresh_tokens.session_id`: `ADD COLUMN` nullable → `UPDATE` backfill → `SET NOT NULL`. روی جدول بزرگ مرحله‌ی `SET NOT NULL` را مطابق بالا بشکنید.

### پنجره‌ی maintenance: توقف api/worker قبل از migrate

پیش‌فرض CD بدون پنجره است (api/worker قدیمی هنگام migrate زنده‌اند). برای migration قفل‌ساز یا طولانی، `scripts/deploy-staging.sh` یک flag اختیاری دارد: `MIGRATION_SAFE_WINDOW=1` درست قبل از `migrate` سرویس‌های `api` و `worker` را متوقف می‌کند و `up -d --wait` بعدی همه را با کد جدید برمی‌گرداند. پیش‌فرض `0` است و رفتار فعلی CD را تغییر نمی‌دهد.

```bash
MIGRATION_SAFE_WINDOW=1 ./scripts/deploy-staging.sh
```

معادل دستی (فقط وقتی CD هم‌زمان در حال اجرا نیست؛ `deploy-staging.sh` قفل flock دارد و دستور دستی ندارد):

```bash
COMPOSE="docker compose --env-file infra/.env -f infra/compose.yml -f infra/compose.staging.yml"
$COMPOSE stop api worker
$COMPOSE --profile tools run --rm migrate
$COMPOSE up -d --wait
```

- پنجره را از قبل اعلام کنید؛ backup قبل از migrate توسط deploy انجام می‌شود.
- اگر migration در پنجره شکست بخورد، `api`/`worker` عمداً متوقف می‌مانند (fail-closed). لاگ `migrate` و `_prisma_migrations` را بررسی کنید، با migration جدید forward-fix کنید، دوباره `migrate` بزنید و بعد `$COMPOSE up -d --wait`.
- index طولانی را ترجیحاً همان pre-step concurrent بیرون از پنجره بسازید؛ پنجره برای قفل‌های کوتاه ولی غیرقابل‌اجتناب (مثل `ALTER TABLE`) است.

## ۷. بررسی صف

صف‌ها Redis Streams هستند: `forecast:jobs` (API → worker) و `forecast:results` (worker → API). برای دستورهای زیر از داخل container استفاده کنید تا password روی host command line نیاید:

```bash
docker compose --env-file infra/.env -f infra/compose.yml exec -T redis sh -c 'REDISCLI_AUTH="$REDIS_PASSWORD" redis-cli XLEN forecast:jobs'
docker compose --env-file infra/.env -f infra/compose.yml exec -T redis sh -c 'REDISCLI_AUTH="$REDIS_PASSWORD" redis-cli XINFO STREAM forecast:jobs'
docker compose --env-file infra/.env -f infra/compose.yml exec -T redis sh -c 'REDISCLI_AUTH="$REDIS_PASSWORD" redis-cli XINFO GROUPS forecast:jobs'
docker compose --env-file infra/.env -f infra/compose.yml exec -T redis sh -c 'REDISCLI_AUTH="$REDIS_PASSWORD" redis-cli XPENDING forecast:jobs forecast-workers'
docker compose --env-file infra/.env -f infra/compose.yml exec -T redis sh -c 'REDISCLI_AUTH="$REDIS_PASSWORD" redis-cli XINFO CONSUMERS forecast:jobs forecast-workers'
```

برای stream نتیجه، نام group پیش‌فرض `forecast-api` است:

```bash
docker compose --env-file infra/.env -f infra/compose.yml exec -T redis sh -c 'REDISCLI_AUTH="$REDIS_PASSWORD" redis-cli XLEN forecast:results'
docker compose --env-file infra/.env -f infra/compose.yml exec -T redis sh -c 'REDISCLI_AUTH="$REDIS_PASSWORD" redis-cli XINFO GROUPS forecast:results'
docker compose --env-file infra/.env -f infra/compose.yml exec -T redis sh -c 'REDISCLI_AUTH="$REDIS_PASSWORD" redis-cli XPENDING forecast:results forecast-api'
```

خواندن جزئیات pending:

```bash
docker compose --env-file infra/.env -f infra/compose.yml exec -T redis sh -c 'REDISCLI_AUTH="$REDIS_PASSWORD" redis-cli XPENDING forecast:jobs forecast-workers - + 10'
```

`XAUTOCLAIM` یک عملیات **نوشتنی** است: ownership پیام pending را به consumer دیگری منتقل می‌کند و idle time را reset می‌کند. فقط وقتی واقعاً می‌خواهید پیام را بازیابی کنید:

```bash
docker compose --env-file infra/.env -f infra/compose.yml exec -T redis sh -c 'REDISCLI_AUTH="$REDIS_PASSWORD" redis-cli XAUTOCLAIM forecast:jobs forecast-workers ops-inspect 600000 0-0 COUNT 10'
```

هشدارها:

- `XPENDING` و `XINFO` برای مشاهده‌اند؛ پیام pending را کورکورانه `XACK` یا `XDEL` نکنید.
- consumer گروه worker خودش pendingهای idle را claim می‌کند؛ `XAUTOCLAIM` دستی برای بازیابی اضطراری است.
- `XLEN` بالا به‌تنهایی مشکل نیست؛ `XPENDING` و age قدیمی‌ترین entry مهم‌ترند.
- streamها در Redis AOF هستند ولی **backup دیتابیس شامل آن‌ها نیست**.
- هرگز `FLUSHDB`/`FLUSHALL` نزنید؛ صف و rate-limit و heartbeat را از بین می‌برد.

## ۸. DLQ

پیام‌های خراب یا نسخه‌ناشناخته در `forecast:dlq` نوشته می‌شوند. ابتدا اندازه و نمونه را ببینید:

```bash
docker compose --env-file infra/.env -f infra/compose.yml exec -T redis sh -c 'REDISCLI_AUTH="$REDIS_PASSWORD" redis-cli XLEN forecast:dlq'
docker compose --env-file infra/.env -f infra/compose.yml exec -T redis sh -c 'REDISCLI_AUTH="$REDIS_PASSWORD" redis-cli XINFO STREAM forecast:dlq'
docker compose --env-file infra/.env -f infra/compose.yml exec -T redis sh -c 'REDISCLI_AUTH="$REDIS_PASSWORD" redis-cli XRANGE forecast:dlq - + COUNT 5'
```

`XRANGE` می‌تواند payload خام job را نشان دهد؛ آن را در ticket/chat عمومی نچسبانید.

replay با dry-run (پیش‌فرض) و سپس apply:

```bash
docker compose --env-file infra/.env -f infra/compose.yml exec -T api npm run dlq:requeue -- --dry-run
docker compose --env-file infra/.env -f infra/compose.yml exec -T api npm run dlq:requeue -- --apply --limit=100
```

- `--limit` بین ۱ تا ۱۰۰۰۰ است (پیش‌فرض ۱۰۰).
- dry-run هیچ تغییری در Redis یا دیتابیس نمی‌دهد و audit نمی‌نویسد؛ فقط entryهای قابل replay و علت skipها را در خلاصه JSON گزارش می‌کند. برای dry-run ‏`DATABASE_URL` لازم نیست.
- **Jobs-source (بدون تغییر):** فقط entryهای کامل `dlq.v1` با `sourceStream` برابر jobs stream ‏(`FORECAST_JOBS_STREAM`، پیش‌فرض `forecast:jobs`) و `originalPayload` معتبر از نوع `job.v1` به همان jobs stream برمی‌گردند.
- **Results-source:** entryهای ساخته‌شده توسط API consumer با `sourceStream` برابر results stream ‏(`FORECAST_RESULTS_STREAM`، پیش‌فرض `forecast:results`) هم replay می‌شوند، اما با معنای متفاوت: `originalPayload` (که ممکن است object یا JSON string باشد) ابتدا با همان اعتبارسنجی `contracts/v1` ‏(`result-envelope` + `forecast-result`) که result consumer استفاده می‌کند بررسی می‌شود؛ اگر معتبر باشد پیام به results stream ‏`XADD` می‌شود تا consumer آن را از مسیر عادی و idempotent خودش پردازش کند (گاردهای attempt/status؛ job نهایی‌شده ignore می‌شود). دلیل انتخاب re-drive به نتایج (به‌جای fail کردن دستی job در script) این است که ماشین موجود consumer همین حالا پیام معتبر را امن پردازش و پیام نامعتبر را DLQ می‌کند و script مسیر موازی جدیدی نمی‌سازد.
- payload نامعتبر سمت نتایج (قرارداد خراب، JSON غیرقابل parse، `jobId` ناقص) عمداً re-drive نمی‌شود: فقط skip می‌شود (`invalid_result_payload`) و entry در DLQ برای تشخیص می‌ماند. اگر `jobId` از آن قابل استخراج بوده باشد (برای payload oversized/غیر-JSON فقط از prefix محدود و در شکل UUID)، consumer در همان pass اول job را با `CONTRACT_ERROR` نهایی fail کرده است و اگر `attempt` عددی همراه payload باشد فقط با attempt برابر؛ اگر validator در دسترس نباشد skip با علت `result_validation_unavailable` ثبت می‌شود و هیچ پیام resultsـی کورکورانه replay نمی‌شود.
- JSON خراب، payload با stream ناشناخته و فیلدهای ناقص هم با reason امن skip می‌شوند. علت هر skip در JSON خلاصه می‌آید.
- **Audit در apply:** برای هر replay موفق دقیقاً یک ردیف `DLQ_REPLAYED` با `AdminAuditService` نوشته می‌شود (هر دو منبع jobs و results)؛ ترتیب `XADD` روی stream مقصد ← ثبت audit ← ‏`XDEL` از DLQ است. اگر ثبت audit شکست بخورد پیام requeue شده ولی entry در DLQ می‌ماند (`audit_failed` در خلاصه و شمارنده‌ی `audited` جدا گزارش می‌شود) تا اپراتور با اجرای دوباره audit را هم ثبت کند؛ duplicate احتمالی پیام stream توسط مصرف‌کننده‌های idempotent تحمل می‌شود. اگر پروسه بین `XADD` و `XDEL` crash کند هم ممکن است duplicate شود؛ worker با `jobId` و result consumer با attempt/status idempotent هستند.
- هویت auditor در script از env می‌آید چون script بیرون از درخواست احرازشده‌ی ادمین اجرا می‌شود: ‏`DLQ_REPLAY_ACTOR_ID` (اختیاری؛ UUID کاربر ادمین) و `DLQ_REPLAY_ACTOR_EMAIL` (پیش‌فرض `dlq-replay@system.local`؛ snapshot ایمیل در audit). در حالت apply وجود `DATABASE_URL` و اتصال دیتابیس **قبل** از هر تغییر stream بررسی می‌شود؛ بدون آن script fail می‌شود و هیچ replay یا audit انجام نمی‌شود. `DATABASE_URL` و `FORECAST_RESULTS_STREAM` داخل کانتینر api از allowlist کامپوز در دسترس‌اند؛ دو متغیر هویت auditor در allowlist نیستند و اگر می‌خواهید هویت اپراتور ثبت شود باید با `docker compose exec -e DLQ_REPLAY_ACTOR_EMAIL=... -e DLQ_REPLAY_ACTOR_ID=...` به script بدهید، وگرنه actor سیستمی پیش‌فرض ثبت می‌شود. audit با `targetType=JOB` و `targetId=jobId` و metadataای بدون payload (شناسه‌ی entry، streamهای مبدأ/مقصد، نوع منبع و reason اصلی DLQ) ثبت می‌شود و از پنل ادمین قابل مشاهده است.
- replay مشکل قرارداد/داده را حل نمی‌کند؛ payload نامعتبر سمت نتایج را باید در DLQ نگه داشت و ریشه را fix کرد، نه اینکه کورکورانه re-drive شود.
- هیچ payload، secret یا Redis URL در خروجی script چاپ نمی‌شود.

## ۹. Retry و timeout

### Retry

- `FORECAST_RETRY_ENABLED=true|false` (پیش‌فرض `true`).
- `FORECAST_MAX_ATTEMPTS` (پیش‌فرض `3`، مجاز ۱ تا ۱۰). attempt صفر-based است؛ `3` یعنی attemptهای `0`، `1` و `2`.
- `FORECAST_RETRY_BASE_SECONDS` (پیش‌فرض `5`) و `FORECAST_RETRY_MAX_SECONDS` (پیش‌فرض `300`).
- فرمول: `delay = min(base * 2^(nextAttempt - 1), max)`.
- فقط خطای `ERROR` با `retryable=true` و باقی‌مانده‌ی attempt باعث retry می‌شود. job همان job می‌ماند، `attempt` زیاد می‌شود، `nextAttemptAt` ست می‌شود و `publishedAt`/`startedAt`/`finishedAt` پاک می‌شوند.
- خطای non-retryable، رسیدن به سقف، یا خاموش بودن retry → `FAILED`.
- نتیجه‌ی attempt قدیمی ignore و ACK می‌شود. پیام نامعتبری که `CONTRACT_ERROR` تولید می‌کند هم همین گارد را دارد: اگر payload عدد `attempt` داشته باشد فقط attempt فعلی job نهایی و سهمیه آزاد می‌شود، نه attempt قدیمی.

بررسی retryهای در انتظار:

```bash
docker compose --env-file infra/.env -f infra/compose.yml exec -T postgres sh -c '
  PGPASSWORD="$POSTGRES_PASSWORD" psql -U "$POSTGRES_USER" -d signalo -c "
    SELECT id, status, attempt, next_attempt_at, error_code
    FROM jobs
    WHERE status = '"'"'QUEUED'"'"' AND next_attempt_at IS NOT NULL
    ORDER BY next_attempt_at
    LIMIT 20;
  "
'
```

### Timeout

- `FORECAST_JOB_TIMEOUT_SECONDS` (پیش‌فرض `900`).
- `JobsTimeoutSweeper` هر ۳۰ ثانیه jobهای `QUEUED`/`RUNNING` را که آخرین فعالیتشان از سقف قدیمی‌تر است `EXPIRED` می‌کند (`errorCode=JOB_TIMEOUT`، `retryable=false`) و رزرو `usage_ledger` را در همان transaction آزاد می‌کند.
- timeout بر اساس آخرین فعالیت است، نه فقط `createdAt`: jobهای `QUEUED` با `nextAttemptAt` آینده (retry زمان‌بندی‌شده) منقضی نمی‌شوند و برای `RUNNING` مقدار `startedAt` (و در نبود آن `updatedAt`) ملاک است؛ jobی که از backlog تازه شروع شده وسط اجرا منقضی نمی‌شود. گارد `updateMany` هم همین شرط‌ها را دوباره چک می‌کند.
- اگر retry فعال و `FORECAST_MAX_ATTEMPTS>1` باشد، `FORECAST_JOB_TIMEOUT_SECONDS` باید از `FORECAST_RETRY_MAX_SECONDS` بزرگ‌تر باشد؛ وگرنه startup رد می‌شود. پیش‌فرض‌ها سازگارند (`900` در برابر `300`).
- timeout **process پایتون را kill نمی‌کند**؛ worker ممکن است کار را ادامه دهد ولی نتیجه‌اش پذیرفته نمی‌شود. اگر worker واقعاً hang کرده، container را restart کنید.
- `FORECAST_SWEEPER_ENABLED=false` فقط برای تست است؛ در production روشن بماند.

## ۱۰. Logs و redaction

```bash
make logs SERVICE=api
make logs SERVICE=worker
make logs SERVICE=postgres
make logs SERVICE=redis
make logs SERVICE=nginx
```

برای بازه‌ی مشخص بدون follow:

```bash
docker compose --env-file infra/.env -f infra/compose.yml logs --since=30m --no-log-prefix api
docker compose --env-file infra/.env -f infra/compose.yml logs --since=30m --no-log-prefix worker
```

- لاگ API و worker به‌صورت JSON است. API فیلدهای `event=http_request`، `requestId`، method/path/status/duration دارد؛ worker فیلدهای `event`، `jobId`، `attempt`، `durationMs` و `errorCode` دارد.
- لاگ nginx هم روی استریم‌های کانتینر است (`access_log /dev/stdout` با فرمت `main` و `error_log /dev/stderr notice`؛ issue #67) و با `docker logs signalo-nginx-1` یا `make logs SERVICE=nginx` دیده می‌شود. فرمت access عمداً فقط `$uri` را چاپ می‌کند و نه `$request`/`$request_uri`/`$args`؛ بنابراین query string درخواست‌ها — از جمله `Authority`/`Status` در callback زرین‌پال — در access log نوشته نمی‌شود.
- برای همبستگی incident، `requestId` را از header/body پاسخ و `jobId` را از DB/پاسخ نگه دارید.
- Compose برای همه‌ی سرویس‌ها `json-file` با rotation `max-size=10m` و `max-file=3` تنظیم کرده است. برای نگهداری بلندمدت، log shipping/ELK خارج از T63 است؛ در عوض disk را مانیتور کنید.
- هیچ token، cookie، API key، password، Redis URL کامل یا body درخواست log نمی‌شود. هنگام کپی log برای تیکت هم secret اضافه نکنید.
- اگر برای debug موقت `LOG_LEVEL` را بالا بردید، بعد از incident به مقدار قبلی برگردانید.

## ۱۱. Rotate secretها

همه‌ی secretها فقط در `infra/.env` (یا secret manager) هستند. بعد از هر تغییر، سرویس‌های وابسته را restart کنید و health را چک کنید. هیچ secret را در ticket، chat یا log ننویسید.

از issue #13 کامپوز `env_file` ندارد؛ `infra/.env` فقط منبع interpolation است و هر سرویس فقط allowlist خودش را در `environment:` می‌گیرد (api: کلیدهای `env.validation.ts`؛ worker: `settings.py` و `LLM_*`؛ migrate: ابزار owner-side یک‌بارمصرف با `DATABASE_URL` نقش runtime + ‏`DIRECT_URL` ‏(owner) + ‏`RUNTIME_DB_*` — از #21 برای همین سرویس استثنای عمدیِ قاعده‌ی «فقط DATABASE_URL» است). پس تغییر هر secret فقط سرویسِ داخل allowlist خودش را recreate می‌کند — مثلاً `JWT_ACCESS_SECRET` فقط api، `LLM_API_KEY` فقط worker، `DATABASE_URL` نقش runtime فقط api (و migrate برای resolve اسکیما) و `DIRECT_URL` فقط migrate؛ مقصد restart هر بخش پایین همان allowlist است. API هرگز `DIRECT_URL`/`RUNTIME_DB_PASSWORD` نمی‌گیرد. برای بررسی نام متغیرهای هر کانتینر بدون چاپ مقدار: `docker inspect` روی `Config.Env` یا `docker compose config` و فیلتر روی نام کلیدها.

### `JWT_ACCESS_SECRET`

1. مقدار جدید را در secret manager/`infra/.env` بگذارید (مثلاً با `openssl rand -hex 32`). مقدار را در shell history یا terminal مشترک چاپ نکنید.
2. `docker compose --env-file infra/.env -f infra/compose.yml up -d api` یا `docker compose --env-file infra/.env -f infra/compose.yml restart api`.
3. اثر: همه‌ی access tokenهای فعلی فوراً invalid می‌شوند. refresh tokenها opaque و hash‌شده در DB هستند و با این secret امضا نمی‌شوند؛ بنابراین کاربر با refresh معتبر می‌تواند access token جدید بگیرد.
4. اگر می‌خواهید همه‌ی sessionها قطع شوند، refresh tokenها را در DB revoke کنید:

   ```sql
   UPDATE refresh_tokens SET revoked_at = now() WHERE revoked_at IS NULL;
   ```

### `POSTGRES_PASSWORD`

1. password را اول **داخل دیتابیس** عوض کنید؛ سپس env را تغییر دهید. اگر فقط env را عوض کنید، سرویس‌ها با password قدیمی به DB وصل نمی‌شوند.

   ```bash
   docker compose --env-file infra/.env -f infra/compose.yml exec -it postgres \
     sh -c 'psql -U "$POSTGRES_USER" -d postgres'
   # داخل psql:
   \password
   ```

2. `POSTGRES_PASSWORD` را در `infra/.env` عوض کنید. از #21 پسورد owner فقط داخل `DIRECT_URL` و `TEST_DATABASE_URL` inline است (`DATABASE_URL` نقش runtime پسورد جداگانه دارد)؛ همان خط‌ها را هم به‌روز کنید — یا ساده‌تر: مقدار `POSTGRES_PASSWORD` را عوض کنید و `scripts/ensure-runtime-db-env.sh infra/.env` را بزنید تا هر دو URL owner از روی همان مقدار بازسازی شوند.
3. `api` و `migrate` را restart/دوباره اجرا کنید. worker به Postgres وصل نمی‌شود. (بدون تغییر volume موجود لازم نیست: password داخل دیتابیس در قدم ۱ عوض شده و env فقط همان را منعکس می‌کند.)

### `RUNTIME_DB_PASSWORD` (نقش runtime دیتابیس، #21)

نقش `signalo_runtime` (`RUNTIME_DB_USER`) اتصال runtime API است: فقط `SELECT/INSERT/UPDATE/DELETE` روی همه‌ی جدول‌های `public` + ‏`USAGE/SELECT` روی sequenceها + ‏`USAGE` روی schema `public` و `CONNECT` روی دیتابیس اصلی؛ `NOSUPERUSER/NOCREATEDB/NOCREATEROLE` و بدون `CREATE` روی schema، پس `DROP TABLE` و هر DDL با permission denied رد می‌شود. صاحب جدول‌ها/sequenceهای آینده با `ALTER DEFAULT PRIVILEGES FOR ROLE <owner>` همین DML را خودکار می‌گیرند. تعریف کامل: `apps/api/prisma/bootstrap-runtime-role.sql`.

1. مقدار جدید بسازید (`openssl rand -hex 24`) و فقط در `infra/.env` بگذارید؛ هرگز در log/ticket ننویسید. توجه: `DATABASE_URL` در فایل پسورد را inline دارد — `scripts/ensure-runtime-db-env.sh infra/.env` را بزنید تا خط `DATABASE_URL` با همان مقدار جدید بازنویسی شود (پسورد owner و بقیه‌ی secretها دست نمی‌خورند).
2. مسیر migrate را اجرا کنید (`make migrate` یا deploy): bootstrap با `DIRECT_URL` ‏(owner) پسورد نقش را `ALTER ROLE` می‌کند و GRANTها را دوباره اعمال می‌کند؛ migrationها/seed مثل همیشه owner اجرا می‌شوند.
3. `api` را restart کنید تا با `DATABASE_URL` جدید بالا بیاید؛ health/ready و یک login ساده را تست کنید.
4. بررسی (بدون چاپ secret): `npm --prefix apps/api run db:verify-runtime` داخل کانتینر api باید OK بدهد (اتصال runtime + DML روی probe موقت + رد شدن `DROP TABLE`). روی volume موجود اسکریپت‌های `docker-entrypoint-initdb.d` اجرا نمی‌شوند؛ bootstrap تنها مسیر ساخت/چرخش نقش است. بعد از restore هم (`pg_restore --no-owner --no-privileges`) یک اجرای migrate لازم است تا GRANTهای runtime روی جدول‌های بازسازی‌شده دوباره اعمال شوند.

> upgrade از env قدیمی (بدون `RUNTIME_DB_*`/`DIRECT_URL`، قبل از #21): قدم دستی لازم نیست — اولین deploy (`scripts/deploy-staging.sh`) یا `make` قبل از اعتبارسنجی compose اسکریپت ensure را اجرا می‌کند (append کردن پسورد تازه + بازنویسی فقط خط‌های URL) و مسیر migrate نقش را روی جدول‌های موجود می‌سازد. پسورد owner در این مسیر هرگز rotate نمی‌شود.
4. backup script بعدی از password جدید استفاده می‌کند؛ cron هم env را از همان فایل می‌خواند.
5. اگر password را گم کردید، از داخل container با `postgres` superuser یا `pg_hba` محلی بازیابی کنید؛ این کار خارج از runbook عادی است.

### `REDIS_PASSWORD`

1. `REDIS_PASSWORD` و `REDIS_URL` را در `infra/.env` به‌روز کنید.
2. برای جلوگیری از خطای احراز هویت، `api` و `worker` را متوقف کنید، `redis` را با env جدید restart کنید و بعد clientها را برگردانید:

   ```bash
   docker compose --env-file infra/.env -f infra/compose.yml stop api worker
   docker compose --env-file infra/.env -f infra/compose.yml up -d redis
   docker compose --env-file infra/.env -f infra/compose.yml up -d api worker
   ```

3. داده‌ی AOF و streamها با تغییر password از بین نمی‌روند. rate-limit counters هم در Redis می‌مانند.

> از #71 پسورد Redis در argv کانتینر نیست: `command` و `healthcheck` در `infra/compose.yml` مقدار `$REDIS_PASSWORD` را داخل کانتینر با shell باز می‌کنند (نه در زمان render توسط Compose)، و entrypoint تصویر با `redis-server` اجرا می‌شود تا افتادن به کاربر `redis` حفظ شود. پس `docker inspect`/`docker ps --no-trunc` فقط ارجاع متغیر را نشان می‌دهند. برای دستورهای دستی `redis-cli` هم به‌جای `-a "$REDIS_PASSWORD"` از `REDISCLI_AUTH="$REDIS_PASSWORD"` استفاده کنید تا پسورد در argv پروسه‌ی `redis-cli` قرار نگیرد (نمونه‌ها در همین راهنما به‌روز شده‌اند).

### TLS certificate

1. `fullchain.pem` و `privkey.pem` جدید را در `infra/certs/` جایگزین کنید؛ `privkey.pem` باید `600` باشد.
2. `docker compose --env-file infra/.env -f infra/compose.yml restart nginx`
3. بررسی:

   ```bash
   curl -k -I https://localhost/
   openssl s_client -connect localhost:443 -servername localhost </dev/null 2>/dev/null | openssl x509 -noout -dates -subject
   ```

4. certbot/renewal خودکار خارج از T63 است؛ تمدید دستی/سازمانی را در تقویم عملیاتی نگه دارید.

### API keyها

- کلید کامل فقط یک‌بار در `POST /api/api-keys` برمی‌گردد. اگر لو رفت یا گم شد، revoke و کلید جدید بسازید:

  ```bash
  curl -X DELETE -H "Authorization: Bearer $ACCESS_TOKEN" \
    https://localhost/api/api-keys/<id>
  ```

- rotate `JWT_ACCESS_SECRET` کلیدهای API را باطل نمی‌کند؛ آن‌ها hash جدا در DB دارند. برای revoke از endpoint استفاده کنید.

## ۱۲. Scale worker

worker بدون port و با consumer group مشترک است، بنابراین scale افقی آن امن است:

```bash
docker compose --env-file infra/.env -f infra/compose.yml up -d --scale worker=3 worker
docker compose --env-file infra/.env -f infra/compose.yml ps worker
```

- هر replica یک consumer با نام hostname/pid دارد و از همان group `FORECAST_WORKER_CONSUMER_GROUP` می‌خواند.
- heartbeat هر replica در Redis نوشته می‌شود؛ healthcheck بر اساس آخرین heartbeat است.
- برای کاهش: `--scale worker=1`. `stop_grace_period: 30s` فرصت اتمام کار جاری را می‌دهد.
- scale worker فقط وقتی مفید است که عمق صف/زمان انتظار واقعاً بالا باشد؛ نه به‌عنوان راه‌حل خطای داده.
- سقف منابع #28 به‌ازای هر replica اعمال می‌شود (هر worker سقف `2g`/`2.0` CPU خودش را دارد)؛ پیش از scale به چند replica، جمع سقف‌ها را روی میزبان حساب کنید (بخش ۲۱).
- **scale API ممنوع است تا P2.** schedulerها و consumerهای in-process و کش پلن برای single instance طراحی شده‌اند. فقط worker را scale کنید.

## ۱۳. چک‌لیست incident

به ترتیب و بدون اقدام مخرب:

1. **وضعیت سرویس‌ها:** `make ps`؛ کدام container unhealthy/restarting است؟
2. **health:** `curl -k -fsS https://localhost/api/health/ready` و `/healthz`.
3. **پورت‌ها:** فقط nginx باید published port داشته باشد.
4. **logها:** `make logs SERVICE=api` و `SERVICE=worker`؛ `requestId`/`jobId` را ذخیره کنید.
5. **صف:** `XLEN`، `XINFO GROUPS`، `XPENDING` برای `forecast:jobs` و `forecast:results`.
6. **DLQ:** `XLEN forecast:dlq` و نمونه‌ی امن (بدون payload حساس در ticket).
7. **دیتابیس:** `make health-data`؛ اتصال، فضای دیسک و queryهای کند/قفل‌ها.
8. **Redis:** `make health-data`، حافظه و AOF (`INFO memory`, `INFO persistence`).
9. **دیسک host:** `df -h`، `docker system df`؛ logها و backupها می‌توانند فضا را پر کنند.
10. **TLS:** تاریخ انقضای cert.
11. **deploy اخیر:** `git log --oneline -5` و زمان آخرین `make up`/migration.
12. **backup:** آخرین backup موفق، حجم و تاریخ؛ آیا restore test دارد؟
13. **security:** آیا در بازه‌ی incident، login ناموفق/429 غیرعادی، API key ناشناخته یا تغییر تنظیمات امنیتی رخ داده است؟ گزارش امنیتی و آخرین audit را ببینید.

اقدامات امن:

- restart worker برای job hang؛ restart API فقط با آگاهی از قطع موقت سرویس.
- اگر صف پر است، ابتدا علت (worker down، داده خراب، retry storm) را پیدا کنید؛ سپس worker را scale کنید.
- DLQ را اول dry-run کنید؛ `XDEL`/`XACK` کورکورانه ممنوع.
- `make down-clean`، `docker volume rm`، `FLUSHALL` و حذف volume ممنوع است؛ داده‌ی Postgres/Redis را از بین می‌برد.
- restore فقط آخرین راه است؛ ابتدا backup فعلی و توقف api/worker.
- در leak secret: revoke key/token، rotate secret مربوطه، logها را بررسی کنید و incident را ثبت کنید.

## ۱۴. زمان‌بندی backup و کپی off-host

backup روزانه با systemd timer (نصب‌شده توسط `scripts/staging-host-setup.sh`) و کپی off-host اختیاری:

- `infra/systemd/signalo-backup.timer` → روزانه **۰۲:۱۷ وقت محلی**؛ `Persistent=true` اجرای ازدست‌رفته بعد از downtime را جبران می‌کند و `RandomizedDelaySec` بار را روی host مشترک پخش می‌کند.
- `infra/systemd/signalo-backup.service` → `scripts/db-backup.sh` (زیر `flock`) و بعد `scripts/backup-offsite.sh`.
- تنظیمات host در `/etc/signalo/backup.env` (mode `600`). setup این فایل را فقط اگر وجود نداشته باشد از `infra/systemd/backup.env.example` می‌سازد؛ محتوای آن secret نیست و کلید SSH در `/root/.ssh` هاست می‌ماند.

نصب و بررسی:

```bash
sudo /root/srv/signalo/scripts/staging-host-setup.sh   # idempotent؛ timer را هم نصب/فعال می‌کند
systemctl list-timers signalo-backup.timer
systemctl status signalo-backup.timer
sudo systemctl start signalo-backup.service            # اجرای دستی فوری
journalctl -u signalo-backup.service -n 50 --no-pager
```

کپی off-host:

```bash
# در /etc/signalo/backup.env
OFFSITE_RSYNC_TARGET=backup-host:/srv/backups/signalo/
```

- اگر `OFFSITE_RSYNC_TARGET` خالی باشد، `scripts/backup-offsite.sh` با `OFFSITE_SKIPPED` رد می‌شود و backup اصلی موفق می‌ماند.
- پیش‌فرض `OFFSITE_RSYNC_OPTS="-a"` است و `--delete` ندارد؛ با `--delete`، هرس محلی (۷/۴/۱۲) نسخه‌های off-host را هم پاک می‌کند.
- `OFFSITE_SSH_KEY` و `OFFSITE_SSH_PORT` اختیاری‌اند؛ passphrase/کلید رمزنگاری را در cron، repo یا env عمومی نگذارید.
- `BACKUP_DIR` بیرون repo و با permission محدود (`700`) باشد و حداقل یک نسخه همیشه off-host نگه داشته شود.

بررسی موفقیت:

- exit code صفر و فایل جدید در `BACKUP_DIR` با sidecar `‎.sha256` سبز.
- یک restore-test دوره‌ای (مثلاً ماهانه) روی دیتابیس disposable: `make restore-test BACKUP_FILE=backups/signalo-<timestamp>.dump`.
- log را با `logrotate` کوتاه نگه دارید؛ خود فایل‌های backup به‌صورت خودکار هرس می‌شوند و پاک‌سازی دستی لازم نیست.

جایگزین cron (اگر systemd timer نمی‌خواهید)؛ همان دو خط قبلی در `/etc/cron.d/signalo-backup`:

```cron
SHELL=/bin/bash
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin

17 2 * * * root cd /srv/signalo && /usr/bin/flock -n /var/lock/signalo-backup.lock env BACKUP_DIR=/srv/signalo-backups /srv/signalo/scripts/db-backup.sh >> /var/log/signalo-backup.log 2>&1
47 2 * * * root cd /srv/signalo && /usr/bin/flock -n /var/lock/signalo-offsite.lock env BACKUP_DIR=/srv/signalo-backups OFFSITE_RSYNC_TARGET=backup-host:/srv/backups/signalo/ /srv/signalo/scripts/backup-offsite.sh >> /var/log/signalo-backup.log 2>&1
```

- در cron، `flock -n` از اجرای هم‌زمان جلوگیری می‌کند؛ در systemd، خود سرویس تک‌نمونه است و `flock` اضافه هم هست.
- خروجی script فقط مسیر/حجم/مدت/نام دیتابیس است و secret چاپ نمی‌کند.

## ۱۵. Retention دیتابیس (T64)

`JobsRetentionSweeper` روزانه در **03:00 UTC** اجرا می‌شود و فقط jobهای terminal قدیمی را حذف می‌کند. این کار قابل undo نیست؛ قبل از تغییر env یا اجرای دستی روی داده‌ی مهم، طبق T63 backup بگیرید.

### envها

```text
FORECAST_RETENTION_ENABLED=true
FORECAST_RETENTION_DAYS=30
FORECAST_RETENTION_BATCH_SIZE=500
FORECAST_RETENTION_MAX_BATCHES=20
```

| کلید | پیش‌فرض | بازه |
|---|---|---|
| `FORECAST_RETENTION_ENABLED` | `true` | `true`/`false` |
| `FORECAST_RETENTION_DAYS` | `30` | ۱ تا ۳۶۵۰ |
| `FORECAST_RETENTION_BATCH_SIZE` | `500` | ۱ تا ۵۰۰۰ |
| `FORECAST_RETENTION_MAX_BATCHES` | `20` | ۱ تا ۱۰۰۰ |

### دقیقاً چه چیزی حذف/حفظ می‌شود؟

- فقط jobهایی حذف می‌شوند که `status` آن‌ها `DONE`، `FAILED` یا `EXPIRED` باشد و `created_at` آن‌ها قدیمی‌تر از `now - FORECAST_RETENTION_DAYS` باشد.
- هر اجرا حداکثر `MAX_BATCHES × BATCH_SIZE` job را در batchهای کنترل‌شده حذف می‌کند؛ batch بعدی فقط بعد از موفقیت batch قبلی انتخاب می‌شود.
- `forecast_results` مربوط به job با FK `ON DELETE CASCADE` پاک می‌شود.
- `usage_ledger` حذف نمی‌شود؛ `job_id` آن با `ON DELETE SET NULL` مقدار `NULL` می‌گیرد و `candles`، `cost_units` و `period_start` برای billing حفظ می‌شوند.
- `users`، `subscriptions`، `refresh_tokens` و `api_keys` هرگز توسط این sweeper حذف نمی‌شوند.
- jobهای `QUEUED` و `RUNNING` حتی اگر خیلی قدیمی باشند حذف نمی‌شوند؛ `JobsTimeoutSweeper` مستقل آن‌ها را `EXPIRED` می‌کند و در اجرای بعدی retention eligible می‌شوند.
- اگر هنگام حذف، jobی به‌دلیل تغییر هم‌زمان وضعیت از شرط خارج شود، `deleteMany` آن را حذف نمی‌کند و sweep برای جلوگیری از loop متوقف می‌شود.

### Retention توکن‌های احراز هویت (`AuthRetentionSweeper`، issue #14)

`AuthRetentionSweeper` (ماژول auth) روزانه در **03:00 UTC** اجرا می‌شود و دقیقاً همان الگوی `JobsRetentionSweeper` را دارد: flag فعال‌سازی، batchهای محدود با سقف اجرا، لاگ امن (فقط نام خطا، بدون payload) و جلوگیری از هم‌پوشانی اجرا. حذف برگشت‌ناپذیر است؛ مثل job retention قبل از تغییر env یا اجرای دستی backup بگیرید.

```text
AUTH_RETENTION_ENABLED=true
AUTH_RETENTION_BATCH_SIZE=500
AUTH_RETENTION_MAX_BATCHES=20
REFRESH_TOKEN_RETENTION_DAYS=30
```

| کلید | پیش‌فرض | بازه |
|---|---|---|
| `AUTH_RETENTION_ENABLED` | `true` | `true`/`false` |
| `AUTH_RETENTION_BATCH_SIZE` | `500` | ۱ تا ۵۰۰۰ |
| `AUTH_RETENTION_MAX_BATCHES` | `20` | ۱ تا ۱۰۰۰ |
| `REFRESH_TOKEN_RETENTION_DAYS` | `30` | ۱ تا ۳۶۵۰ |

- **AuthToken:** از `AuthTokenService.deleteStale()` موجود استفاده می‌شود؛ کات‌آف ثابت ۷ روزه روی `expires_at`/`used_at` است (ردیف‌های منقضی‌شده یا مصرف‌شده‌ی قدیمی‌تر از ۷ روز). سوییپر سقف batch را به آن پاس می‌دهد، پس حذف AuthToken هم bounded است.
- **RefreshToken:** ردیف فقط وقتی حذف می‌شود که `revoked_at` آن قدیمی‌تر از `now - REFRESH_TOKEN_RETENTION_DAYS` باشد، یا هرگز revoke نشده باشد و `expires_at` آن قدیمی‌تر از همان cutoff باشد. سشن فعال (`revoked_at IS NULL` و `expires_at` در آینده) هرگز حذف نمی‌شود و توکنی که تازه revoke شده، حتی اگر `expires_at` خیلی قدیمی داشته باشد، تا پایان grace نگه داشته می‌شود.
- **دلیل grace ‏۳۰ روزه:** پیش‌فرض `REFRESH_TOKEN_TTL_DAYS=30` است، پس توکن revoke‌شده دست‌کم به‌اندازه‌ی کل اعتبار بالقوه‌اش بعد از revoke نگه داشته می‌شود. این پنجره عمداً با تشخیص reuse (issue #34) سازگار است: اگر حذف زودتر انجام می‌شد، replay توکن چرخیده دیگر قابل تشخیص نبود. اگر `REFRESH_TOKEN_TTL_DAYS` را بالا می‌برید، `REFRESH_TOKEN_RETENTION_DAYS` را پایین‌تر از آن نگذارید.
- هر اجرا حداکثر `AUTH_RETENTION_MAX_BATCHES × AUTH_RETENTION_BATCH_SIZE` ردیف از هر جدول را در batchهای کنترل‌شده حذف می‌کند؛ batch بعدی فقط بعد از موفقیت batch قبلی انتخاب می‌شود و شرط حذف هنگام `deleteMany` دوباره بررسی می‌شود.
- در تست‌های e2e مقدار `AUTH_RETENTION_ENABLED=false` در `setup-env.ts` و `setup-auth-env.ts` تنظیم شده تا cron هنگام تست اجرا نشود (مثل `FORECAST_RETENTION_ENABLED`). تست‌های واحد: `auth-retention.sweeper.spec.ts` و `auth-token.service.spec.ts`.

### پنجره‌ی grace تشخیص reuse توکن refresh (issue #34)

`AuthService.refresh` هر توکن refresh را بعد از استفاده revoke می‌کند. اگر همان توکن دوباره ارائه شود و از `revoked_at` آن بیشتر از پنجره‌ی زیر گذشته باشد، به آن مانند سرقت نگاه می‌شود: همه‌ی توکن‌های فعال همان `session_id` در یک تراکنش revoke می‌شوند و پاسخ `401` است؛ در نتیجه توکن successor که مهاجم گرفته هم بی‌اعتبار می‌شود و کاربر باید دوباره login کند. اگر داخل پنجره باشد (مثلاً refresh هم‌زمان دو tab)، فقط `401` برمی‌گردد و خانواده دست نمی‌خورد.

```text
REFRESH_TOKEN_REUSE_GRACE_SECONDS=10
```

| کلید | پیش‌فرض | بازه |
|---|---|---|
| `REFRESH_TOKEN_REUSE_GRACE_SECONDS` | `10` | ۰ تا ۳۰۰ |

- مقدار `0` پنجره را غیرفعال می‌کند و توصیه نمی‌شود: refresh موازی مشروع می‌تواند خانواده را revoke کند.
- این پنجره به retention مربوط نیست: ردیف‌های revoked با `REFRESH_TOKEN_RETENTION_DAYS` (پیش‌فرض ۳۰ روز) نگه داشته می‌شوند، یعنی بسیار بیشتر از پنجره‌ی ۱۰ ثانیه‌ای؛ `REFRESH_TOKEN_RETENTION_DAYS` را هرگز پایین‌تر از `REFRESH_TOKEN_TTL_DAYS` نگذارید، وگرنه replay قابل تشخیص نیست.
- رویداد امنیتی در log با `refresh_token_reuse_detected` و فیلدهای `userId`، `sessionId`، `revokedTokens` و `action` ثبت می‌شود؛ هیچ توکن یا hashی چاپ نمی‌شود.

### بررسی وضعیت

```bash
docker compose --env-file infra/.env -f infra/compose.yml exec -T postgres sh -c '
  PGPASSWORD="$POSTGRES_PASSWORD" psql -U "$POSTGRES_USER" -d signalo -c "
    SELECT status, count(*) FROM jobs GROUP BY status ORDER BY status;
    SELECT count(*) AS forecast_results FROM forecast_results;
    SELECT count(*) AS orphan_ledger FROM usage_ledger WHERE job_id IS NULL;
  "
'
```

### Indexها و EXPLAIN

- dashboard/list: `jobs_user_id_created_at_idx` روی `(user_id, created_at DESC)`؛ query `WHERE user_id = ... ORDER BY created_at DESC LIMIT 20` با Index Scan اجرا می‌شود.
- retention: index ترکیبی `jobs_status_created_at_idx` روی `(status, created_at)` برای فیلتر status وجود دارد، اما برای `status IN (...) ORDER BY created_at LIMIT 500` planner ابتدا status را bitmap می‌کند و سپس sort می‌زند. migration T64 یک index جزئی `jobs_retention_created_at_idx` روی `(created_at) WHERE status IN ('DONE','FAILED','EXPIRED')` اضافه می‌کند تا scan مرتب و محدود شود.
- `forecast_results` با PK روی `job_id` و `usage_ledger.job_id` با unique index برای cascade/set-null کافی‌اند.

> در اولین deploy این migration روی یک جدول بزرگ، ساخت index جزئی می‌تواند زمان‌بر و قفل‌کننده باشد؛ آن را طبق T63 با backup قبلی و در پنجره‌ی maintenance اجرا کنید.

نمونه EXPLAIN روی دیتابیس تست با ۲۰٬۰۰۰ job (داده‌ی representative، نه production):

```text
-- retention قبل از index جزئی: Bitmap Index Scan + Sort
Limit ... rows=500 actual time=13.011..13.104
  -> Sort ... Sort Method: top-N heapsort Memory: 95kB
       -> Bitmap Heap Scan on jobs ... rows=11569
            -> Bitmap Index Scan on jobs_status_next_attempt_at_idx

-- retention بعد از index جزئی
Limit ... rows=500 actual time=0.062..0.294
  -> Index Scan using jobs_retention_created_at_idx on jobs
       Index Cond: (created_at < (now() - '30 days'::interval))
       Execution Time: 0.362 ms

-- dashboard
Limit ... rows=20 actual time=0.058..0.073
  -> Index Scan using jobs_user_id_created_at_idx on jobs
       Index Cond: (user_id = '...'::uuid)
       Execution Time: 0.114 ms
```

### خطا و log

- `sweepOnce` خطای DB را برای تست/فراخوانی مستقیم propagate می‌کند.
- `handleInterval` خطا را catch می‌کند و app را crash نمی‌کند؛ فقط یک log امن می‌نویسد: `retention_sweep_failed errorName=<name> durationMs=<n>`.
- اجرای موفق log زیر را می‌نویسد: `retention_sweep deletedJobs=<n> batches=<n> durationMs=<n> cutoff=<ISO>`.
- هیچ user ID، payload، email یا secret در این logها نوشته نمی‌شود.

## ۱۶. Security review، audit و incident امنیتی (T65)

گزارش کامل و شواهد: [`../reports/SAAS_SECURITY_REVIEW_FA.md`](../reports/SAAS_SECURITY_REVIEW_FA.md). این بخش فقط cadence و دستورهای عملیاتی امن را نگه می‌دارد.

### Cadence پیشنهادی

| بازه | کار |
|---|---|
| هر PR | پس از افزودن remote: اجرای workflow `CI` و سبز شدن check `ci-success`؛ جزئیات در [`SAAS_CI_FA.md`](SAAS_CI_FA.md) |
| هر deploy | `docker compose config --quiet`، health، بررسی portها و headerها؛ اگر dependency تغییر کرده، audit دوباره |
| ماهانه | `npm --prefix apps/api audit --omit=dev` و `npm --prefix apps/web audit --omit=dev`؛ بررسی لاگ‌های خطای 5xx و 429 |
| هر فصل | بازبینی API keyهای فعال، rotate `JWT_ACCESS_SECRET`، revoke refresh tokenهای قدیمی، restore-test، بررسی cert و dependency update |
| هر incident | revoke فوری credential، rotate secret مرتبط، بررسی log با `requestId`/`jobId`، ثبت زمان/دامنه/اقدام |

- فقط runtime High/Critical blocker است؛ dev dependencyهای Moderate/Low برای اطلاع ثبت می‌شوند. `npm audit fix --force` بدون تست کامل ممنوع است.
- `pip-audit` اختیاری است و در این host نصب نبود؛ اگر نصب شد، `python3 -m pip_audit -r requirements.txt` و `-r requirements-worker.txt` را جداگانه ثبت کنید.
- اسکن image با Trivy/Snyk و image signing در T65 الزامی نیست و اگر ابزار نصب نبود، «اجرا نشد» ثبت می‌شود؛ PASS فرض نکنید.

### بررسی سریع امنیتی

```bash
# فقط nginx باید published port داشته باشد
docker compose --env-file infra/.env -f infra/compose.yml ps --format 'table {{.Service}}\t{{.Ports}}'
for svc in api web worker postgres redis; do
  docker inspect "signalo-$svc-1" --format '{{.Name}} {{json .HostConfig.PortBindings}}'
done

# non-root و read-only بودن worker
for svc in api web worker; do
  docker compose --env-file infra/.env -f infra/compose.yml exec -T "$svc" id -u
done

# سقف منابع و capabilityها (#28، بخش ۲۱): همه‌ی long-runningها باید memory/cpu/pids و cap_drop=ALL داشته باشند
for svc in postgres redis api web worker nginx; do
  docker inspect "signalo-$svc-1" --format '{{.Name}} mem={{.HostConfig.Memory}} nano_cpus={{.HostConfig.NanoCpus}} pids={{.HostConfig.PidsLimit}} capdrop={{json .HostConfig.CapDrop}} capadd={{json .HostConfig.CapAdd}}'
done
# سقف حافظه‌ی Redis باید عددی > 0 باشد (پیش‌فرض 512mb = 536870912)
docker compose --env-file infra/.env -f infra/compose.yml exec -T redis sh -c 'REDISCLI_AUTH="$REDIS_PASSWORD" redis-cli INFO memory' | grep -E '^maxmemory:|^maxmemory_policy:'
docker inspect signalo-worker-1 --format 'read_only={{.HostConfig.ReadonlyRootfs}} tmpfs={{json .HostConfig.Tmpfs}} security={{json .HostConfig.SecurityOpt}}'

# headerهای بیرونی و CORS بسته
curl -k -sSI https://localhost/ | grep -Ei 'strict-transport-security|x-content-type-options|x-frame-options|referrer-policy|permissions-policy|content-security-policy|^server:'
curl -k -sSI https://localhost/api/health | grep -Ei 'cache-control|content-security-policy|x-powered-by'
curl -k -sS -D - -o /dev/null -H 'Origin: https://untrusted.example' https://localhost/api/health | grep -i access-control || echo 'CORS closed'
# CSP وب باید روی HTML باشد و CSP API جدا بماند؛ برای هر کدام دقیقاً یک هدر انتظار می‌رود
for p in / /login /dashboard /blog; do printf '%s: ' "$p"; curl -k -sSI "https://localhost$p" | grep -ci '^content-security-policy:'; done
printf '/api/health: '; curl -k -sSI https://localhost/api/health | grep -ci '^content-security-policy:'

# cookie فقط از مسیر register/login؛ مقدار آن را چاپ نکنید
curl -k -sS -o /dev/null -D - -H 'Content-Type: application/json' \
  --data '{"email":"security-check@example.com","password":"<test-password>"}' \
  https://localhost/api/auth/register | grep -i '^set-cookie:' | sed -E 's/(signalo_refresh=)[^;]+/\1<redacted>/'
```

انتظار: `uid` غیر صفر، `read_only=true` برای worker، سقف منابع و `cap_drop=ALL` روی همه‌ی سرویس‌های long-running با `capadd` فقط به‌اندازه‌ی جدول بخش ۲۱ و `maxmemory` عددی روی Redis، فقط nginx با `80/443`، HSTS/nosniff/DENY/Referrer/Permissions و CSP روی HTTPS، `cache-control: no-store` روی API، نبود `x-powered-by` و `access-control-allow-origin`، و cookie با `HttpOnly; Secure; SameSite=Strict; Path=/api/auth`. در محیط production سرویس API باید `NODE_ENV=production` داشته باشد؛ Compose این مقدار را صریح ست می‌کند.

### CSP وب و API (issue #36)

سه لبه‌ی nginx همین سیاست را برای HTML وب می‌فرستند و باید هم‌زمان به‌روزرسانی شوند:

- `infra/nginx/conf.d/default.conf` (استک Compose)
- `infra/nginx/host/signalo.avyd.ir.conf` (vhost سیستم‌nginx در staging)
- `infra/nginx/conf.d/e2e.conf` (استک disposable پلی‌رایت)

مقدار در `map $uri $web_csp` تعریف شده است: برای `/api/` رشته‌ی خالی است تا `add_header`
هدر را اضافه نکند و پاسخ API فقط CSP خودش را از helmet داشته باشد (دو CSP هم‌زمان
intersection می‌شوند و می‌توانند Swagger UI یا صفحه‌ی خطای API را بشکنند). برای HTML وب:

| directive | مقدار | دلیل (بررسی‌شده در `apps/web`) |
|---|---|---|
| `default-src` | `'self'` | پیش‌فرض بسته برای هر مقصد تعریف‌نشده |
| `script-src` | `'self' 'unsafe-inline'` | Next App Router داده‌ی RSC و bootstrap را در `<script>` inline می‌نویسد؛ CSP مبتنی بر nonce نیازمند middleware در خود وب است. `'unsafe-eval'` عمداً نیست: پشت لبه فقط build تولیدی standalone سرو می‌شود (`next dev` از nginx پروکسی نمی‌شود) |
| `style-src` | `'self' 'unsafe-inline'` | استایل Tailwind از همان origin؛ style attributeهای React (نوار پیشرفت، legend چارت، `global-error`) |
| `img-src` | `'self' data: https:` | تصاویر/آیکون‌های محلی، پس‌زمینه‌ی SVG به‌صورت `data:` در `globals.css`، و کاور بلاگ که ادمین URL خارجی دلخواه وارد می‌کند |
| `font-src` | `'self'` | Vazirmatn از `@fontsource-variable/vazirmatn` و از همان origin سرو می‌شود |
| `connect-src` | `'self'` | فقط fetchهای same-origin به `/api/`؛ web در build تولیدی WebSocket باز نمی‌کند (HMR فقط در dev) |
| `object-src` | `'none'` | هیچ plugin/embedی استفاده نمی‌شود |
| `base-uri` | `'self'` | جلوگیری از تزریق `<base>` |
| `form-action` | `'self'` | فرم‌ها same-origin هستند؛ ریدایرکت درگاه پرداخت با `window.location` است نه submit فرم |
| `frame-ancestors` | `'none'` | هم‌راستا با `X-Frame-Options: DENY` |

نکته‌های rollout:

- سیاست مستقیماً enforcing است (نه Report-Only) چون کل مجموعه‌ی Playwright با آن سبز شد:
  ۱۸ تست شامل چارت‌ها و fontها، بدون هیچ خطای CSP در console. fixture خودکار
  `apps/web/e2e/fixtures.ts` هر تست e2e را روی هر خطای console مرتبط با CSP fail می‌کند و
  `apps/web/e2e/csp.spec.ts` روی مسیرهای marketing/auth/dashboard/blog دقیقاً یک CSP
  (و برای `/api/health` فقط CSP ‏helmet) را assert می‌کند.
- اگر تغییر آینده‌ای سیاست را شکست، به‌جای حذف آن، در هر سه فایل نام هدر را موقتاً به
  `Content-Security-Policy-Report-Only` (با همان مقدار) تغییر دهید، خطاها را از console
  مرورگر/گزارش e2e جمع کنید، منبع را مجاز یا کد را اصلاح کنید و سپس دوباره enforcing کنید.
  collector ‏`report-uri` نداریم؛ console مرورگر و خروجی Playwright منبع گزارش هستند.
- تله‌ی `add_header`: اگر یک `location` هر `add_header` خودش را تعریف کند، همه‌ی
  هدرهای سطح `server` برای آن location حذف می‌شوند. هدرها را در سطح server نگه دارید یا
  مجموعه‌ی کامل را در location تکرار کنید؛ بعد از هر تغییر با curl روی همان مسیرها
  بررسی کنید.
- vhost میزبان و `default.conf` باید همیشه یک سیاست داشته باشند (کامنت بالای فایل‌ها هم
  همین را می‌گوید)؛ e2e.conf همان سیاست را برای تست واقعی مرورگر اجرا می‌کند.

### Incident: لو رفتن token یا API key

1. **API key:** با JWT یک session معتبر، key مشکوک را revoke کنید:
   ```bash
   curl -X DELETE -H "Authorization: Bearer $ACCESS_TOKEN" \
     https://localhost/api/api-keys/<api-key-id>
   ```
   اگر JWT در دسترس نیست، در DB فقط با تأیید incident owner: `UPDATE api_keys SET revoked_at = now() WHERE revoked_at IS NULL AND prefix = '<prefix>';`
2. **refresh token / session:** همه‌ی refresh tokenهای کاربر یا کل سیستم را revoke کنید:
   ```sql
   UPDATE refresh_tokens SET revoked_at = now() WHERE revoked_at IS NULL;
   ```
   سپس `JWT_ACCESS_SECRET` را rotate کنید تا access tokenهای فعلی حداکثر تا TTL کوتاه بی‌اعتبار شوند. access token عمداً stateless است و تا انقضا قابل revoke نیست.
3. **secret infrastructure:** طبق بخش ۱۱ `POSTGRES_PASSWORD`، `REDIS_PASSWORD` یا TLS cert را rotate کنید. بعد از هر rotate health و login/forecast ساده را تست کنید.
4. **بررسی log:** با `requestId` و `jobId`، بازه‌ی incident را در API/worker/nginx بررسی کنید. هیچ token، cookie، key، password یا payload حساس را در ticket کپی نکنید.
5. **ثبت incident:** زمان شروع/کشف، منبع، credentialهای revoke‌شده، secretهای rotate‌شده، داده‌ی در معرض خطر و اقدامات بعدی را ثبت کنید. اگر داده‌ی کاربر در خطر است، تصمیم اطلاع‌رسانی را با owner بگیرید.

## ۱۷. CI و security gate (T66)

راهنمای کامل CI، jobها، cache/artifact، branch protection و محدودیت remote: [`SAAS_CI_FA.md`](SAAS_CI_FA.md). فایل workflow: [`../../.github/workflows/ci.yml`](../../.github/workflows/ci.yml).

- jobهای مستقل: `python` (legacy/SaaS/contract)، `python-integration` (Redis واقعی)، `api` (Postgres/Redis + migrate/seed/auth e2e)، `web`، `audit` و `e2e` (Playwright + Compose). aggregator نهایی `ci-success` است.
- `audit` فقط runtime dependencyهای High/Critical را gate می‌کند؛ Moderateهای dev مطابق T65 فقط informational هستند.
- secret scan سبک روی فایل‌های tracked، private key header و کلید کامل `sgk_<prefix>_<secret>` را پیدا می‌کند و فقط نام فایل را چاپ می‌کند.
- هیچ secret یا `infra/.env` در workflow نیست؛ `infra/.env` فقط داخل runner E2E ساخته می‌شود و artifact آپلود نمی‌شود.
- **وضعیت فعلی:** repo remote ندارد و T66 در حالت **Prepared / External verification blocked** است. GitHub Actions و branch protection واقعی اجرا/تأیید نشده‌اند. پس از افزودن remote و سبز شدن اولین PR، check `ci-success` را required کنید.
- **هشدار:** فعال‌سازی «Require a pull request before merging» commit مستقیم روی `main` را مسدود می‌کند؛ این تصمیم باید توسط مالک repo گرفته شود.

معادل محلی سریع:

```bash
make test-all
make test-db-up && make migrate-test && make test-api-auth && make test-db-down
make test-e2e
npm --prefix apps/api audit --omit=dev --audit-level=high
npm --prefix apps/web audit --omit=dev --audit-level=high
```

## ۱۸. OpenAPI/Swagger (T67)

OpenAPI در production پیش‌فرض **خاموش** است (`ENABLE_SWAGGER=false` در `infra/.env.example`). برای فعال‌سازی فقط در محیط قابل‌اعتماد یا برای onboarding مصرف‌کننده:

```bash
# در infra/.env
ENABLE_SWAGGER=true

docker compose --env-file infra/.env -f infra/compose.yml up -d --force-recreate api
curl -k -fsS https://localhost/api/docs-json > /dev/null
curl -k -fsS https://localhost/api/docs > /dev/null
```

برای غیرفعال کردن، مقدار را `false` کنید و دوباره API را recreate کنید؛ سپس هر دو مسیر باید `404` بدهند:

```bash
curl -k -o /dev/null -s -w '%{http_code}\n' https://localhost/api/docs
curl -k -o /dev/null -s -w '%{http_code}\n' https://localhost/api/docs-json
```

- **هشدار:** routeهای docs با `SwaggerModule` خارج از guardهای Nest سرو می‌شوند. در حالت فعال، UI و JSON **عمومی** هستند و به JWT/API Key نیاز ندارند. این را در production فقط با تصمیم صریح فعال کنید و در صورت امکان دسترسی را در nginx یا شبکه محدود کنید.
- OpenAPI از DTOها/controllerها تولید می‌شود و `contracts/v1` منبع حقیقت است؛ تست drift در `npm --prefix apps/api run test:e2e` اجرا می‌شود.
- هیچ secret، token یا endpoint داخلی در spec نیست؛ با این حال JSON تولیدشده را قبل از انتشار عمومی بررسی کنید.
- راهنمای مصرف‌کننده و مثال‌ها: [`SAAS_API_FA.md`](SAAS_API_FA.md).

## ۱۹. خارج از scope

- HA، replica، failover و multi-region
- autoscaling و scale افقی API (تا P2 ممنوع)
- PITR، WAL archiving و backup transaction log
- backup/restore Redis و stream‌ها
- backup رمزنگاری‌شده‌ی خودکار یا upload به object storage به‌عنوان بخشی از این repo
- certbot/renewal خودکار
- Prometheus/Grafana/ELK/Sentry و alerting سنگین
- Swagger UI سفارشی سنگین، theme یا CSP جداگانه

## ۲۰. پروفایل، ادمین و SMTP

### ساخت و مدیریت ادمین

```bash
make admin-grant EMAIL=admin@example.com
make admin-list
make admin-revoke EMAIL=admin@example.com
```

- کاربر باید از قبل ثبت‌نام کرده باشد.
- آخرین ادمین فعال قابل revoke نیست.
- demote/disable ادمین از پنل هم فوری اثر می‌کند؛ `RolesGuard` نقش را از DB می‌خواند.

### SMTP

- `MAIL_MODE=disabled` فقط برای محیطی است که ایمیل نمی‌خواهد؛ endpointهای verification/reset با `503 EMAIL_NOT_CONFIGURED` پاسخ می‌دهند.
- `MAIL_MODE=log` فقط local؛ پیام‌ها در `MAIL_OUTBOX_DIR` با mode 600 نوشته می‌شوند. در production ممنوع است.
- production باید `MAIL_MODE=smtp` با `SMTP_HOST/PORT/SECURE/USER/PASSWORD/MAIL_FROM` باشد.
- شکست ارسال ایمیل در register نباید حساب را rollback کند؛ در forgot/reset پاسخ عمومی 202 حفظ می‌شود. توکن یا لینک کامل هرگز در log چاپ نمی‌شود.
- TTLها: verification ۲۴ ساعت، email change ۱ ساعت، password reset ۱ ساعت؛ همه single-use و hash‌شده.

### پشتیبانی کاربر

- برای قفل حساب از `/admin/users/[id]` → disable استفاده کنید؛ JwtAuthGuard وضعیت حساب را در هر درخواست از DB می‌خواند، بنابراین refresh/API key/job و access token جاری فوراً بسته می‌شوند.
- resend verification و trigger reset رمز، رمز یا توکن را به ادمین نشان نمی‌دهد.
- revoke همه نشست‌ها یا همه API keyهای کاربر از تب امنیت همان صفحه انجام می‌شود.
- درخواست حذف حساب را می‌توانید از همان صفحه لغو کنید؛ این کار حساب را دوباره فعال می‌کند.
- refund فقط ثبت داخلی است؛ بازپرداخت واقعی باید در پنل زرین‌پال/فرایند مالی انجام شود.

### تغییر رفتار seed

`apps/api/prisma/seed.sql` دیگر پلن‌های موجود را overwrite نمی‌کند. از این نسخه:
- DB منبع حقیقت پلن‌هاست.
- تغییر قیمت/سهمیه از `/admin/plans` انجام می‌شود.
- روی DB خالی، seed همان `free` و `pro` اولیه را می‌سازد.
- اگر عمداً می‌خواهید پلن‌ها را به مقدار اولیه برگردانید، این کار را دستی و پس از backup انجام دهید.

## ۲۱. محدودیت منابع و capabilityها (issue #28)

از #28 همه‌ی سرویس‌های long-running در `infra/compose.yml` سقف `deploy.resources.limits` (حافظه/CPU/PID) و `cap_drop: ["ALL"]` دارند؛ فقط capabilityهایی که entrypoint هر image واقعاً لازم دارد برگردانده شده‌اند (جدول پایین). هدف، containment همسایه‌ی پرسروصدا روی میزبان مشترک است: spike حافظه‌ی worker یا رشد stream ریدیس فقط همان کانتینر را OOM/throttle می‌کند و نباید Postgres و vhostهای دیگر روی همان میزبان را گرسنه کند. سرویس یک‌بارمصرف `migrate` (پروفایل `tools`) عمداً بدون limit است — long-running نیست.

### پیش‌فرض میزبان

- مقادیر بر اساس میزبان استیجینگِ مشترک تنظیم شده‌اند (system nginx هاست به‌جای nginx کامپوز + vhostهای دیگر؛ [`SAAS_STAGING_FA.md`](SAAS_STAGING_FA.md)): حداقل فرض‌شده **۴GB RAM و ۲ vCPU**، مقدار توصیه‌شده **۸GB RAM و ۴ vCPU**.
- سقف‌ها **ceiling هستند نه رزرو**: جمع سقف‌های حافظه‌ی پایه حدود ۴٫۹GB است (بدون mailpit) و لازم نیست هم‌زمان مصرف شوند؛ روی میزبان کوچک‌تر از ۴GB (یا اگر سرویسی واقعاً به سقفش می‌خورد) با overlay مقدار را جابه‌جا کنید (بخش tuning پایین)، نه با حذف سقف.

### جدول سرویس‌ها

| سرویس | حافظه | CPU | PID | `cap_add` (روی `cap_drop: [ALL]`) | دلیل خلاصه |
|---|---|---|---|---|---|
| `postgres` | `768m` | `2.0` | `512` | `CHOWN`، `SETUID`، `SETGID`، `DAC_OVERRIDE`، `FOWNER` | ‏`shared_buffers` پیش‌فرض ۱۲۸m + بک‌اندها/`work_mem`؛ entrypoint روی data dir ‏`chown/chmod` و سپس `su postgres` می‌زند؛ روی volume موجود (دایرکتوری ۰۷۰۰ متعلق به postgres) برای traversal ‏`find` و `chmod` به این دو cap هم نیاز دارد (بخش شواهد boot) |
| `redis` | `768m` | `1.0` | `128` | `CHOWN`، `SETUID`، `SETGID`، `DAC_OVERRIDE` | سقف کانتینر بالای `--maxmemory` (پیش‌فرض `512mb`) برای سرریز bufferها و fork ‏COW هنگام AOF rewrite؛ entrypoint فایل‌های `/data` را chown و با setpriv به کاربر redis می‌افتد؛ روی volume موجود برای traversal ‏`appendonlydir` ‏(۰۷۰۰) به `DAC_OVERRIDE` هم نیاز دارد |
| `api` | `768m` | `2.0` | `256` | — | حافظه‌ی Nest/Prisma بالای RSS بیکار (~۲۰۰m) برای spike درخواست، هش Argon2 و consumerهای درون‌پروسه؛ `USER node` و پورت ۳۰۰۱ نیازی به cap ندارد |
| `web` | `512m` | `1.0` | `256` | — | ‏SSR نکست standalone بالای RSS بیکار؛ `USER node` و پورت ۳۰۰۰ نیازی به cap ندارد |
| `worker` | `2g` | `2.0` | `512` | — | بالاترین سقف‌ها: inference ‏scikit-learn/پانداس روی سری کندل هر job اوج مصرف استک است و spike آن باید فقط همان job/کانتینر را بکشد؛ `USER app` نیازی به cap ندارد |
| `nginx` | `128m` | `1.0` | `128` | `NET_BIND_SERVICE`، `DAC_OVERRIDE`، `CHOWN`، `SETUID`، `SETGID` | ردپای کوچک پروکسی (`worker_connections 1024`، کش سشن SSL ده‌مگی)؛ استثناها پایین با شواهد boot |
| `mailpit` (پروفایل `mail`) | `256m` | `0.5` | `128` | — | اینباکس صرفاً توسعه‌ای؛ با `cap_drop: [ALL]` و بدون هیچ capی بوت و پاسخ می‌دهد (پورت‌های ۱۰۲۵/۸۰۲۵ بالای ۱۰۲۴‌اند) |
| `nginx-e2e` (فقط overlay ‏e2e) | `128m` | `1.0` | `128` | `NET_BIND_SERVICE`، `CHOWN`، `SETUID`، `SETGID` | همان `nginx` پایه ولی HTTP-only و بدون کلید TLS، پس `DAC_OVERRIDE` ندارد |

### چرا دقیقاً همین capها؟ (شواهد boot)

هر ترکیب با `docker run --cap-drop ALL` روی همان imageها و دقیقاً همان کانفیگ تست شد؛ هر cap افزوده‌شده یک خطای مشاهده‌شده‌ی مشخص دارد:

- **postgres:** با ALL تنها روی `chmod: ... Operation not permitted` و `failed switching to 'postgres': operation not permitted` می‌افتد؛ با `CHOWN+SETUID+SETGID` ‏init کامل و `accepting connections` می‌دهد.
- **redis:** با ALL تنها `setpriv: setresuid failed: Operation not permitted`؛ بدون `CHOWN` روی فایل root-owned داخل volume با `chown: Operation not permitted` می‌افتد؛ با هر سه‌تا `Ready to accept connections` و `PING` سبز است.
- **postgres/redis روی volume موجود (اصلاحیه‌ی #28):** تست‌های بالا روی volume تازه بودند و یک حالت واقعی را پوشش ندادند: بعد از init، دایرکتوری داده‌ی postgres ‏(۰۷۰۰، مالک postgres) و `appendonlydir` ریدیس ‏(۰۷۰۰، مالک redis، از umask ‏۰۰۷۷) روی volume موجود می‌مانند، درحالی‌که دایرکتوری تصویر پیش از init در دسترس traversal است (برای همین boot روی volume تازه سبز بود و استیجینگ روی volume قدیمی وارد restart loop شد). entrypoint روت در هر boot با `find ... -exec chown` روی data dir می‌گردد؛ بدون `DAC_OVERRIDE` این traversal با `find: /var/lib/postgresql/data: Permission denied` (postgres) و `find: ./appendonlydir: Permission denied` (redis) — و چون اسکریپت `set -e` دارد — با خروج و restart loop تمام می‌شود. روی volume موجودِ ساخته‌شده بدون هیچ cap/limit و با داده‌ی آزمایشی، تفکیک اعمال شد: فقط-limits ‏(`768m`/`2.0`/`512`) و فقط-pids سبز بودند، فقط-caps با همان خطای `find` افتاد؛ پس عامل شکست همان `cap_drop` است، نه سقف‌ها. ‏`FOWNER` به‌تنهایی traversal را درست نمی‌کند؛ با `DAC_OVERRIDE` postgres بوت می‌شود ولی `chmod`های entrypoint (`chmod 00700` روی PGDATA و `chmod 03775` روی `/run/postgresql`) هنوز `Operation not permitted` می‌دهند — با `DAC_OVERRIDE+FOWNER` هر دو تمیز و `pg_isready`/`SELECT` سبز است، پس postgres هر دو cap را دارد. ریدیس با `DAC_OVERRIDE` تنها (بدون `FOWNER`) روی volume موجود تمیز بوت شد و داده‌اش سالم ماند، پس `FOWNER` به ریدیس اضافه نشد؛ `cap_drop: [ALL]` و همه‌ی limitها/pids و `--maxmemory` در هر دو سرویس حفظ شده‌اند و بقیه‌ی سرویس‌ها دست‌نخورده مانده‌اند.
- **nginx پایه:** کانفیگ روی پورت‌های ممتاز (privileged) ۸۰/۴۴۳ گوش می‌دهد (`infra/nginx/conf.d/default.conf`)، پس `NET_BIND_SERVICE` استثنای bind است — در این Docker (`net.ipv4.ip_unprivileged_port_start=0`) عملاً بدون آن هم bind می‌شود، ولی آن sysctl قرارداد repo نیست (روی میزبان‌های دیگر پیش‌فرض ۱۰۲۴ است و bind می‌شکست) و این cap دقیقاً و فقط برای bind پورت پایین است. ‏`DAC_OVERRIDE` لازم شد چون master روت باید `privkey.pem` را بخواند که `scripts/dev-certs.sh` با mode ‏۶۰۰ و مالک کاربر هاست می‌سازد؛ بدون آن `Permission denied` روی کلید TLS دیده شد. ‏`CHOWN` برای `chown` مسیرهای `*_temp` به کاربر nginx (`chown("/var/cache/nginx/client_temp", 101) failed`) و `SETUID/SETGID` برای افتادن workerها طبق `user nginx;` (`setgid(101) failed`) لازم شدند.
- **nginx-e2e:** همان تست با کانفیگ HTTP-only ‏e2e و بدون `DAC_OVERRIDE` هم بوت شد (کلید TLS ندارد) — فقط همان چهار cap برگردانده شد.
- **api/web/worker/mailpit:** کاربر نهایی غیرروت (یا در mailpit پورت‌های بالای ۱۰۲۴) است؛ در boot کامل استک یکتا همه healthy بالا آمدند و `CapAdd` آن‌ها خالی ماند.

> توجه: از issue #30 ‏`read_only`، ‏`no-new-privileges`، tmpfsهای لازم و digest pinning هم اعمال شده‌اند؛ جدول و شواهد در بخش ۲۲ آمده است.

### Redis: سقف `maxmemory` و معناشناسی rejection

- مقدار از `REDIS_MAXMEMORY` در `infra/.env` می‌آید (در [`../../infra/.env.example`](../../infra/.env.example) با پیش‌فرض `512mb`) و در `compose.yml` فقط داخل آرگومان `command` ریدیس interpolate می‌شود؛ این کلید **هرگز** به‌صورت env وارد هیچ کانتینری نمی‌شود (قاعده‌ی #13 دست‌نخورده) و در `docker inspect` فقط به‌صورت آرگومان command — یک مقدار sizing غیرsecret — دیده می‌شود. ‏`infra/.env` قدیمی بدون این کلید با همان پیش‌فرض `512mb` بوت می‌شود.
- سیاست **`noeviction` عمداً حفظ شده**: در سقف، ریدیس نوشتن را با خطای OOM رد می‌کند (`command not allowed when used memory > 'maxmemory'` — روی استک یکتا با پر کردن عمدی تا سقف اثبات شد)؛ هیچ job یا کلید صف خاموشانه evict نمی‌شود. سمت شکست، publish/stream و rate-limit خطا می‌گیرند و sweeper/jobها دوباره تلاش می‌کنند — یعنی خرابی loud است، نه گم‌شدن خاموش صف. **به `allkeys-lru` سوئیچ نکنید.**
- سقف کانتینر (`768m`) بالای `maxmemory` نگه داشته شده تا output buffer کلاینت‌ها، تکه‌تکه‌شدن (fragmentation) و جهش COW فورک AOF rewrite جا شوند. اگر `REDIS_MAXMEMORY` را بالا می‌برید، **هم‌زمان** limit حافظه‌ی کانتینر را در overlay بالا ببرید و `maxmemory` را خوب پایین‌تر از سقف کانتینر نگه دارید.
- **هشدار قبل از rejection (توصیه‌ی عملیاتی):** روی نسبت `used_memory / maxmemory` در مانیتورینگ میزبان آلارم بگذارید (مثلاً هشدار در ۷۰٪ و بحرانی در ۸۵٪) تا پیش از شروع rejection فرصت بررسی `XLEN`/streamها و علت رشد (بخش ۷) باشد؛ خود repo آلرتر داخلی ندارد، پس این روی لایه‌ی مانیتورینگ میزبان است.

چک سریع سقف و مصرف:

```bash
docker compose --env-file infra/.env -f infra/compose.yml exec -T redis sh -c 'REDISCLI_AUTH="$REDIS_PASSWORD" redis-cli INFO memory' | grep -E 'used_memory_human|maxmemory'
```

### overlayها و tuning

محدودیت‌ها در فایل پایه‌اند و در `staging`/`test`/`e2e` خودکار به ارث می‌رسند (در staging سرویس `nginx` کامپوز اصلاً بالا نمی‌آید چون system nginx هاست لبه است؛ سقف‌های `web`/`api` همان پایه‌اند). تنها استثنای تعریف‌شده `nginx-e2e` در overlay ‏e2e است که سرویسش فقط آنجاست. برای جابه‌جایی سقف روی یک میزبان خاص، overlay جدا بسازید و کل بلوک limits هر سرویس را صریح بنویسید؛ مثال بالا بردن worker و redis روی میزبان بزرگ‌تر:

```yaml
services:
  worker:
    deploy:
      resources:
        limits:
          memory: 3g
          cpus: "3.0"
          pids: 512
  redis:
    deploy:
      resources:
        limits:
          memory: 1536m
          cpus: "1.0"
          pids: 128
    # هم‌زمان REDIS_MAXMEMORY را در infra/.env متناسب بالا ببرید (مثلاً 1gb)
```

### اثبات containment

روی استک یکتا، یک کانتینر throwaway با همان پروفایل worker (`2g`/دو CPU/`512` PID و `cap_drop: [ALL]`) عمداً با تخصیص حافظه balloon شد و در سقف خودش `OOMKilled` گرفت (exit 137)؛ در همان فاصله Postgres روی `pg_isready` و `SELECT 1` پاسخ داد و همه‌ی سرویس‌ها healthy ماندند. همین تست را هرگز روی کانتینر واقعی worker/postgres اجرا نکنید — فقط کانتینر یک‌بارمصرف با همان پروفایل.

## ۲۲. سخت‌سازی imageها: read_only، no-new-privileges و digest pinning (issue #30)

از #30 همه‌ی سرویس‌های long-running علاوه بر محدودیت‌ها/capهای #28 (بخش ۲۱) این‌ها را هم دارند: root filesystem فقط-خواندنی (`read_only: true`)، `security_opt: [no-new-privileges:true]` و tmpfs فقط برای مسیرهایی که واقعاً نوشته می‌شوند. `worker` از قبل همین وضع را داشت و دست‌نخورده ماند. تصاویر پایه هم با digest پین شده‌اند (پایین) و image مربوط به API به دو image تقسیم شده است: runtime باریک و tools.

### read_only و tmpfs هر سرویس

| سرویس | `read_only` | `tmpfs` | `no-new-privileges` | نوشتنی‌های پایدار/استثنا |
|---|---|---|---|---|
| `postgres` | بله | `/tmp`، `/var/run/postgresql` | بله | `pgdata` volume روی `/var/lib/postgresql/data` (socket و temp با restart پاک می‌شوند و مشکلی نیست) |
| `redis` | بله | `/tmp` | بله | `redisdata` volume روی `/data` برای AOF/RDB |
| `api` | بله | `/tmp` | بله | فقط `HOME`/`TMPDIR=/tmp` (کش موتور Prisma و فایل‌های موقت argon2/Node) |
| `web` | بله | `/tmp`، `/app/.next/cache` | بله | کش ISR/fetch/image نکست (قابل دور ریختن؛ بعد از هر recreate از نو ساخته می‌شود) |
| `worker` | بله (از قبل) | `/tmp` | بله (از قبل) | — |
| `nginx` | بله | `/var/cache/nginx`، `/run`، `/tmp` | بله | logها مستقیماً به `/dev/stdout`/`/dev/stderr` می‌روند (#67)؛ TLS و کانفیگ فقط mount خواندنی |
| `nginx-e2e` (overlay) | بله | همان `nginx` | بله | همان `nginx` بدون کلید TLS و بدون `DAC_OVERRIDE` |
| `mailpit` (پروفایل `mail`) | بله | `/tmp` | بله | store در حافظه است؛ فقط سرویس توسعه‌ای |
| `migrate` (پروفایل `tools`) | بله | `/tmp` | بله | `cap_drop: [ALL]`؛ Prisma engine cache و فایل موقت SQL بوت‌استرپ فقط در `/tmp` نوشته می‌شوند |

- `no-new-privileges` مانع **افتادن** سطح دسترسی entrypointهای root به کاربر سرویس (su/setpriv در postgres/redis و user nginx) نمی‌شود؛ فقط گرفتن privilege جدید از طریق setuid/setgid باینری‌ها یا file capability را می‌بندد.
- capها همان‌هایی هستند که در بخش ۲۱ با شواهد مشخص شده‌اند (`postgres`: ‏`CHOWN`/`SETUID`/`SETGID`/`DAC_OVERRIDE`/`FOWNER`; `redis`: چهار cap بدون `FOWNER`; `nginx`: ‏`NET_BIND_SERVICE`/`DAC_OVERRIDE`/`CHOWN`/`SETUID`/`SETGID`). `read_only`/`no-new-privileges` این capها را حذف نکرده‌اند.
- استثنای مستند: `MAIL_MODE=log` (فقط خارج از production؛ production آن را رد می‌کند) فایل‌ها را در `MAIL_OUTBOX_DIR` می‌نویسد. با rootfs خواندنی، یا `MAIL_OUTBOX_DIR` را به یک volume/tmpfs قابل نوشتن اشاره دهید یا برای آن محیط `read_only` را در overlay بردارید. حالت پیش‌فرض `disabled` و حالت `smtp` نوشتنی روی دیسک لازم ندارند.
- tmpfsها عمداً ephemeral هستند: socket پستگرس، فایل‌های temp nginx، cache ISR و `/tmp` بعد از restart/recreate خالی می‌شوند. هیچ داده‌ی پایدار یا صفی آن‌جا نگهداری نمی‌شود؛ داده‌ی واقعی فقط در volumeها و Postgres/Redis است.

### شواهد boot روی volume موجود

برای هر hardening که رفتار runtime را عوض می‌کند، الگوی اثبات این بود: **اول boot ساده روی volume تازه، نوشتن داده، سپس recreate با همان volume و تنظیمات سخت‌شده** (بعد از #28 که فقط روی volume تازه تست کرده بود و روی staging شکست):

- **postgres:** boot ساده، ساخت جدول و درج رکورد، حذف کانتینر؛ boot سخت‌شده (`--read-only --tmpfs /tmp --tmpfs /var/run/postgresql --security-opt no-new-privileges --cap-drop ALL` + پنج cap بخش ۲۱) روی همان volume: `pg_isready` سبز، `SELECT` رکورد قبلی را برگرداند و log بدون خطای `chmod`/`find` بود.
- **redis:** boot ساده با AOF، نوشتن کلید و `SAVE`، حذف کانتینر؛ boot سخت‌شده روی همان volume: `PING` سبز، کلید خوانده شد و log بارگذاری `appendonly.aof*` را نشان داد.
- **nginx:** nginx هیچ volume پایدار ندارد؛ وضعیت «موجود» معادلش کلید TLS متعلق به کاربر هاست با mode 600 و دایرکتوری‌های cache در لایه‌ی کانتینر است. boot ساده، سپس recreate سخت‌شده با همان mountها: `curl -k https://127.0.0.1/healthz` پاسخ `200` داد و pid/tempها در tmpfs ساخته شدند.
- **استک کامل یکتا (پروژه‌ی جدا + env تولیدشده‌ی موقت):** همه‌ی سرویس‌های پایه (`postgres`، `redis`، `api`، `web`، `worker`، `nginx`) با `up -d --wait` healthy شدند؛ صفحه‌ی `/login`، `/healthz`، `/api/health/ready`، `/sitemap.xml` و `/blog/rss.xml` (مسیرهای ISR) با TLS خودامضا `200` دادند.
- **E2E کامل روی همان نوع استک یکتا:** ۱۶ تست Playwright سبز شد، از جمله «submits a forecast, polls to DONE…» و «runs a catalog strategy…» که یک job پیش‌بینی را از UI تا worker تا نتیجه‌ی DONE پوشش می‌دهند؛ seed و `seed:e2e-admin` هم با `migrate` سخت‌شده اجرا شدند.

بررسی وضعیت runtime:

```bash
docker inspect <container> --format '{{.HostConfig.ReadonlyRootfs}} {{.HostConfig.SecurityOpt}} {{.HostConfig.Tmpfs}}'
```

### Digest pinning تصاویر پایه

هر `FROM` در `infra/docker/*.Dockerfile` و هر `image:` در Compose (postgres/redis/nginx/mailpit و nginx-e2e) به digest لیست manifest (multi-arch index) پین شده است؛ تگ خوانا در comment همان خط/بالای آن می‌ماند:

| تصویر (تگ خوانا) | digest پین‌شده | تاریخ |
|---|---|---|
| `node:22-bookworm-slim` | `sha256:bb1bfa8eeb0ecbb463fc52f1b689d147b73f53cc57ab6cf0d22eb27504e27070` | 2026-12-16 |
| `python:3.12-slim` | `sha256:5b5fe805d367f8f5a359ded6ab2652b7f9a206453ee6ee789c0045ba6ec15016` | 2026-12-16 |
| `postgres:16-alpine` | `sha256:74da1b01945a2d0fa0970e7fdcb172e5b8efc45f87d0ead19be6f95f0c0e663d` | 2026-12-16 |
| `redis:7-alpine` | `sha256:7f7d30b7fdd09467bac58198a1f166dd69789d348d4fe859cccb20e0cf287fbe` | 2026-12-16 |
| `nginx:1.27-alpine` | `sha256:65645c7bb6a0661892a8b03b89d0743208a18dd2f3f17a54ef4b76fb8e2f2a10` | 2026-12-16 |
| `axllent/mailpit:v1.27` | `sha256:e22dce5b36f93c77082e204a3942fb6b283b7896e057458400a4c88344c3df68` | 2026-12-16 |

**رویه‌ی به‌روزرسانی (کادنس پیشنهادی: ماهانه، هنگام advisory امنیتی تصویر پایه، و قبل از release):**

1. digest فعلی تگ را ببینید: `docker buildx imagetools inspect <tag>` (فیلد `Digest` همان index digest است). هرگز digest یک manifest مخصوص پلتفرم را پین نکنید؛ index digest روی amd64/arm64 هر دو کار می‌کند.
2. همان مقدار را در همه‌ی محل‌های تکرار (هر `FROM` و هر `image:`) جایگزین کنید و تاریخ comment را به‌روز کنید. برای یک تگ مشترک (مثل node در api/web) همه‌ی تکرارها باید یکی بمانند.
3. اعتبارسنجی: `docker compose --env-file infra/.env -f infra/compose.yml config --quiet` و همان دستور با `-f infra/compose.test.yml`، `-f infra/compose.staging.yml` و `-f infra/compose.e2e.yml` (برای E2E متغیرهای `E2E_*_PASSWORD` لازم‌اند).
4. build و boot روی یک پروژه‌ی یکتا (`docker compose -p <unique> ...`) و در صورت دسترس `make test-e2e E2E_PROJECT=<unique>`؛ سپس `down -v` فقط برای همان پروژه.
5. اگر تگ وجود نداشت یا digest عوض شده بود، اول changelog/breaking changes تصویر را بخوانید؛ برای postgres/redis صرفاً به‌خاطر تگ جدید، major/minor را جابه‌جا نکنید.

### Image مربوط به API: runtime باریک در مقابل tools

- `runtime` (stage آخر `api.Dockerfile`؛ همان `signalo-api:local`): فقط dependencyهای production (`npm ci --omit=dev --omit=optional`)، `dist/`، `prisma/` (schema/migrations/seed)، `package.json`، `contracts/v1` و کاتالوگ استراتژی. `src/`، `scripts/`، tsconfigها، ts-node، TypeScript، Jest و Prisma CLI عمداً نیستند. `source-map-support` چون در `dist/main.js` واقعاً require می‌شود به `dependencies` منتقل شد (نه devDependency).
- `tools` (`--target tools`؛ `signalo-api-tools:local`): dependency کامل، `src/`، `scripts/`، tsconfig و Prisma CLI/ts-node. مصرف‌کننده‌ها: سرویس `migrate`، دستورهای `admin:grant`/`admin:revoke`/`admin:list`، `dlq:requeue` و `seed:e2e-admin`. `make migrate` هر دو image را build می‌کند.
- بررسی محتوا:

```bash
docker run --rm signalo-api:local sh -c 'ls /app && ls /app/apps/api && npm ls --omit=dev --depth=0'
```

باید بدون `src/`، `scripts/`، `tsconfig.json`، `ts-node`، `typescript` و `prisma` باشد. اندازه‌ی image runtime در همین تغییر از ~۶۴۵MB به ~۳۷۶MB رسید (حذف devDependencies و ابزارهای تکراری).

## ۲۳. آشتی‌دادن پرداخت‌های PAID بدون اشتراک (`PaymentsReconciliationSweeper`، issue #31)

پرداخت در یک transaction جدا `PAID` می‌شود و فعال‌سازی پلن پس از آن انجام می‌شود؛ اگر فعال‌سازی شکست بخورد (مثلاً پلن هنگام callback غیرفعال بوده یا transaction فعال‌سازی rollback شود)، پول دریافت شده ولی کاربر entitlement ندارد و هیچ retry یا هشداری وجود نداشت. `PaymentsReconciliationSweeper` (ماژول payments) دوره‌ای پرداخت‌های `status=PAID AND subscription_id IS NULL` را پیدا می‌کند و همان `PaymentsService.activatePaidPayment` را دوباره صدا می‌زند.

### Claim-safety

`activatePaidPayment` قبل از خواندن پرداخت، با `SELECT id FROM "payments" WHERE id = ... FOR UPDATE` ردیف را قفل می‌کند و بعد از قفل دوباره `subscriptionId` را می‌خواند. بنابراین callback هم‌زمان و sweeper (یا دو اجرای موازی sweeper) هرگز یک پرداخت را دو بار extend نمی‌کنند: بازنده‌ی رقابت بعد از commit برنده، `subscriptionId` را می‌بیند و no-op برمی‌گردد. این sweeper idempotent است و تکیه‌اش روی همین قفل ردیف است، نه روی ترتیب اجرای پروسه‌ها.

### envها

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

| کلید | پیش‌فرض | بازه |
|---|---|---|
| `PAYMENTS_RECONCILE_ENABLED` | `true` | `true`/`false` |
| `PAYMENTS_RECONCILE_INTERVAL_SECONDS` | `300` | ۱۰ تا ۸۶۴۰۰ |
| `PAYMENTS_RECONCILE_BATCH_SIZE` | `50` | ۱ تا ۵۰۰ |
| `PAYMENTS_RECONCILE_MAX_BATCHES` | `4` | ۱ تا ۱۰۰ |
| `PAYMENTS_RECONCILE_MIN_AGE_SECONDS` | `60` | ۰ تا ۸۶۴۰۰ |
| `PAYMENTS_RECONCILE_RETRY_BASE_SECONDS` | `30` | ۱ تا ۸۶۴۰۰ |
| `PAYMENTS_RECONCILE_RETRY_MAX_SECONDS` | `3600` | ۱ تا ۸۶۴۰۰ (باید ≥ base باشد) |
| `PAYMENTS_RECONCILE_ALERT_AFTER_ATTEMPTS` | `5` | ۱ تا ۱۰۰۰ |

`infra/.env` قدیمی که این کلیدها را ندارد با همین پیش‌فرض‌ها boot می‌شود (compose.yml هم همان پیش‌فرض‌ها را تکرار می‌کند).

### دقیقاً چه چیزی retry می‌شود؟

- فقط پرداخت‌هایی که هم‌زمان `status=PAID`، `subscription_id IS NULL` و دست‌کم `PAYMENTS_RECONCILE_MIN_AGE_SECONDS` از `updated_at` آن‌ها گذشته باشد. پنجره‌ی سن، sweeper را از رقابت با callbackی که همین حالا در حال فعال‌سازی است دور نگه می‌دارد.
- هر اجرا حداکثر `PAYMENTS_RECONCILE_MAX_BATCHES × PAYMENTS_RECONCILE_BATCH_SIZE` پرداخت را در batchهای کنترل‌شده و بدون تکرار یک پرداخت در همان اجرا پردازش می‌کند.
- اگر فعال‌سازی موفق شود، `subscription_id` پرداخت ست می‌شود و از مجموعه‌ی هدف خارج می‌شود؛ پرداختِ قبلاً لینک‌شده هرگز دوره‌ی دوم نمی‌گیرد.
- اگر پرداخت بین query و قفل دیگر `PAID` نباشد (مثلاً refund/حذف)، رد می‌شود و failure حساب نمی‌شود.

### Backoff و جلوگیری از hot-loop

شکست فعال‌سازی transaction را rollback می‌کند و ردیف پرداخت (و `updated_at` آن) تغییر نمی‌کند؛ بنابراین بدون تغییر schema، وضعیت retry در حافظه‌ی همان پروسه نگه داشته می‌شود: هر پرداخت شکست‌خورده backoff نمایی دارد (`RETRY_BASE_SECONDS × ۲^(failures-1)` با سقف `RETRY_MAX_SECONDS`) و تا رسیدن `nextAttemptAt` دوباره انتخاب نمی‌شود. این state با restart پاک می‌شود؛ یعنی بعد از deploy هر پرداخت گیرکرده یک تلاش تازه می‌گیرد که بی‌خطر است چون فعال‌سازی idempotent است. سناریوی اصلی (پلن غیرفعال) خودبه‌خود حل می‌شود: بعد از فعال‌کردن دوباره‌ی پلن، اولین تلاش due شده موفق می‌شود و **هیچ callback جدیدی لازم نیست**.

### لاگ و alerting

- تلاش ناموفق: `payment reconcile failed paymentId=<uuid> attempts=<n> nextAttemptAt=<iso> errorName=<name>` با سطح `warn`.
- از `PAYMENTS_RECONCILE_ALERT_AFTER_ATTEMPTS` به بعد همان پیام با پیشوند `stuck_` و سطح `error` لاگ می‌شود (برای alert روی errorها).
- خلاصه‌ی هر اجرای غیرخالی: `payments_reconcile_sweep attempted=... activated=... failed=... skipped=... backoff=... batches=... durationMs=...`.
- خطای دیتابیس در کل اجرا: فقط `payments_reconcile_sweep_failed errorName=<name> durationMs=...`. هیچ payload، authority، email یا secret لاگ نمی‌شود؛ فقط id پرداخت (UUID)، تعداد تلاش و نام کلاس خطا.

### admin overview

فیلد `payments.stuckCount` در `GET /api/admin/overview` تعداد پرداخت‌های `PAID` بدون `subscription_id` را نشان می‌دهد. این قرارداد در `contracts/v1` نسخه‌بندی نشده (فقط قراردادهای wire مربوط به forecast آنجا هستند)، پس افزودن فیلد additive است؛ تایپ دستی وب (`apps/web/src/lib/admin-contracts.ts`) هم در همان تغییر همگام شده است.

### بررسی وضعیت

```bash
docker compose --env-file infra/.env -f infra/compose.yml exec -T postgres sh -c '
  PGPASSWORD="$POSTGRES_PASSWORD" psql -U "$POSTGRES_USER" -d signalo -c "
    SELECT id, plan_id, amount_toman, paid_at, updated_at
    FROM payments WHERE status = ''PAID'' AND subscription_id IS NULL
    ORDER BY updated_at;
  "
'
```

اگر بعد از فعال‌شدن پلن هم پرداخت گیرکرده ماند، backoff (حداکثر `RETRY_MAX_SECONDS`) را در نظر بگیرید و لاگ `stuck_payment reconcile failed` را با `paymentId` جست‌وجو کنید. اگر پلن عمداً غیرفعال است، این حالت تا فعال‌شدن آن طبیعی و مورد انتظار است.

- در تست‌های e2e مقدار `PAYMENTS_RECONCILE_ENABLED=false` در `setup-env.ts` و `setup-auth-env.ts` تنظیم شده تا interval هنگام تست مزاحم نشود؛ sweeper در تست مستقیم با `sweepOnce()` صدا زده می‌شود. تست‌های واحد: `payments-reconciliation.sweeper.spec.ts`.

## ۲۴. Retention streamهای Redis: trim امن و سقف DLQ (issue #32)

`forecast:jobs` و `forecast:dlq` بدون سقف رشد می‌کردند: entryها ACK می‌شدند ولی حذف/trim نمی‌شدند و DLQ فقط اضافه می‌شد. حالا هر سه stream سیاست مشخص دارند:

| stream | نویسنده | مصرف‌کننده (owner گروه) | سیاست |
|---|---|---|---|
| `forecast:jobs` | API (`JobPublisherService`) | worker (گروه `forecast-workers`) | trim امن بعد از ACK، سمت worker |
| `forecast:results` | worker | API (`forecast-api`) | trim امن بعد از ACK، سمت API (T62، بدون تغییر) |
| `forecast:dlq` | API consumer + worker | فقط ابزار replay/ops | سقف `MAXLEN ~` روی هر XADD + alert طول |

### چرا trim کارها سمت worker است؟

هر stream را همان سرویسی trim می‌کند که گروه مصرف‌کننده و ACKهایش را دارد. worker گروه `forecast:jobs` را می‌سازد، claim می‌کند و ACK می‌دهد؛ API فقط publish می‌کند و حتی نام گروه worker را در env ندارد. trim سمت API برای jobs نیازمند دانستن گروه سرویس دیگر و یک حلقه‌ی دوره‌ای جدا بود، در حالی که trim بعد از ACK در worker دقیقاً همان الگوی `ResultsStreamTrimmer` است.

### اثبات ایمنی trim

قبل از هر `XTRIM MINID` این سه شرط بررسی می‌شود (در `StreamTrimmer` پایتون و `ResultsStreamTrimmer` Nest):

1. `XPENDING <stream> <group>` صفر باشد. اگر pending> 0 یا وضعیت ناشناخته باشد، هیچ trimی انجام نمی‌شود؛ یعنی هیچ entry تحویل‌شده‌ی ACK‌نشده هرگز حذف نمی‌شود.
2. ID پیام ACK‌شده از `last-delivered-id` گروه کوچک‌تر نباشد. مقایسه عددی است (milliseconds و sequence جدا)، چون مقایسه متنی `10-0` را قبل از `9-0` می‌گذارد. ACK قدیمی‌تر می‌تواند entry جدیدتری را که consumer دیگری هنوز ACK نکرده پنهان کند، پس trim نمی‌شود.
3. `MINID` برابر «یک ID بزرگ‌تر از ACK‌شده» است (`nextStreamId`/`_next_stream_id`)، پس خود entryی که همین حالا ACK شد هم حذف می‌شود و entryهای جدیدتر دست‌نخورده می‌مانند.

خطای `XPENDING`/`XINFO`/`XTRIM` هرگز ACK را fail نمی‌کند؛ فقط event امن `stream_trim_failed` لاگ می‌شود (بدون ID، payload یا credential). با چند worker هم‌زمان، pending سایر workerها trim را عقب می‌اندازد؛ این عقب‌افتادن عمدی و امن است و بعد از خالی‌شدن pending دوباره trim انجام می‌شود.

### سقف و alerting برای DLQ

- هر XADD به `forecast:dlq` (هم در API و هم در worker) با `MAXLEN ~ FORECAST_DLQ_MAXLEN` انجام می‌شود. trim تقریبی O(1) است و ممکن است چند entry بیش از سقف نگه دارد (یک macro node)، ولی رشد بی‌نهایت ممکن نیست.
- در سقف، قدیمی‌ترین entryها حذف می‌شوند. این یعنی DLQ یک buffer تشخیصی محدود است، نه آرشیو دائمی: اگر entryی ارزش بررسی دارد، قبل از رسیدن به سقف replay یا archive کنید.
- بعد از هر نوشتن DLQ، طول با `XLEN` خوانده می‌شود: از `FORECAST_DLQ_ALERT_AT` به بعد `warn` (`dlq_near_capacity`) و در `FORECAST_DLQ_MAXLEN` به بعد `error` (`dlq_capacity_reached`). شکست خود `XLEN` فقط `dlq_length_check_failed` را لاگ می‌کند و نه XADD را fail می‌کند نه ACK را.
- `GET /api/admin/overview` همان `queue.dlqLength` را نشان می‌دهد و هنگام خواندن، همین سطح هشدار را لاگ می‌کند؛ قرارداد API تغییر نکرده (فیلد جدیدی اضافه نشده).

### envها

| کلید | سرویس | پیش‌فرض | بازه | توضیح |
|---|---|---|---|---|
| `FORECAST_JOBS_TRIM_ENABLED` | worker | `true` | `true`/`false` | trim امن `forecast:jobs` بعد از ACK |
| `FORECAST_JOBS_TRIM_EVERY` | worker | `100` | ۱ تا ۱۰۰۰۰ | هر چند ACK یک بار بررسی شود |
| `FORECAST_RESULTS_TRIM_ENABLED` | API | `true` | `true`/`false` | trim امن `forecast:results` |
| `FORECAST_RESULTS_TRIM_EVERY` | API | `100` | ۱ تا ۱۰۰۰۰ | هر چند ACK یک بار بررسی شود |
| `FORECAST_DLQ_MAXLEN` | API + worker | `10000` | ۱ تا ۱۰۰۰۰۰۰۰ | سقف تقریبی `forecast:dlq` |
| `FORECAST_DLQ_ALERT_AT` | API + worker | ۸۰٪ `MAXLEN` (`8000`) | ۱ تا `MAXLEN` | آستانه‌ی warn؛ خالی یعنی مشتق از سقف |

`infra/.env` قدیمی که این کلیدها را ندارد با همین پیش‌فرض‌ها boot می‌شود؛ compose.yml هم همان پیش‌فرض‌ها را تکرار می‌کند. اگر فقط `FORECAST_DLQ_MAXLEN` را تغییر دهید، `FORECAST_DLQ_ALERT_AT` خالی خودش ۸۰٪ سقف جدید می‌شود. `FORECAST_JOBS_TRIM_*` فقط در allowlist سرویس worker و `FORECAST_DLQ_*` در هر دو سرویس API و worker قرار دارند (#13).

### بررسی وضعیت

```bash
docker compose --env-file infra/.env -f infra/compose.yml exec -T redis sh -c 'REDISCLI_AUTH="$REDIS_PASSWORD" redis-cli XLEN forecast:jobs'
docker compose --env-file infra/.env -f infra/compose.yml exec -T redis sh -c 'REDISCLI_AUTH="$REDIS_PASSWORD" redis-cli XPENDING forecast:jobs forecast-workers'
docker compose --env-file infra/.env -f infra/compose.yml exec -T redis sh -c 'REDISCLI_AUTH="$REDIS_PASSWORD" redis-cli XLEN forecast:dlq'
```

- `XLEN forecast:jobs` باید حدود تعداد entryهای پردازش‌نشده/pending بماند، نه تعداد کل jobهای تاریخی.
- اگر `XPENDING` صفر نیست و `XLEN` مدام رشد می‌کند، consumer مرده یا گیرکرده دارید؛ trim عمداً متوقف می‌ماند تا پیام گم نشود (بخش ۷ و ۸).
- اگر لاگ `dlq_capacity_reached` دیدید، DLQ در سقف است: با `XRANGE`/ابزار replay بررسی کنید، entryهای مهم را replay یا archive کنید و در صورت نیاز `FORECAST_DLQ_MAXLEN` را (همراه با alert) بالا ببرید.
