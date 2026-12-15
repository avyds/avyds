# تحقیق و تصمیم نهایی برای منطق LEG در AlirezaStrategy

مشکل اصلی نسخهٔ قبلی این بود که مفهوم «جدیدترین LEG» با دو مفهوم متفاوت مخلوط شده بود:
`TechnicalView` برای نمایش همهٔ حرکت‌ها، و `AlirezaStrategy` برای انتخاب فقط یک حرکت مبنا.
همچنین یک حرکت تأییدنشدهٔ جدید (`POTENTIAL LEG`) کنار LEG تأییدشده روی چارت راهبردی رسم
می‌شد و خروجی ظاهراً دو LEG داشت.

## تعریف قابل‌اجرا

در تحلیل تکنیکال، swing low یک کف نسبی در بازهٔ زمانی انتخاب‌شده است و تعریف آن به
timeframe و دامنهٔ مشاهده وابسته است؛ الزام ندارد که کف کانال یا کف کل تاریخ باشد.[1]
ZigZag نیز حرکت‌های معنادار را بین swing high و swing low به خط‌های مستقیم وصل می‌کند و
برای حذف نوسان‌های جزئی از معیار تغییر استفاده می‌کند.[2]

بنابراین در این پروژه:

- **Price ceiling** یعنی یک سقف محلی تأییدشده روی قیمت بدنهٔ کندل (`max(open, close)`).
- **Price floor** یعنی یک کف محلی تأییدشده روی قیمت بدنهٔ کندل (`min(open, close)`).
- سقف/کف، مقاومت/حمایت یا مینیمم/ماکسیمم یک بازهٔ محلی است؛ به کانال رگرسیون، سقف تاریخی
  یا کف تاریخی محدود نیست.
- با این حال، برای جلوگیری از تبدیل هر کندل تخت به LEG، مبدأ راهبردی باید **یک
  price extreme تأییدشده** باشد؛ یعنی pivot محلی با `left` و `right` کندل بسته. endpoint
  نیز باید از همین نوع باشد. TradingView صراحتاً pivot را با تعداد میله‌های سمت چپ و راست
  تعریف می‌کند و pivot تا کامل شدن میله‌های سمت راست قابل تأیید نیست.[3]
- wick به‌تنهایی anchor نیست. مقدار anchor از open/close همان کندل API گرفته می‌شود،
  چون Binance در endpoint Kline مقادیر Open و Close را در دادهٔ کندل ارائه می‌کند.[4]

## الگوریتم نهایی AlirezaStrategy

۱. تمام ceilingها و floorهای تأییدشده روی همهٔ کندل‌های بسته پیدا می‌شوند.

۲. فقط endpointهای هم‌جهت با روند HTF بررسی می‌شوند: برای روند صعودی ceiling و برای
روند نزولی floor.

۳. endpointها از تازه‌ترین به قدیمی‌ترین مرتب می‌شوند.

۴. برای تازه‌ترین endpoint، opposite price extremeها از تازه‌ترین به قدیمی‌ترین بررسی
می‌شوند. اولین جفتی که شرط زیر را دارد انتخاب می‌شود:

- bullish: مبدأ floor و مقصد ceiling است؛ `body_low(start)` کمینهٔ بدنهٔ کل بازه و
  `body_high(end)` بیشینهٔ بدنهٔ کل بازه است.
- bearish: مبدأ ceiling و مقصد floor است؛ قرینهٔ حالت بالا.

۵. به‌محض یافتن جفت معتبر، جست‌وجوی endpointها و originهای قدیمی‌تر متوقف می‌شود.
بنابراین ترتیب انتخاب دقیقاً این است:

```text
NEWEST_CONFIRMED_ENDPOINT
    ثم NEWEST_CONFIRMED_OPPOSITE_PRICE_EXTREME_ORIGIN
```

در نتیجه، LEG قدیمی‌تر هرگز به دلیل بلندتر بودن، تماس با کانال، اردربلاک یا امتیاز
بیشتر جای LEG تازه‌تر را نمی‌گیرد.

## تفکیک دو بخش پروژه

