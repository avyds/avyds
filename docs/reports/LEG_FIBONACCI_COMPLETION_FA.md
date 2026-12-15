# تکمیل LEG و Fibonacci در AlirezaStrategy و TechnicalView

## تغییرات

اجماع detectorها دیگر صرفاً بر اساس هم‌پوشانی بازهٔ گسترده تأیید نمی‌شود. کاندیدهای ثانویه حفظ می‌شوند تا با نقطهٔ پایان LEG اصلی تطبیق داده شوند؛ اختلاف اندیس و قیمت wick نیز در gate اجماع بررسی می‌شود.

پیش از محاسبه یا رسم Fibonacci، اندیس‌های شروع و پایان باید pivotهای تأییدشده باشند، OHLC کندل‌های anchor معتبر باشد، زمان‌ها مرتب و یکتا باشند و قیمت‌های اعلام‌شده دقیقاً با wick همان کندل‌ها منطبق باشند. محاسبهٔ retracement با جهت علامت‌دار LEG انجام می‌شود؛ سطوح 50%، 61.8% و 78.6% برای bull/bear آینه‌ای هستند و anchor از قیمت جاری یا extremum دلخواه تاریخچه ساخته نمی‌شود.

Helper قدیمی `StrategyService._fib_and_order_block` نیز به منطق LEG wick-to-wick معتبر منتقل شد. در `TechnicalView` خطوط Fibonacci از انتهای LEG تأییدشده به سمت فضای آینده رسم می‌شوند. اگر اجماع، anchorها یا جهت ساختار تأیید نشوند، رسم LEG/Fib مسدود و علت در خروجی ثبت می‌شود. گزارش JSON فیلدهای `leg_anchor_validation`، `leg_drawing_gate`، `fibonacci` و anchorهای دقیق را دریافت می‌کند.

| فایل | تغییر |
|---|---|
| `alirezastrategy/structure_validation.py` | تطبیق کاندیدهای ثانویه و اعتبارسنجی دقیق اندیس، pivot و wick |
| `alirezastrategy/strategy_rules.py` | اعتبارسنجی ورودی و محاسبهٔ امن Fibonacci؛ جلوگیری از setup فاقد اجماع |
| `alirezastrategy/core.py` | حذف anchor مصنوعی از helper قدیمی و gate رسم در نمودار استراتژی |
| `technicalview/chart.py` | محاسبه، رسم و ثبت Fib فقط برای LEG اجماع‌شده و معتبر |
| `alirezastrategy/test_leg_fibonacci_validation.py` | آزمون‌های regression برای consensus، wick و سطوح فیبوناچی |

## آزمون و راستی‌آزمایی

`compileall` برای پوشه‌های `alirezastrategy`، `technicalview` و `NewPredictor` موفق شد. هر **26 آزمون واحد AlirezaStrategy** نیز موفق بودند.

نمودار regression با LEG کنترل‌شدهٔ 95→105 به‌صورت بصری بررسی شد: سطوح 50%=100، 61.8%=98.82 و 78.6%=97.14 از endpoint صحیح رسم می‌شوند. در دادهٔ نمونهٔ موجود در بسته نیز بررسی offline انجام شد؛ چون در آن اجرا LEG تأییدشده پیدا نشد، gate عمداً Fibonacci را مسدود کرد تا خروجی کاذب ساخته نشود.

هیچ درخواست زنده‌ای به API بازار ارسال نشد. نمودار regression برچسب `SYNTHETIC` دارد و دادهٔ بازار یا توصیهٔ معاملاتی نیست.

## به‌روزرسانی جهت نمایش Fibonacci (2026-10-10)

شرح جهت ۰٪/۱۰۰٪ در بخش تغییرات تاریخی این سند superseded شده است. قرارداد جاری نمودار در README بسته مشخص است: ۰٪ در آغاز LEG و ۱۰۰٪ در پایان آن؛ جهت نزولی/صعودی با ترتیب قیمت anchorها حفظ می‌شود. این تغییر فقط Fibonacci نموداری و preview را در بر می‌گیرد و محاسبهٔ entry/risk را تغییر نمی‌دهد.
