# گزارش اجرای جامع کل برنامه

## خلاصهٔ نتیجه

اجرای جامع روی Core انجام شد. وضعیت فعلی:

- کامپایل کامل Python: موفق
- import ماژول‌های اصلی: 18 از 18 موفق
- تست‌های Core، Fast Signal Finder، Personal Full Run، API، Management و Scalp: **124 موفق**
- matrix قراردادی mock برای تمام 15 مدل: **15 از 15 موفق**
- اجرای واقعی ETHUSDT برای تمام 15 مدل: **15 از 15 بدون exception**
- اصلاح اضافه‌شده در همین اجرا: جلوگیری از برچسب اشتباه ACTIONABLE برای Scalpهای Pending/Preparation

## پوشش مدل‌ها

تمام این مدل‌ها تست شدند:

- TechnicalView: AI و No-AI
- TechnicalView Simple: AI و No-AI
- CandlePattern و CandlePattern No-ML
- Scalp: VWAP Pullback، Breakout Retest، Support/Resistance Rejection
- Scalp Relaxed: هر سه استراتژی بالا
- AlirezaStrategy، Shadow و Relaxed

## خروجی‌ها

در matrix mock برای هر مدل، وجود و غیرخالی بودن این فایل‌ها بررسی شد:

- `manifest.json`
- `results.json`
- `signals.csv`
- chart PNG برای signalهای mock

در اجرای واقعی روی ETHUSDT نیز مدل‌های TechnicalView، CandlePattern، Scalp و Alireza خروجی chart/report تولید کردند. برای مدل‌هایی که native trade plan داشتند، فیلدهای موجود Entry/TP/SL/ROR و وضعیت سیگنال نیز خوانده شد.

## اصلاح انجام‌شده در رتبه‌بندی

گزارش‌های Scalp می‌توانند هم‌زمان شامل `PENDING_ENTRY`، `PREPARATION` و یک پرچم اجرایی `VALID` باشند. منطق قبلی صرفاً با دیدن `VALID` آن را ACTIONABLE می‌کرد، درحالی‌که Entry هنوز موجود نبود.

اکنون:

- `PENDING_ENTRY`، `PREPARATION`، `NO_SIGNAL`، `MISSED_ENTRY`، `EXPIRED` و `OBSERVATION` مانع ACTIONABLE شدن هستند.
- مقدار صریح `manual_signal.is_actionable = false` معتبر است.
- `VALID` به‌تنهایی دیگر به‌معنای سیگنال قابل معامله نیست.
- یک regression test برای این حالت اضافه شد.

Smoke واقعی بعد از اصلاح، Scalp pending را به‌درستی `OBSERVATION` و `valid_scalp_signal=False` گزارش کرد و chart/CSV/JSON را ساخت.

## خطاهای تست‌های canonical باقی‌مانده

Suite جامع strategy شامل 334 موفق و 28 شکست بود. این 28 شکست عمدتاً از تست‌های قدیمی/تکراری سه نسخهٔ Alireza و یک تست تکراری CandlePattern می‌آیند و با specification فعلی channel-aligned leg، body/wick anchor و fallback جهت HTF اختلاف دارند. این شکست‌ها در تست‌های اجرایی Core و matrix قراردادی Fast Finder دیده نشدند، اما برای ادعای «بدون هیچ اختلاف specification» باید جداگانه تعیین تکلیف شوند.

فایل تکراری CandlePattern:

```text
candlepattern/tests/test_patterns (2).py
```

محدودیت محیط: دادهٔ زنده در این اجرا از endpointهای موجود sandbox دریافت شد؛ در صورت دریافت HTTP 451 از Binance برای یک provider، آن مورد محدودیت provider است و با مسیرهای جایگزین/خروجی‌های قبلی تفکیک شده است.

## نتیجهٔ قابل اتکا

مسیر اجرایی Fast Finder → Personal Full Run → adapter استراتژی → تولید JSON/CSV/PNG و توقف زودهنگام در تست‌های قراردادی و اجرای واقعی قابل اجراست. باگ CandlePattern قبلی و باگ rank Scalp در این نسخه اصلاح شده‌اند. منطق داخلی Alireza هنوز نیازمند تصمیم نهایی دربارهٔ هم‌راستایی HTF و channel و یکسان‌سازی تست‌های قدیمی با specification فعلی است.
