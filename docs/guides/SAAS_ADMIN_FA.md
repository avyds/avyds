# پنل مدیریت سیگنالو

این سند رفتار پنل ادمین و APIهای `/api/admin` را توضیح می‌دهد. دامنه‌ی کاربری در
[`SAAS_PROFILE_FA.md`](SAAS_PROFILE_FA.md) آمده است.

## ۱. نقش‌ها و دسترسی

- `UserRole` دو مقدار دارد: `USER` و `ADMIN`.
- هر درخواست ادمین با `@JwtOnly()` فقط Bearer JWT را می‌پذیرد؛ `X-API-Key` با
  `403 FORBIDDEN` رد می‌شود.
- `RolesGuard` نقش و `disabledAt` را در هر درخواست از Postgres می‌خواند. بنابراین
  demote یا disable فوراً اثر می‌کند و لازم نیست access token منقضی شود.
- کاربر غیرادمین `403 FORBIDDEN` با پیام `admin access required` می‌گیرد.
- کاربر disabled روی مسیرهای ادمین `403` می‌گیرد.

## ۲. ساخت اولین ادمین

هیچ endpoint عمومی برای bootstrap وجود ندارد. ابتدا کاربر را از `/register` بسازید،
سپس یکی از این روش‌ها را اجرا کنید:

```bash
# داخل کانتینر API (پیشنهادی)
make admin-grant EMAIL=admin@example.com
make admin-list

# یا مستقیم
npm --prefix apps/api run admin:grant -- admin@example.com
npm --prefix apps/api run admin:list
npm --prefix apps/api run admin:revoke -- admin@example.com
```

- کاربر باید از قبل ثبت‌نام کرده باشد؛ در غیر این صورت `USER_NOT_FOUND` برمی‌گردد.
- revoke اگر تعداد ادمین‌های فعال را صفر کند با `LAST_ADMIN` رد می‌شود.
- CLI هیچ hash/token/secret چاپ نمی‌کند.
- برای دیدن نقش جدید در UI، صفحه را reload کنید تا `/me` دوباره خوانده شود.

## ۳. مسیرهای UI

| مسیر | کار |
|---|---|
| `/admin` | نمای کلی: کاربران، اشتراک فعال، درآمد ۳۰ روز، jobها، صف/DLQ |
| `/admin/users` | جستجو و فیلتر کاربران، صفحه‌بندی cursor |
| `/admin/users/[userId]` | مشخصات، اشتراک، پرداخت‌ها، مصرف، jobها، امنیت، audit |
| `/admin/subscriptions` | اشتراک‌های همه کاربران |
| `/admin/payments` | پرداخت‌ها، فیلتر و ثبت بازپرداخت دستی |
| `/admin/plans` | ساخت/ویرایش پلن، فعال/غیرفعال کردن |
| `/admin/jobs` | jobها، جزئیات خطا و retry |
| `/admin/audit` | تاریخچه تغییرات ادمین |
| `/admin/operations` | طول صف و وضعیت Redis |

لینک «پنل مدیریت» فقط برای کاربر `ADMIN` در منوی حساب نمایش داده می‌شود؛ امنیت
واقعی در API است.

## ۴. APIها

همه پاسخ‌های لیست به شکل `{ items, nextCursor }` هستند. `limit` بین ۱ تا ۱۰۰
(پیش‌فرض ۲۵) است و cursor مبهم و base64 است. ترتیب `createdAt desc, id desc` است.

### کاربران

```text
GET    /api/admin/users?query=&role=&status=&verified=&planId=&cursor=&limit=
GET    /api/admin/users/:userId
PATCH  /api/admin/users/:userId/profile       { displayName }
PATCH  /api/admin/users/:userId/role          { role: USER|ADMIN }
POST   /api/admin/users/:userId/disable       { reason }
POST   /api/admin/users/:userId/enable
GET    /api/admin/users/:userId/sessions
POST   /api/admin/users/:userId/sessions/revoke
GET    /api/admin/users/:userId/api-keys
POST   /api/admin/users/:userId/api-keys/revoke   { apiKeyId? }  # خالی = همه
POST   /api/admin/users/:userId/verification/resend
POST   /api/admin/users/:userId/password-reset
POST   /api/admin/users/:userId/deletion/cancel
GET    /api/admin/users/:userId/usage
```

`GET /api/admin/users/:id` شامل `user`، `subscription`، `counts` و
`recentPayments`/`recentJobs` است. `passwordHash` هرگز انتخاب نمی‌شود.

`GET /api/admin/users/:userId/api-keys` برخلاف لیست‌های بالا پاسخ
`{ apiKeys, nextCursor }` دارد (کلیدهای فعال و revoked، مرتب `createdAt desc, id desc`)
و همان `limit=1..100` (پیش‌فرض ۲۵) و cursor مبهم را می‌پذیرد.

قواعد:

