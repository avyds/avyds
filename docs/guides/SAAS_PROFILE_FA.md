# پروفایل و امنیت حساب کاربر

این سند رفتار صفحه‌های `/profile` و endpointهای self-service حساب را توضیح می‌دهد.
پنل ادمین در [`SAAS_ADMIN_FA.md`](SAAS_ADMIN_FA.md) مستند شده است.

## ۱. مدل کاربر

`PublicUser` در `/me` و پاسخ‌های auth این فیلدها را دارد:

```json
{
  "id": "uuid",
  "email": "user@example.com",
  "displayName": null,
  "role": "USER",
  "emailVerifiedAt": "2026-11-19T00:00:00.000Z",
  "createdAt": "2026-11-19T00:00:00.000Z"
}
```

- `displayName` اختیاری و حداکثر ۸۰ کاراکتر است.
- `emailVerifiedAt = null` یعنی ایمیل هنوز تأیید نشده؛ این وضعیت **non-blocking**
  است و فقط یک بنر در داشبورد نشان می‌دهد.
- `role` برای نمایش لینک ادمین استفاده می‌شود؛ امنیت واقعی در `RolesGuard` است.

## ۲. UI

| مسیر | کار |
|---|---|
| `/profile` | نام نمایشی، ایمیل read-only، تاریخ عضویت، وضعیت تأیید، پلن فعلی |
| `/profile/security` | تغییر رمز، تأیید/تغییر ایمیل، نشست‌ها، حذف حساب |
| `/profile/subscription` | پلن فعلی، مصرف، تاریخچه اشتراک، لینک تمدید/تغییر پلن |
| `/profile/payments` | تاریخچه پرداخت‌ها و رسید |
| `/profile/api-keys` | ساخت/نمایش یک‌باره/revoke کلید API |
| `/payments/[paymentId]` | رسید یک پرداخت |

منوی حساب در `AppShell` شامل «مشخصات من»، «پلن‌ها» و برای ادمین «پنل مدیریت» است.
مقادیر تاریخ/عدد با `formatDateTime`/`formatNumber` فارسی نمایش داده می‌شوند.

## ۳. APIهای پروفایل

```text
GET    /api/me
PATCH  /api/me                                  { displayName?: string|null }
POST   /api/me/deletion-request                 { password, confirmation: "DELETE" }

POST   /api/auth/password/change                { currentPassword, newPassword }
POST   /api/auth/password/forgot                { email }
POST   /api/auth/password/reset                 { token, newPassword }

POST   /api/auth/email/verify                   { token }
POST   /api/auth/email/verify/resend
POST   /api/auth/email/change                   { currentPassword, newEmail }
POST   /api/auth/email/change/confirm           { token }

GET    /api/auth/sessions
DELETE /api/auth/sessions/:sessionId
POST   /api/auth/logout-all

GET    /api/subscriptions                       # تاریخچه
GET    /api/payments?limit=&cursor=             # { payments, nextCursor }
GET    /api/payments/:paymentId                 # رسید
```

`PATCH /me`، deletion و همه endpointهای امنیتی auth فقط Bearer JWT را می‌پذیرند
(`@JwtOnly`)؛ API key برای این کارها `403` می‌گیرد. `GET /me` و مسیرهای مالی
self-service هنوز API key را می‌پذیرند.

## ۴. ایمیل و رمز

### تأیید ایمیل

- ثبت‌نام یک توکن `EMAIL_VERIFICATION` می‌سازد و ایمیل best-effort ارسال می‌شود؛
  شکست ارسال، ثبت‌نام را fail نمی‌کند.
- `POST /auth/email/verify` توکن را یک‌بار مصرف می‌کند و `emailVerifiedAt` را ست
  می‌کند. توکن منقضی/استفاده‌شده `400 INVALID_TOKEN` می‌دهد.
- `resend` توکن قبلی را باطل و توکن جدید صادر می‌کند. اگر mail غیرفعال باشد
  `503 EMAIL_NOT_CONFIGURED` برمی‌گردد.

