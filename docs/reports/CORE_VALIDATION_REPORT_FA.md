# گزارش اعتبارسنجی Core دستیار ترید

## نتیجهٔ اجرایی

بخش‌های Fast Signal Finder، Personal Full Run، API و adapterهای Scalp از نظر تست‌های اختصاصی و قرارداد خروجی موفق هستند. با این حال کل Core هنوز از نظر منطقی کاملاً بدون خطا نیست: suite canonical مربوط به AlirezaStrategy شش شکست دارد. بنابراین این نسخه نباید با ادعای «تأیید کامل همهٔ الگوریتم‌ها» تحویل production نهایی شود.

## تست‌های موفق

Suite اختصاصی Fast Signal Finder، Personal Full Run و Scalp در مجموع **115 تست موفق** داشت. تست routeهای API و لایه‌های management نیز **8 تست موفق** داشت. همهٔ importهای اصلی 17 ماژول Core موفق شدند و `compileall` نیز بدون خطای syntax پایان یافت.

یک matrix قراردادی آفلاین برای هر ۱۵ مدل اجرا شد. برای هر مدل، scanner از مسیر model/timeframe استفاده کرد، پس از رسیدن به ۳ signal متوقف شد و وجود `manifest.json`، `results.json`، `signals.csv` و chart PNG با فیلدهای Entry/SL و وضعیت chart بررسی شد. هر ۱۵ مدل موفق شدند؛ قرارداد خاص Alireza برای validated limit-entry و TP deferred نیز در mock رعایت شد.

اجرای واقعی محدود روی ETHUSDT انجام شد. `technicalview_no_ai` و `technicalviewsimple_no_ai` با chart PNG و report JSON موفق شدند. هر دو مدل `candlepattern` و `candlepattern_no_ml` پس از اصلاح انجام‌شده با chart PNG، CSV و report JSON موفق شدند. `alirezastrategy` نیز با chart PNG، CSV و report JSON موفق شد و limit-entry معتبر، SL و TP deferred را گزارش کرد.

## باگ واقعی اصلاح‌شده

در هر دو فایل `candlepattern/pattern_common.py` و `candlepattern_NoML_fast/pattern_common.py`، detectorهای هندسی می‌توانستند key point را یک bar خارج از قاب داده بسازند. ثبت record با `df.iloc[idx]` در این حالت `IndexError` می‌داد. اکنون key point قبل از دسترسی positional به بازهٔ معتبر داده clamp می‌شود. بعد از اصلاح، اجرای واقعی CandlePattern روی ETHUSDT موفق شد.

## خطاهای باقی‌ماندهٔ canonical Alireza

اجرای چهار فایل canonical زیر با **53 موفق و 6 شکست** پایان یافت: `test_leg_definition.py`، `test_leg_selection_rules.py`، `test_leg_fibonacci_validation.py` و `test_strategy_rules.py`.

شکست‌ها مربوط به این قراردادها هستند: جهت `UNAVAILABLE` هنوز به fallback کانال LTF اجازهٔ ساخت LEG می‌دهد درحالی‌که تست انتظار no-leg دارد؛ `build_leg_fibonacci_chart` در حالت اختلاف جهت HTF و LEG خطا نمی‌دهد چون کد فعلی عمداً LEG هم‌راستا با channel را مجاز کرده است؛ تست انتخاب جدیدترین LEG در یک مورد LEG چابکی را پذیرفته که تست آن را نامعتبر می‌داند؛ و یک invariant انتخاب LEG در random walk دربارهٔ origin انتخاب‌شده شکست می‌خورد.

این موارد فقط تست‌های shadow یا خطای import نیستند و باید پیش از ادعای production-ready بودن منطق Alireza تصمیم‌گیری شوند: یا specification جدیدِ fallback/channel-aligned leg رسمی شود و تست‌ها به‌روزرسانی شوند، یا کد به قرارداد قدیمی تست‌ها برگردانده شود.

## تست قدیمی و تکراری

فایل `candlepattern/tests/test_patterns (2).py` یک تست قدیمی/تکراری دارد که با نسخهٔ canonical (`test_patterns.py`) هم‌پوشان است. این فایل یک انتظار قدیمی برای فیلتر کردن `bump_and_run_reversal` دارد و در suite کامل یک شکست اضافه ایجاد می‌کند؛ تست canonical متناظر موفق است. این فایل باید از suite رسمی حذف یا با specification فعلی همسان شود.

## محدودیت دادهٔ واقعی

در sandbox، endpoint عمومی Binance برای ticker و kline با HTTP 451 پاسخ داد. در نتیجه live smoke برای Scalp که مستقیماً Binance را می‌خواند قابل تکمیل نبود. این خطای provider/network است، نه syntax یا import کد. مسیر fallback پروژه برای برخی مدل‌ها مانند TechnicalView و Alireza توانست از منبع جایگزین داده بگیرد.

## جمع‌بندی

از نظر اتصال Fast Signal Finder به Personal Full Run، dispatch مدل‌ها، توقف زودهنگام، قرارداد limit-entry، ساخت خروجی‌ها و تست‌های اختصاصی، وضعیت سالم است. CandlePattern نیز یک bug واقعی داشت که اصلاح شد. اما منطق انتخاب LEG و هم‌راستایی HTF/channel در Alireza هنوز بین specification فعلی کد و تست‌های canonical اختلاف دارد؛ بنابراین تأیید نهایی «بدون هیچ اشتباه» هنوز صادر نمی‌شود.