- ادمین نمی‌تواند نقش یا وضعیت خودش را تغییر دهد (`CANNOT_MODIFY_SELF`).
- demote/disable فقط وقتی `LAST_ADMIN` می‌دهد که هدف یک ادمین **فعال** باشد و
  تعداد ادمین‌های فعال با حذف او صفر شود.
- disable، `disabledAt` را ست و همه refresh tokenها را باطل می‌کند. API keyهای
  باطل‌نشده تا زمان disable رد می‌شوند و بعد از enable دوباره کار می‌کنند.
- enable، `disabledAt` و `deletionRequestedAt` را پاک می‌کند؛ refresh tokenهای
  قبلی باطل می‌مانند و کاربر باید دوباره login کند.
- ارسال دوباره verification یا trigger reset رمز، هیچ رمزی را برای ادمین نمایش
  نمی‌دهد.
- در این دو اقدام ابتدا ردیف audit با metadata ‏`{ mail: 'requested' }` ثبت می‌شود
  و بعد ایمیل ارسال می‌شود. اگر ثبت audit شکست بخورد هیچ ایمیلی ارسال نمی‌شود و
  retry فقط یک ایمیل می‌فرستد. اگر ارسال ایمیل بعد از ثبت audit شکست بخورد، ردیف
  requested عمداً باقی می‌ماند تا اپراتور تلاش را ببیند؛ تحویل at-least-once است و
  در حالت SMTP اگر سرور پیام را پذیرفته باشد ولی پاسخ خطا بدهد، retry می‌تواند
  دوباره ارسال کند. `requestPasswordReset` خطای تحویل را عمداً می‌بلعد (ضد
  enumeration)، پس برای reset رمز نتیجه‌ی واقعی ارسال از پاسخ API قابل تشخیص
  نیست و ردیف requested تنها سند موجود است.

### اشتراک‌ها

```text
GET  /api/admin/subscriptions
GET  /api/admin/users/:userId/subscriptions
POST /api/admin/users/:userId/subscription/grant   { planId, currentPeriodEnd, reason }
POST /api/admin/users/:userId/subscription/extend  { currentPeriodEnd, reason }
POST /api/admin/users/:userId/subscription/cancel  { reason }
```

- `currentPeriodEnd` باید در آینده و حداکثر ۳۶۵ روز باشد؛ در غیر این صورت `400`.
- در هر لحظه حداکثر یک اشتراک `ACTIVE` وجود دارد (partial unique index).
- grant برای همان پلن، دوره را تمدید می‌کند؛ برای پلن متفاوت، رکورد قبلی را
  `CANCELED` و رکورد جدید را `ACTIVE` می‌کند.
- `extend` (و grant همان پلن) مثل تمدید پرداخت‌شده دوره را زنجیره می‌کند:
  `currentPeriodStart` برابر پایان دوره قبلی می‌شود و سهمیه ماهانه دوره قبل
  دیگر شمرده نمی‌شود؛ رزروهای بعدی با شروع دوره جدید مهر می‌شوند.
- cancel، اشتراک فعال را `CANCELED` و یک دوره free جدید ایجاد می‌کند.
- هر سه عمل audit دارند و دوره/دلیل در metadata ثبت می‌شود.

### پرداخت‌ها

```text
GET  /api/admin/payments?status=&provider=&planId=&userId=&query=&from=&to=&cursor=&limit=
GET  /api/admin/payments/:paymentId
GET  /api/admin/users/:userId/payments
POST /api/admin/payments/:paymentId/refund       { reason }
```

- refund فقط برای `PAID` مجاز است و وضعیت را به `REFUNDED` می‌برد؛ برای بقیه
  `409 PAYMENT_NOT_REFUNDABLE`.
- این action **پول واقعی جابه‌جا نمی‌کند**، به زرین‌پال درخواست نمی‌فرستد و
  اشتراک را به‌طور خودکار لغو نمی‌کند. برای قطع دسترسی از تب اشتراک استفاده کنید.
- دلیل refund فقط در پاسخ ادمین دیده می‌شود، نه در رسید کاربر.

### پلن‌ها

```text
GET   /api/admin/plans
POST  /api/admin/plans
PATCH /api/admin/plans/:planId
```

- `id` بعد از ساخت قابل تغییر نیست و باید `^[a-z0-9][a-z0-9_-]{1,31}$` باشد.
- پلن `free` باید همیشه فعال و قیمتش صفر باشد.
- پلنی که اشتراک `ACTIVE` دارد غیرفعال نمی‌شود
  (`409 PLAN_HAS_ACTIVE_SUBSCRIPTIONS`).
- حذف پلن وجود ندارد؛ فقط `isActive=false`.
- ویرایش سهمیه/price فوراً روی درخواست‌های بعدی اثر می‌گذارد.
- `apps/api/prisma/seed.sql` از `ON CONFLICT DO NOTHING` استفاده می‌کند؛ از این
  نسخه به بعد DB منبع حقیقت است و seed فقط پلن‌های اولیه را روی DB خالی می‌سازد.