### تغییر ایمیل

1. کاربر رمز فعلی و ایمیل جدید را می‌فرستد.
2. ایمیل جدید normalize و unique بودنش بررسی می‌شود.
3. توکن یک‌بارمصرف **به ایمیل جدید** ارسال می‌شود.
4. تأیید توکن، ایمیل را عوض می‌کند، `emailVerifiedAt` را ست و همه نشست‌ها را
   باطل می‌کند. لینک‌های در انتظار تغییر ایمیل/بازیابی رمز هم باطل می‌شوند؛
   کلیدهای API باقی می‌مانند. به ایمیل قدیمی یک notice بدون توکن ارسال می‌شود.
5. کاربر باید با ایمیل جدید دوباره login کند.

### تغییر و بازیابی رمز

- `password/change` رمز فعلی را می‌خواهد، رمز جدید باید متفاوت باشد، و بقیه
  نشست‌ها باطل می‌شوند؛ کوکی همین مرورگر معتبر می‌ماند. لینک‌های بازیابی رمز و
  تغییر ایمیلِ در انتظار هم باطل می‌شوند، اما کلیدهای API دست‌نخورده می‌مانند
  (کاربر با رمز فعلی احراز هویت شده و کلیدها در بخش جداگانه‌ی API keys مدیریت
  می‌شوند).
- `password/forgot` همیشه `202` برمی‌گرداند تا existence حساب لو نرود.
- `password/reset` توکن یک‌بارمصرف را مصرف می‌کند، رمز را عوض و **همه‌ی**
  refresh tokenها و **همه‌ی** API keyهای غیرلغوشده را در همان تراکنش باطل
  می‌کند؛ لینک‌های در انتظار بازیابی رمز/تغییر ایمیل هم سوخته می‌شوند. بعد از
  آن باید با رمز جدید وارد شد و کلید API جدید ساخت. توکن نامعتبر
  `400 INVALID_TOKEN` است.

### TTL و ذخیره‌سازی

| توکن | TTL پیش‌فرض |
|---|---|
| Email verification | ۱۴۴۰ دقیقه (۲۴ ساعت) |
| Email change | ۶۰ دقیقه |
| Password reset | ۶۰ دقیقه |
| Access token | ۹۰۰ ثانیه |
| Refresh token | ۳۰ روز |

- توکن خام ۳۲ بایت تصادفی base64url است و فقط SHA-256 آن در `auth_tokens`
  ذخیره می‌شود.
- هر توکن single-use است و صدور توکن جدید، توکن قبلی همان purpose را باطل می‌کند.
- توکن‌های کهنه بعد از ۷ روز پاک می‌شوند.

## ۵. نشست‌ها

- هر login یک `sessionId` می‌سازد؛ refresh rotation همان session را نگه می‌دارد.
- `GET /auth/sessions` نشست‌های فعال را با `current: true` برای مرورگر جاری
  برمی‌گرداند.
- `DELETE /auth/sessions/:sessionId` فقط نشست همان کاربر را می‌بندد؛ نشست ناشناس
  `404` می‌دهد.
- `POST /auth/logout-all` همه refresh tokenها را باطل و کوکی را پاک می‌کند؛
  لینک‌های در انتظار بازیابی رمز/تغییر ایمیل هم باطل می‌شوند. کلیدهای API بسته
  نمی‌شوند: این عملیات در UI و API فقط درباره‌ی «نشست‌ها» است و کلیدها از بخش
  API keys جداگانه لغو می‌شوند.
- access token تا انقضای کوتاهش معتبر می‌ماند؛ برای همین revoke نشست فوراً
  دسترسی خواندن را قطع نمی‌کند ولی refresh بعدی ممکن نیست.

## ۶. اشتراک و پرداخت

- `GET /subscriptions` تاریخچه را با `planName` snapshot برمی‌گرداند.
- `GET /payments` صفحه‌بندی cursor دارد و رسید هر پرداخت با
  `GET /payments/:id` در دسترس است. `refundReason` عمداً به کاربر نمایش داده
  نمی‌شود.