- `AlirezaStrategy`: فقط **یک** LEG، یعنی دقیقاً جدیدترین جفت واجد شرایط.
- `TechnicalView`: همهٔ LEGهای موجود برای context و نمایش.
- `POTENTIAL LEG` فقط وقتی AlirezaStrategy هیچ LEG تأییدشده‌ای ندارد قابل نمایش است.
  اگر LEG معتبر پیدا شده باشد، potential هرگز کنار آن رسم نمی‌شود.
- Fibonacci فقط برای همان LEG انتخاب‌شده در AlirezaStrategy رسم می‌شود. TechnicalView
  عمداً Fibonacci رسم نمی‌کند.

## آنچه در کد اصلاح شد

- `alirezastrategy/leg_definition.py`: انتخاب origin از حالت **قدیمی‌ترین origin معتبر**
  به **جدیدترین opposite price extreme معتبر** تغییر کرد.
- `alirezastrategy/structure_validation.py`: endpoint همچنان pivot تأییدشده لازم دارد؛
  validator با قرارداد جدید detector هم‌راستا شد.
- `alirezastrategy/core.py`: وقتی LEG معتبر وجود دارد، بخش رسم potential غیرفعال است؛
  در نتیجه چارت AlirezaStrategy فقط یک LEG دارد.
- metadata انتخاب در گزارش: `NEWEST_CONFIRMED_ENDPOINT_THEN_NEWEST_CONFIRMED_PRICE_EXTREME_ORIGIN`.
- TechnicalView بدون تغییر در قرارداد نمایش چند LEG باقی ماند.

## آزمون و خروجی زنده

تست هدفمند هر دو بخش:

```text
Ran 61 tests ... OK
```

برای FILUSDT در 4h با 500 کندل تحلیلی، detector پس از اصلاح یک LEG راهبردی انتخاب کرد:

```text
start_index = 488
end_index   = 492
origin      = confirmed PRICE_FLOOR
endpoint    = confirmed PRICE_CEILING
```

در chart renderer فقط همین LEG رسم شد؛ potential جدیدتر در گزارش audit باقی ماند اما
روی نمودار AlirezaStrategy رسم نشد.

## References

[1]: https://www.investopedia.com/terms/s/swinglow.asp "Investopedia — Master Swing Lows in Trading"
[2]: https://www.investopedia.com/terms/z/zig_zag_indicator.asp "Investopedia — Zig Zag Indicator"
[3]: https://www.tradingview.com/pine-script-reference/v6/#fun_ta.pivothigh "TradingView Pine Script v6 Reference — ta.pivothigh and ta.pivotlow"
[4]: https://developers.binance.com/docs/binance-spot-api-docs/rest-api/market-data-endpoints "Binance Spot REST API — Market Data Endpoints / Kline"

## سخت‌گیری الگوریتمی اضافه‌شده در بازبینی ۲۰۲۶-۱۰-۱۰

برای جلوگیری از قبول‌کردن هر نوسان کوچک به‌عنوان LEG، چهار شرط کمی اضافه شد؛ این شروط
از منطق ZigZag الهام گرفته‌اند که حرکت حداقلی درصدی را برای رسم swing-to-swing لازم
می‌داند:

- حداقل جابه‌جایی نسبی: `1.5%` نسبت به anchor مبدأ؛ کمتر از 5% رایج، تا LEGهای عادی
  بازار کریپتو حذف نشوند.
- حداقل اندازهٔ حرکت: `1.25 ATR` با ATR چهارده‌دوره‌ای.
- حداقل نسبت جهت‌داری مسیر: `0.55`؛ یعنی حرکت خالص باید بیش از نیمی از کل رفت‌وبرگشت
  close-to-close باشد.
- حداقل طول: `3` کندل؛ و حداقل نسبت کندل‌های هم‌جهت `0.50`.

ترتیب ردکردن candidateها نیز قابل audit است: ابتدا نبودن floor-to-ceiling واقعی، سپس
کوچک‌بودن درصد/ATR/طول، و سپس جهت‌داری. اگر candidate جدیدترین endpoint رد شود، اسکن به
endpoint تأییدشدهٔ قبلی می‌رود؛ بنابراین سیستم هم سخت‌گیر است و هم در صورت وجود حرکت
واقعی LEG را کاملاً خاموش نمی‌کند.