### Jobها

```text
GET  /api/admin/jobs?status=&userId=&from=&to=&cursor=&limit=
GET  /api/admin/jobs/:jobId
GET  /api/admin/users/:userId/jobs
POST /api/admin/jobs/:jobId/retry   { reason }
```

- retry فقط برای `FAILED` و `EXPIRED` و فقط داخل پنجره‌ی
  `FORECAST_RETENTION_DAYS` مجاز است؛ در غیر این صورت `409 JOB_NOT_RETRYABLE`.
- retry برای کاربر `disabled` یا دارای درخواست حذف، زیر قفل ردیف کاربر، با
  `409 USER_DISABLED` / `409 USER_DELETION_REQUESTED` رد می‌شود.
- retry ادمین عمداً از `assertQuota` عبور نمی‌کند: اجرای quota دقیقاً وقتی
  سهمیه تمام است retry را بی‌فایده می‌کند و jobی که رزرو ledger خود را هنوز
  نگه داشته، برای مصرفی که قبلاً پرداخت شده رد می‌شد. به‌جای آن هر retry در
  audit با `quotaOverride: true`، `planSnapshot` (پلن، سهمیه‌های روزانه/ماهانه،
  `maxCandles`، `maxConcurrentJobs`، تحلیل‌ها و متدهای مجاز)، `request`،
  `subscriptionPeriodStart`، `planExceeded` و `usageLedger`
  (`minted`/`retained`) ثبت می‌شود.
- `attempt` صفر، error/timestamps پاک و وضعیت `QUEUED` می‌شود.
- اگر usage ledger قبلاً release شده باشد، دوباره ثبت می‌شود؛ اگر موجود باشد
  دست نمی‌خورد (double-charge نمی‌شود). ثبت دوباره با `candles`/`costUnits`/
  `periodStart` واقعی انجام می‌شود و اشتراک فعال (منبع `planSnapshot`) هم زیر
  همان قفل ردیف کاربر resolve می‌شود.
- انتشار بعد از commit انجام می‌شود؛ اگر Redis خطا داد، publisher sweeper
  jobهایی با `publishedAt=null` را دوباره می‌فرستد.

### نمای کلی و audit

```text
GET /api/admin/overview
GET /api/admin/operations/queue
GET /api/admin/audit?action=&actorUserId=&targetType=&targetId=&from=&to=&cursor=&limit=
GET /api/admin/users/:userId/audit
```

- overview شامل `users`، `subscriptions.byPlan[].name`، پرداخت‌های flat
  (`paidLast30DaysToman`, `pendingCount`, `stuckCount`, ...)، `jobs.byStatus/last24h` و
  `queue` است. اگر Redis در دسترس نباشد `queue` می‌تواند `null` باشد.
  `stuckCount` تعداد پرداخت‌های `PAID` بدون `subscription_id` است (بک‌لاگ
  `PaymentsReconciliationSweeper`، issue #31).
- audit فقط خواندنی است؛ endpoint حذف وجود ندارد. actor email snapshot می‌شود و
  metadata حداکثر ۸ KiB است (بیشتر از آن با `truncated` جایگزین می‌شود).
- عملیات بلاگ (ساخت/ویرایش/حذف پست و تگ) و ردیف audit آن‌ها در یک
  `$transaction` واحد commit می‌شوند؛ اگر ثبت audit شکست بخورد تغییر بلاگ
  rollback می‌شود و پاسخ 500 است بدون هیچ نوشتن جزئی.
- هیچ token، رمز یا payload کامل job در audit ذخیره نمی‌شود.

## ۵. Audit actions

```text
USER_ROLE_CHANGED  USER_DISABLED  USER_ENABLED  USER_PROFILE_UPDATED
USER_VERIFICATION_RESENT  USER_PASSWORD_RESET_SENT  USER_SESSIONS_REVOKED
USER_API_KEYS_REVOKED  USER_DELETION_CANCELED
SUBSCRIPTION_GRANTED  SUBSCRIPTION_EXTENDED  SUBSCRIPTION_CANCELED
PAYMENT_REFUNDED  PLAN_CREATED  PLAN_UPDATED  JOB_RETRIED  DLQ_REPLAYED
```

## ۶. عملیات و محدودیت‌ها

- قبل از migration جدید backup بگیرید (`make backup`).
- `make migrate` هم migration و هم seed ایدمپوتنت را اجرا می‌کند.
- JwtAuthGuard برای هر درخواست JWT وضعیت `disabledAt`/`deletionRequestedAt` را از
  DB می‌خواند؛ disable فوراً روی همه‌ی endpointهای JWT اثر می‌کند. API keyها هم
  فوراً رد می‌شوند. هزینه‌ی آن یک کوئری ایندکس‌شده روی `users` در هر درخواست است.
- 2FA ادمین، impersonation، RBAC چندنقشی، refund واقعی و حذف خودکار حساب در این
  فاز پیاده‌سازی نشده‌اند.