- خرید مجدد همان پلن فعال، یک **تمدید ۳۰ روزه** است. پرداخت در transaction
  `currentPeriodEnd` را از `max(now, currentEnd)` جلو می‌برد و
  `Payment.subscriptionId` را پر می‌کند.
- تغییر به پلن دیگر، دوره قبلی را لغو و دوره جدید ۳۰ روزه می‌سازد؛ proration
  وجود ندارد.
- تمدید خودکار وجود ندارد؛ پلن prepaid است. لغو فوری فقط از پنل ادمین انجام
  می‌شود و به free برمی‌گردد.

## ۷. کلیدهای API

endpointهای موجود `GET/POST/DELETE /api/api-keys` هستند. پروفایل فقط UI آن‌ها را
اضافه می‌کند:

- ساخت کلید، full secret را **فقط یک بار** برمی‌گرداند؛ DB فقط prefix و hash را
  نگه می‌دارد.
- سقف هر کاربر ۱۰۰ کلید (شامل revoked) است؛ بعد از آن `409 API_KEY_LIMIT_REACHED`.
- `GET /api/api-keys` صفحه‌بندی cursor دارد (`limit` پیش‌فرض ۵۰، حداکثر ۲۰۰) و
  پاسخ `{apiKeys,nextCursor}` است.
- کلید باطل‌شده دیگر authenticate نمی‌شود.
- کاربر disabled حتی با کلید باطل‌نشده `401` می‌گیرد.

## ۸. درخواست حذف حساب

- `POST /me/deletion-request` رمز فعلی و عبارت دقیق `DELETE` می‌خواهد.
- حساب فوراً `disabledAt` و `deletionRequestedAt` می‌گیرد و همه نشست‌ها/توکن‌های
  امنیتی باطل می‌شوند.
- تاریخچه مالی حفظ می‌شود. حذف نهایی یا anonymize خودکار در این فاز وجود ندارد.
- ادمین می‌تواند درخواست را از `/admin/users/[id]` لغو کند؛ این کار حساب را
  دوباره فعال می‌کند.

## ۹. تنظیمات ایمیل

| env | مقدار |
|---|---|
| `MAIL_MODE` | `disabled`، `log` یا `smtp` |
| `MAIL_FROM` | فرستنده، پیش‌فرض `no-reply@signalo.local` |
| `MAIL_OUTBOX_DIR` | مسیر outbox در حالت log |
| `SMTP_HOST/PORT/SECURE/USER/PASSWORD` | تنظیمات SMTP |
| `EMAIL_VERIFICATION_TTL_MINUTES` | ۱۴۴۰ |
| `EMAIL_CHANGE_TTL_MINUTES` | ۶۰ |
| `PASSWORD_RESET_TTL_MINUTES` | ۶۰ |
| `REQUIRE_VERIFIED_EMAIL` | پیش‌فرض `false`؛ با `true` ثبت‌نام بدون نشست است و ورود/refresh تا تأیید ایمیل رد می‌شوند |

- `disabled`: endpointهای ایمیل `503 EMAIL_NOT_CONFIGURED` می‌دهند ولی بقیه
  پروفایل کار می‌کند.
- `log`: فایل JSON با mode 600 در outbox می‌نویسد؛ فقط برای local.
- `smtp`: production. توکن/لینک کامل هرگز در لاگ چاپ نمی‌شود.
- برای تست local می‌توان از Mailpit استفاده کرد: SMTP روی `mailpit:1025` و UI
  روی `127.0.0.1:8025`.

## ۱۰. محدودیت‌ها

- 2FA/WebAuthn/SSO ندارد.
- تغییر ایمیل توسط ادمین وجود ندارد؛ فقط resend/trigger reset.
- حذف نهایی حساب، data export، آواتار، شماره تلفن و notification preferences
  پیاده‌سازی نشده‌اند.
- access token جاری کاربر disabled نیز در درخواست بعدی رد می‌شود؛ JwtAuthGuard
  وضعیت حساب را از DB می‌خواند.
