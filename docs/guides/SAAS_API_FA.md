# راهنمای API و OpenAPI سیگنالو (T67)

این راهنما برای مصرف‌کننده‌ی API و اپراتور است: فعال‌سازی Swagger، مسیرها، روش‌های احراز هویت، مثال درخواست/پاسخ و محدودیت‌های امنیتی. قرارداد wire در [`contracts/v1`](../../contracts/README.md) منبع حقیقت است و این سند فقط نحوه‌ی استفاده از API را توضیح می‌دهد.

## ۱. فعال‌سازی

OpenAPI به‌صورت پیش‌فرض **خاموش** است. فقط با مقدار دقیق `true` فعال می‌شود:

```text
ENABLE_SWAGGER=true
```

سپس API را restart/recreate کنید:

```bash
docker compose --env-file infra/.env -f infra/compose.yml up -d --force-recreate api
```

- فقط رشته‌ی `true` (یا boolean واقعی `true`) فعال‌کننده است؛ `1`، `yes`، `TRUE` و `on` در startup با خطای env رد می‌شوند.
- پیش‌فرض و مقدار امن در production همان `ENABLE_SWAGGER=false` است؛ در [`infra/.env.example`](../../infra/.env.example) هم صریحاً false گذاشته شده است.
- برای خاموش کردن، مقدار را false کنید و دوباره API را recreate کنید. هیچ route جدیدی در حالت false ثبت نمی‌شود و `/api/docs` و `/api/docs-json` هر دو `404` می‌دهند.

## ۲. مسیرها

پشت nginx و TLS محلی:

```text
https://localhost/api/docs       # Swagger UI
https://localhost/api/docs-json  # OpenAPI 3.x document (JSON)
```

اگر API را مستقیم برای توسعه روی میزبان اجرا می‌کنید (`npm --prefix apps/api run start:dev`):

```text
http://127.0.0.1:3001/api/docs
http://127.0.0.1:3001/api/docs-json
```

Swagger UI فایل‌های خود را از dependency نصب‌شده‌ی `@nestjs/swagger`/`swagger-ui-dist` سرو می‌کند و به CDN نیاز ندارد. `persistAuthorization` روشن است تا توکن واردشده در UI بین reloadها حفظ شود؛ این مقدار فقط در حافظه‌ی مرورگر همان اپراتور است.

> **هشدار امنیتی:** routeهای docs با `SwaggerModule` خارج از guardهای Nest ثبت می‌شوند. وقتی `ENABLE_SWAGGER=true` است، UI و JSON **عمومی** هستند و هیچ JWT یا API Keyی برای دیدن آن‌ها لازم نیست. محیط production پیش‌فرض خاموش است؛ فعال‌سازی فقط با تصمیم صریح و در محیط قابل‌اعتماد انجام شود. هیچ secret یا endpoint داخلی در spec قرار نمی‌گیرد.

## ۳. احراز هویت

API سه scheme دارد:

| scheme | کاربرد | نحوه‌ی ارسال |
|---|---|---|
| `bearer` | کاربران انسانی/وب | `Authorization: Bearer <access-token>` |
| `api-key` | مصرف‌کننده‌ی ماشینی خارجی | `X-API-Key: <api-key>` |
| `refresh-cookie` | فقط refresh/logout | cookie با نام `signalo_refresh` و مسیر `/api/auth` |

قواعد:

- routeهای خواندنی `/api/me` (GET)، `/api/me/usage`، `GET /api/subscriptions`، `GET /api/payments`، `GET /api/payments/{paymentId}` و `/api/forecast` هر دو روش `bearer` یا `api-key` را می‌پذیرند.
- `/api/api-keys` و `/api/api-keys/{id}` **فقط** `bearer` را می‌پذیرند. ارسال `X-API-Key` به این routeها `403` با کد `FORBIDDEN` برمی‌گرداند تا یک key لو رفته نتواند key جدید بسازد.
- `POST /api/subscriptions` و `POST /api/payments/checkout` هم **فقط** `bearer` را می‌پذیرند؛ ارسال `X-API-Key` به این دو `403` با کد `FORBIDDEN` برمی‌گرداند تا یک key لو رفته نتواند با فعال‌کردن پلن رایگان اشتراک پرداختی را لغو کند یا checkout شروع کند. خواندن تاریخچه‌ی اشتراک/پرداخت با API key همچنان مجاز است.
- ارسال هم‌زمان `Authorization` و `X-API-Key` در یک درخواست `401` می‌دهد.
- `refresh` و `logout` فقط cookie را می‌خوانند؛ access token در body پاسخ refresh برمی‌گردد و refresh token خام هرگز در body/URL قرار نمی‌گیرد. این دو route با `bearer` کار نمی‌کنند.
- routeهای `auth/register`، `auth/login`، `plans` و `health` عمومی‌اند و در spec هیچ security requirement ندارند.

ساخت API key فقط با JWT:

```bash
curl -k -X POST https://localhost/api/api-keys \
  -H "Authorization: Bearer $ACCESS_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"name":"cli"}'
```

پاسخ `key` را فقط یک بار برمی‌گرداند. بعد از آن فقط `prefix`، `lastUsedAt`، `revokedAt` و `createdAt` در list دیده می‌شود؛ secret و hash هرگز برنمی‌گردند. کلید را در محیط امن نگه دارید و در docs/issue/log قرار ندهید.

- سقف هر کاربر **۱۰۰ کلید API** است و کلیدهای revoked هم شمرده می‌شوند؛ سقف روی تاریخچه و ساخت اعتبارنامه است، نه فقط کلیدهای فعال. درخواست بعد از سقف با `409` و کد `API_KEY_LIMIT_REACHED` (همراه `details.limit`) رد می‌شود. شمارش و درج در یک تراکنش و پشت قفل ردیف کاربر انجام می‌شود تا دو درخواست هم‌زمان از سقف عبور نکنند.
- `GET /api/api-keys?limit=&cursor=`: ‏`limit` پیش‌فرض ۵۰ و حداکثر ۲۰۰ است؛ پاسخ `{apiKeys,nextCursor}` است و برای صفحه‌ی بعد همان `nextCursor` را در `cursor` بفرستید. فهرست هم کلیدهای فعال و هم revoked را برمی‌گرداند.
- `POST /api/api-keys` یک throttle سخت‌گیرانه‌تر از پیش‌فرض global دارد: ۱۰ درخواست در دقیقه به ازای هر کاربر (pre-auth/global پیش‌فرض ۱۲۰ در دقیقه است).

- `POST /api/auth/password/reset` همه‌ی refresh sessionها و همه‌ی API keyهای فعال را در همان تراکنش باطل می‌کند؛ `POST /api/auth/password/change`، `POST /api/auth/email/change/confirm` و `POST /api/auth/logout-all` نشست‌ها و لینک‌های اعتبارنامه‌ی در انتظار را باطل می‌کنند اما کلیدهای API را نه. جزئیات و دلیل هر ردیف در [`SAAS_PROFILE_FA.md`](SAAS_PROFILE_FA.md).

## ۴. ثبت‌نام، ورود و refresh

ثبت‌نام:

```bash
curl -k -X POST https://localhost/api/auth/register \
  -H "Content-Type: application/json" \
  -d '{
    "email": "user@example.com",
    "password": "<strong-password>"
  }'
```

پاسخ `201`:

```json
{
  "user": {
    "id": "3f1c2a9e-8b7d-4c1e-9a2f-0d5e6b7c8a91",
    "email": "user@example.com",
    "createdAt": "2026-11-17T10:00:00.000Z"
  },
  "accessToken": "<access-token>"
}
```

اگر `REQUIRE_VERIFIED_EMAIL=true` باشد (پیش‌فرض `false`)، ثبت‌نام هیچ نشستی صادر نمی‌کند: پاسخ فقط `user` و `requiresEmailVerification: true` است، هیچ `accessToken`ی برنمی‌گردد و cookie `signalo_refresh` هم ست نمی‌شود. حساب و subscription رایگان همچنان ساخته می‌شوند و لینک تأیید (در صورت تنظیم ایمیل) ارسال می‌شود. در این حالت `login` و `refresh` تا تأیید ایمیل با `403 EMAIL_NOT_VERIFIED` رد می‌شوند و کاربر بعد از تأیید با `login` نشست می‌گیرد. وب هم در این حالت به صفحه پیام تأیید ایمیل (`/verify-email?sent=1`) می‌رود، نه داشبورد.

ورود:

```bash
curl -k -X POST https://localhost/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"user@example.com","password":"<strong-password>"}'
```

`login` همیشه و `register` فقط وقتی `REQUIRE_VERIFIED_EMAIL=false` باشد، علاوه بر body، cookie `signalo_refresh` را با `HttpOnly`، `SameSite=Strict` و در production `Secure` ست می‌کنند. برای refresh از همان cookie jar استفاده کنید:

```bash
curl -k -X POST https://localhost/api/auth/refresh -b cookies.txt -c cookies.txt
```

پاسخ `200` فقط `{"accessToken":"<access-token>"}` است. `logout` همیشه `204` می‌دهد، حتی وقتی cookie وجود ندارد.

### تشخیص استفاده‌ی مجدد از refresh token (issue #34)

هر refresh موفق، توکن قبلی را revoke و توکن جدیدی در همان session (خانواده) صادر می‌کند. اگر توکنی که قبلاً چرخیده (revoked شده) دوباره ارائه شود:

- **بیرون از پنجره‌ی grace:** اگر از زمان revoke بیشتر از `REFRESH_TOKEN_REUSE_GRACE_SECONDS` (پیش‌فرض ۱۰ ثانیه) گذشته باشد، درخواست مانند سرقت توکن رفتار می‌شود: همه‌ی توکن‌های هنوز فعال همان `sessionId` در یک تراکنش revoke می‌شوند و پاسخ `401` است. بنابراین توکن جدیدی که مهاجم گرفته هم بی‌اعتبار می‌شود و کاربر باید دوباره login کند. یک رویداد امنیتی ساختاریافته با نام `refresh_token_reuse_detected` (فقط شناسه‌ها، بدون مقدار توکن یا hash) در log ثبت می‌شود.
- **داخل پنجره:** اگر revoke تازه‌تر از پنجره باشد (مثلاً دو tab که هم‌زمان refresh می‌کنند)، فقط `401` برمی‌گردد و خانواده دست نمی‌خورد؛ arbitration موجود با `updateMany` تضمین می‌کند دقیقاً یکی از درخواست‌های هم‌زمان برنده شود.
- revoke خانوادگی فقط به همان `sessionId` محدود است؛ sessionهای دیگر همان کاربر سالم می‌مانند.

ردیف‌های revoked تا `REFRESH_TOKEN_RETENTION_DAYS` (پیش‌فرض ۳۰ روز) نگه داشته می‌شوند تا این تشخیص ممکن باشد؛ آن را پایین‌تر از `REFRESH_TOKEN_TTL_DAYS` نگذارید.

## ۵. ساخت forecast

```bash
curl -k -X POST https://localhost/api/forecast \
  -H "Authorization: Bearer $ACCESS_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "market": "crypto",
    "symbol": "BTC/USDT",
    "timeframe": "1h",
    "analysis": ["technical", "indicator"],
    "method": ["ml"],
    "candles": 500,
    "session": "utc"
  }'
```

پاسخ `202`:

```json
{
  "jobId": "3f1c2a9e-8b7d-4c1e-9a2f-0d5e6b7c8a91",
  "status": "QUEUED",
  "pollAfterMs": 1500
}
```

سپس با polling بخوانید:

```bash
curl -k -H "Authorization: Bearer $ACCESS_TOKEN" \
  "https://localhost/api/forecast/$JOB_ID"
```

- `GET /api/forecast?limit=20` لیست jobهای همان کاربر را می‌دهد؛ `limit` بین 1 و 50 و پیش‌فرض 20 است.
- `GET /api/forecast/{jobId}` جزئیات job، `request` و `result` را می‌دهد. تا وقتی job در `QUEUED`/`RUNNING` است `result` برابر `null` است؛ پس از `DONE` نتیجه‌ی v1 از `contracts/v1/forecast-result.schema.json` برگردانده می‌شود.
- job کاربر دیگر `404` با کد `NOT_FOUND` می‌دهد (نه `403`) تا وجود شناسه افشا نشود.
- `status` یکی از `QUEUED`، `RUNNING`، `DONE`، `FAILED`، `EXPIRED` است.

### اجرای استراتژی از همان endpoint

کاتالوگ را بگیرید:

```bash
curl -k -H "Authorization: Bearer $ACCESS_TOKEN" https://localhost/api/strategies
```

سپس همان `POST /api/forecast` را با فیلد اختیاری `strategy` بفرستید:

```bash
curl -k -X POST https://localhost/api/forecast \
  -H "Authorization: Bearer $ACCESS_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "market": "crypto",
    "symbol": "BTCUSDT",
    "timeframe": "4h",
    "analysis": ["technical"],
    "method": ["ml"],
    "candles": 500,
    "session": "utc",
    "strategy": "alirezastrategy"
  }'
```

`analysis` و `method` برای سازگاری v1 اجباری‌اند اما در حالت استراتژی نادیده گرفته می‌شوند.
timeframe باید در `timeframes` استراتژی باشد. نتیجه همچنان `forecast.v1` است و بلوک‌های
اختیاری `strategy` و `chart` را برای UI/چارت دارد. جزئیات overlay در
[`STRATEGY_CHARTS_FA.md`](STRATEGY_CHARTS_FA.md) آمده است.

با API key همین درخواست انجام می‌شود؛ فقط header را عوض کنید:

```bash
curl -k -X POST https://localhost/api/forecast \
  -H "X-API-Key: $API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"market":"crypto","symbol":"BTCUSDT","timeframe":"4h","analysis":["technical"],"method":["ml"],"candles":300}'
```

## ۶. مصرف و پلن‌ها

```bash
curl -k -H "Authorization: Bearer $ACCESS_TOKEN" https://localhost/api/me
curl -k -H "Authorization: Bearer $ACCESS_TOKEN" https://localhost/api/me/usage
curl -k https://localhost/api/plans
```

پاسخ usage شامل `planId`، `periodStart`/`periodEnd`، `daily` (با `resetsAt`)، `monthly`، `concurrent` و `maxCandles` است. مرزها UTC هستند. `monthly.used` بر اساس ستون ذخیره‌شده `periodStart` ردیف‌های `usage_ledger` در بازه دوره جاری شمرده می‌شود (نه `createdAt`)؛ در تمدید زودهنگام همان پلن، دوره زنجیره می‌شود (`currentPeriodStart` قبلیِ پایان دوره) و مصرف دوره قبل ریست می‌شود. سقف `daily` همچنان با `createdAt` روز UTC است. در پاسخ `GET /api/plans` قیمت پلن‌ها با فیلد `priceToman` و `currency: "IRT"` (تومان) برمی‌گردد.

`POST /api/subscriptions` با body `{"planId":"free"}` پلن رایگان را فعال/تأیید می‌کند و `POST /payments/checkout` خرید پلن پرداختی را شروع می‌کند؛ هر دو فقط با Bearer JWT کار می‌کنند و `X-API-Key` برای آن‌ها `403 FORBIDDEN` می‌گیرد (فعال‌سازی اشتباه می‌تواند اشتراک پرداختی فعال را لغو کند). پلن پرداختی وقتی `BILLING_MODE=disabled` است با `501` و کد `PAYMENT_PROVIDER_NOT_CONFIGURED` رد می‌شود. برای خرید پلن پرداختی در حالت `BILLING_MODE=zarinpal`:

```bash
curl -k -X POST https://localhost/api/payments/checkout \
  -H "Authorization: Bearer $ACCESS_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"planId":"pro"}'
```

پاسخ `201`:

```json
{
  "payment": {
    "id": "3f1c2a9e-8b7d-4c1e-9a2f-0d5e6b7c8a91",
    "status": "PENDING",
    "amountToman": 190000,
    "currency": "IRT",
    "redirectUrl": "https://sandbox.zarinpal.com/pg/StartPay/S0000000000000000000000000000001nx7e"
  }
}
```

مرورگر را به `redirectUrl` بفرستید. زرین‌پال بعد از پرداخت با `Authority` و `Status` به `ZARINPAL_CALLBACK_URL` برمی‌گردد؛ API خودش verify و فعال‌سازی idempotent را انجام می‌دهد و مرورگر را به `/plans?payment=success&ref=<refId>` یا وضعیت لغو/شکست هدایت می‌کند. رسید پرداخت:

```bash
curl -k -H "Authorization: Bearer $ACCESS_TOKEN" \
  https://localhost/api/payments/<paymentId>
```

خطاهای پرداخت: `PLAN_NOT_PAYABLE` (422)، `PLAN_ALREADY_ACTIVE` (409)، `PAYMENT_PROVIDER_NOT_CONFIGURED` (501) و `PAYMENT_PROVIDER_ERROR` (502). جزئیات sandbox و env در [`SAAS_LOCAL_DEV_FA.md`](SAAS_LOCAL_DEV_FA.md) بخش ۳۰ است.

## ۷. خطاها

همه‌ی خطاهای HTTP از یک envelope ثابت استفاده می‌کنند:

```json
{
  "error": {
    "code": "INVALID_REQUEST",
    "message": "validation failed",
    "details": {
      "validation": ["candles must not be greater than 5000"]
    },
    "requestId": "3f1c2a9e-8b7d-4c1e-9a2f-0d5e6b7c8a91"
  }
}
```

- `requestId` با header `X-Request-Id` هم برمی‌گردد و برای همبستگی log استفاده می‌شود.
- `details` اختیاری است و برای خطاهای 4xx می‌تواند شامل `validation` یا جزئیات سهمیه باشد. برای 5xx هرگز stack، query یا جزئیات داخلی برنمی‌گردد.
- کدهای رایج: `INVALID_REQUEST` (400/422)، `UNAUTHORIZED` (401)، `FORBIDDEN` (403)، `NOT_FOUND` (404)، `CONFLICT`/`API_KEY_LIMIT_REACHED` (409)، `PLAN_LIMIT`/`PLAN_NOT_PAYABLE` (422)، `QUOTA_EXCEEDED`/`CONCURRENCY_LIMIT`/`RATE_LIMITED` (429)، `INTERNAL` (500)، `PAYMENT_PROVIDER_ERROR` (502) و `SERVICE_UNAVAILABLE` (503). `PAYMENT_PROVIDER_NOT_CONFIGURED` (501) وقتی `BILLING_MODE` درگاه را فعال نکرده باشد.
- `/api/health/ready` در حالت ناسالم `503` با `{ "status": "not_ready" }` می‌دهد، نه envelope خطا. پاسخ عمداً فقط وضعیت کلی است و جزئیات وابستگی‌ها (DB/Redis) عمومی نمی‌شود؛ نتیجه‌ی کاوش برای `HEALTH_READY_CACHE_TTL_MS` (پیش‌فرض ۵ ثانیه، `0` یعنی بدون cache) نگه داشته می‌شود و درخواست‌های هم‌زمان داخل این پنجره یک کاوش مشترک دارند؛ مسیر سقف اختصاصی ۶۰ درخواست در دقیقه دارد (بخش ۲۵ [`SAAS_LOCAL_DEV_FA.md`](SAAS_LOCAL_DEV_FA.md)).

مثال خطای اعتبارسنجی:

```json
{
  "error": {
    "code": "INVALID_REQUEST",
    "message": "validation failed",
    "details": {
      "validation": ["market must be one of the following values: crypto, forex, stock"]
    },
    "requestId": "3f1c2a9e-8b7d-4c1e-9a2f-0d5e6b7c8a91"
  }
}
```

مثال سهمیه:

```json
{
  "error": {
    "code": "QUOTA_EXCEEDED",
    "message": "job quota exceeded",
    "details": {
      "period": "daily",
      "used": 5,
      "limit": 5
    },
    "requestId": "3f1c2a9e-8b7d-4c1e-9a2f-0d5e6b7c8a91"
  }
}
```

## ۸. قرارداد و drift

- `contracts/v1` تنها منبع حقیقت برای payloadهای wire است: `forecast-request`، `job-message`، `result-envelope`، `forecast-result`، `api-error` و `dlq-entry`.
- OpenAPI از DTOهای NestJS و decoratorهای `@ApiProperty`/`@ApiOperation` تولید می‌شود؛ هیچ schema دست‌نویس جداگانه‌ای در `apps/api` نگه‌داری نمی‌شود.
- تست [`apps/api/test/openapi.e2e-spec.ts`](../../apps/api/test/openapi.e2e-spec.ts) در `npm --prefix apps/api run test:e2e` اجرا می‌شود و این‌ها را با `contracts/v1/forecast-request.schema.json` مقایسه می‌کند: enumهای `market`/`timeframe`/`analysis`/`method`/`session`، `minItems`/`maxItems`/`uniqueItems`، `minLength`/`maxLength`/`pattern` نماد، بازه‌ی `candles` و فیلدهای required. تست به نام ثابت component وابسته نیست.
- تغییر سازگار/ناسازگار contract طبق [`contracts/README.md`](../../contracts/README.md) انجام می‌شود؛ پس از هر تغییر، هم contract و هم DTO باید در یک commit به‌روز شوند تا drift test سبز بماند.

## ۹. بررسی سریع

```bash
# state خاموش: هر دو باید 404 بدهند
curl -k -o /dev/null -s -w '%{http_code}\n' https://localhost/api/docs
curl -k -o /dev/null -s -w '%{http_code}\n' https://localhost/api/docs-json

# state روشن: هر دو باید 200 بدهند
curl -k -fsS https://localhost/api/docs-json | head
curl -k -fsS https://localhost/api/docs | head
```

هیچ token، API key، cookie، password یا مقدار کامل env را در issue، log، مستندات یا snapshot قرار ندهید. مثال‌های OpenAPI فقط placeholder هستند و نمونه‌ی واقعی credential نیستند.

## ۱۰. پروفایل و ادمین

- `GET /api/me` اکنون `displayName`، `role`، `emailVerifiedAt` را هم برمی‌گرداند. `PATCH /api/me` فقط `displayName` را عوض می‌کند و JWT-only است.
- مسیرهای self-service امنیت حساب: `POST /api/auth/password/change|forgot|reset`، `POST /api/auth/email/verify|verify/resend|change|change/confirm`، `GET/DELETE /api/auth/sessions[/:id]` و `POST /api/auth/logout-all`. جزئیات در [`SAAS_PROFILE_FA.md`](SAAS_PROFILE_FA.md).
- تاریخچه کاربر: `GET /api/subscriptions` و `GET /api/payments?limit=&cursor=` (پاسخ `{payments,nextCursor}`). `PaymentSummary` شامل `planName` و `subscriptionId` است.
- همه‌ی مسیرهای `/api/admin/*` فقط Bearer JWT با نقش `ADMIN` را می‌پذیرند؛ `X-API-Key` با `403 FORBIDDEN` رد می‌شود. لیست‌ها `{items,nextCursor}` و `limit=1..100` دارند. `GET /api/admin/users/:userId/api-keys` هم با همان پارامترها `{apiKeys,nextCursor}` برمی‌گرداند (پیش‌فرض ۲۵). فهرست کامل endpointها و invariantها در [`SAAS_ADMIN_FA.md`](SAAS_ADMIN_FA.md).
- خطاها همان envelope v1 هستند. کدهای ادمین شامل `CANNOT_MODIFY_SELF`، `LAST_ADMIN`، `PLAN_HAS_ACTIVE_SUBSCRIPTIONS`، `PAYMENT_NOT_REFUNDABLE` و `JOB_NOT_RETRYABLE` است.

## ۱۱. بلاگ

- مسیرهای عمومی بدون احراز هویت: `GET /api/blog/posts?limit=&offset=&tag=&q=` (limit 1..50، offset 0..10000؛ آیتم‌های فهرست بدون `content`)، `GET /api/blog/posts/:slug` و `GET /api/blog/tags` (فقط پست‌های منتشرشده؛ `count` تگ‌ها هم فقط منتشرشده‌ها را می‌شمارد).
- مسیرهای مدیریت فقط با JWT نقش `ADMIN`: `GET/POST /api/admin/blog/posts`، `GET/PATCH/DELETE /api/admin/blog/posts/:id`، `POST /api/admin/blog/tags` و `DELETE /api/admin/blog/tags/:id`؛ فهرست ادمین هم `limit` 1..50 و `offset` 0..10000 دارد و بدون `content` برمی‌گردد؛ همه در audit با اکشن‌های `BLOG_*` ثبت می‌شوند.
- جزئیات کامل (قواعد slug و تگ، seed، رفتار فرانت و RSS): [`SAAS_BLOG_FA.md`](SAAS_BLOG_FA.md).
