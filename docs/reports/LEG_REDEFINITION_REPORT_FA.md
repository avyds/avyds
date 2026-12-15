# گزارش کامل: تسک‌های انجام‌شده و بازنویسی بنیادی LEG

پروژه: `financial_forecast_v2_work` — دو بخش `alirezastrategy` و `technicalview`
تاریخ: ۲۰۲۶-۱۰-۱۰

---

## ۱. خلاصهٔ مدیریتی

در این مرحله، **منطق پیدا کردن LEG از اساس بازنویسی شد** و بر پایهٔ یک تعریف واحد،
مستند و قابل استناد بنا شد (`LEG_DEFINITION_FA.md`). هم `alirezastrategy` و هم
`technicalview` اکنون از **یک پیاده‌سازی مشترک** استفاده می‌کنند.

پنج خواستهٔ کلیدی این مرحله:

| # | خواسته | وضعیت | محل پیاده‌سازی |
|---|---|---|---|
| ۱ | LEG کاندید باید بین یک سقف قیمت و کف قیمت حرکت کرده باشد و کد **قبل از** جست‌وجوی LEG، سقف‌ها و کف‌های قیمت را پیدا کند | ✅ انجام شد | `alirezastrategy/leg_definition.py::confirmed_price_extremes` + `travels_between_floor_and_ceiling` |
| ۲ | فیبوناچی هم‌جهت با جهت روند HTF و نقطهٔ آغاز/پایان طبق سقف و کف LEG | ✅ انجام شد | `strategy_rules.build_leg_fibonacci_chart` (خطای `MUST_MATCH_HTF_AND_LEG`) |
| ۳ | در TechnicalView همهٔ LEGها رسم شوند؛ در AlirezaStrategy فقط جدیدترین LEG بین کف و سقف | ✅ انجام شد | `detect_all_legs` (TV) / `detect_ltf_leg` (AS) |
| ۴ | حذف محدودیت تعداد کندل + حرکت از تازه‌ترین کندل به عقب + توقف در اولین LEG یافت‌شده | ✅ انجام شد | `detect_legs(newest_first=True)` + `checked_endpoints` |
| ۵ | خروجی تصویری AlirezaStrategy دقیقاً با ۷۰ کندل آخر | ✅ انجام شد | `StrategyRequest.chart_candles = 70` |

---

## ۲. تسک‌های انجام‌شده در چت‌های اشتراکی مانوس (با نتایج)

### ۲٫۱ سشن اول — `manus.im/share/1pNI5MnGSOtzenEGnxDPAP`

| # | درخواست کاربر | کاری که انجام شد | نتیجه / تحویل |
|---|---|---|---|
| ۱ | بررسی و درک سورس‌کد `financial_forecast_v2_technicalview_fixed` و بررسی اینکه چرا LEG واضح FIL (دو کندل مانده به آخر و یکی مانده به آخر) تشخیص داده نمی‌شود ولی LEG CAKE تشخیص داده می‌شود | بررسی کد تشخیص LEG و کندل‌های واقعی FIL؛ علت: محدودیت پنجرهٔ جست‌وجو (۱۰ سپس ۲۵ کندل آخر) و شرط تعامل با مرجع قبلی، LEG تازه را حذف می‌کرد | شناسایی ریشهٔ مشکل + اصلاح اولیهٔ detector |
| ۲ | اولویت انتخاب بین LEGها: اول جدیدتر بودن؛ برای یک endpoint، جدیدترین سقف/کف قیمت مخالف | `detect_legs` با کلید `NEWEST_CONFIRMED_ENDPOINT_THEN_NEWEST_CONFIRMED_PRICE_EXTREME_ORIGIN` | انتخاب دقیق جدیدترین LEG |
| ۳ | خروجی technicalview و alirezastrategy برای FILUSDT و CAKEUSDT در ۴ ساعته با ۵۰ کندل نمایشی و ۵۰۰ کندل تحلیلی | اجرای کامل هر دو ماژول با دادهٔ زندهٔ Binance و ذخیرهٔ CSV/JSON/PNG | ۴ چارت + گزارش‌های JSON |
| ۴ | همچنان LEG FIL تشخیص داده نمی‌شود؛ علت را در کد پیدا، رفع کن و خروجی بده | ریشه‌یابی: اکسترمم تازه هنوز تأیید نشده بود و کد کل LEG را رد می‌کرد | افزودن مفهوم **POTENTIAL LEG** به‌جای NO LEG |
| ۵ | روی همان LEG مشخص‌شده فیبوناچی را درست رسم کن و فقط گوشهٔ بالا-چپ هشدار «تأیید نهایی نگرفتن لگ» بده، نه خروجی ناقص | تفکیک گیت نمایش از گیت معامله؛ رسم LEG + فیبوناچی حتی وقتی تأیید نهایی نیست | چارت کامل + هشدار گوشه |
| ۶ | خروجی ۴ساعتهٔ FILUSDT با ۵۰۰ کندل تحلیلی و ۵۰ نمایشی + بررسی اینکه چرا اردربلاک‌ها پیدا/رسم نمی‌شوند | بررسی `detect_custom_order_block` و افزودن `detect_active_custom_order_block` برای جست‌وجوی فراتر از ۵۰ کندل در نمایش | بازگشت رسم اردربلاک + خروجی تصویری |
| ۷ | جهت فیبوناچی برعکس است؛ اگر LEG از پایین شروع شده باید فیبوناچی از پایین به بالا رسم شود | تفکیک `calculate_fibonacci` (ریسک/معامله) از `calculate_leg_directional_fibonacci` و `build_leg_fibonacci_chart` (نمایش، ۰٪ روی مبدأ LEG) | جهت فیبوناچی اصلاح شد + سند `FIL_FIBONACCI_DIRECTION_FIX_FA.md` |

فایل‌های تحویلی این سشن: `financial_forecast_v2_technicalview_fixed_FIL_legfix.zip`،
`financial_forecast_v2_technicalview_fixed_FIL_fibonacci_direction.zip` و چارت‌های PNG
هر دو ماژول برای FILUSDT و CAKEUSDT.

### ۲٫۲ سشن دوم — `manus.im/share/LxLtHgn3zAJnaME7L59QtB`

| # | درخواست کاربر | کاری که انجام شد | نتیجه / تحویل |
|---|---|---|---|
| ۱ | خواندن چت قبلی و ادامهٔ کار | بازیابی کامل تاریخچه و پروژه از سشن اول | ادامهٔ کار روی همان پروژه |
| ۲ | چارت CAKEUSDT در تایم‌فریم ۴ ساعته با تکنیکال و علیرضا استراتژی | اجرای هر دو ماژول روی CAKEUSDT 4h | چارت + CSV + run_summary |
| ۳ | فقط جدیدترین LEG که بین یک سقف و کف جابجا شده مبناست؛ بقیه کاربردی ندارند. سختگیری انتخاب LEG را به حالت قبل برگردان و محدودیت تعداد کندل را بردار | بازنویسی شرط پذیرش LEG روی «جابجایی بین کف و سقف» و حذف پنجرهٔ کندلی | LEG جدیدتر انتخاب شد |
| ۴ | باید تا هر مقداری عقب برود تا LEG مورد انتظار را پیدا کند و بعد از پیدا کردن، عقب‌تر را چک نکند و LEGهای خارج از کف/سقف را هم در نظر نگیرد | الگوریتم اسکن از تازه‌ترین کندل به عقب + توقف در اولین تطابق | `checked_endpoints` = ۱ در داده‌های واقعی |
| ۵ | مسئلهٔ LEG و فیبو مربوط به alirezastrategy است؛ در technicalview کلاً فیبو رسم نشود ولی هر جا LEG هست در محدودهٔ کندل‌های نمایشی نشان داده شود | حذف کامل فیبوناچی از TechnicalView و رسم چند-LEG | `fibonacci.status = DISABLED_IN_TECHNICALVIEW` |
| ۶ | در technicalview هر جا LEG هست نمایش داده شود ولی در alirezastrategy فقط LEG بین سقف و کف پذیرفته شود | هماهنگ‌سازی validator ثانویه با همان تعریف | `structure_validation` هم‌راستا شد |

---

## ۳. کاری که در همین مرحله انجام شد (بازنویسی از اساس)

### ۳٫۱ فایل‌های جدید

| فایل | نقش |
|---|---|
| `alirezastrategy/leg_definition.py` | **هستهٔ واحد تعریف LEG**: تشخیص سقف/کف قیمت، شرط جابجایی بین کف و سقف، اسکن از تازه‌ترین کندل به عقب، تولید همهٔ LEGها یا جدیدترین LEG |
| `LEG_DEFINITION_FA.md` | تعریف رسمی LEG + جدول منابع قابل استناد |
| `alirezastrategy/test_leg_definition.py` | ۱۴ تست اختصاصی برای تعریف جدید (سقف/کف، شرط جابجایی، حذف محدودیت کندل، توقف اسکن، همهٔ LEGها، جهت فیبوناچی، ناحیهٔ طلایی، پنجرهٔ ۷۰ کندلی) |
| `generate_leg_charts.py` | تولید خروجی‌های واقعی هر دو ماژول با دادهٔ زندهٔ API |

### ۳٫۲ فایل‌های بازنویسی/اصلاح‌شده

| فایل | تغییر |
|---|---|
| `alirezastrategy/strategy_rules.py` | `detect_ltf_leg` از اساس بازنویسی شد و به `leg_definition` واگذار شد؛ `detect_all_legs`، `detect_price_extremes`، `golden_fibonacci_band`، `GOLDEN_FIB_LEVELS` اضافه شد؛ `confirmed_swing_points` به wrapper تبدیل شد؛ گیت‌های consensus و interaction از «مسدودکننده» به «هشدار» تغییر کردند؛ `leg_search_windows` و `leg_pivot_lookback` منسوخ شدند |
| `alirezastrategy/structure_validation.py` | `detect_secondary_leg` هم بدون محدودیت کندل و با همان شرط کف↔سقف کار می‌کند |
| `alirezastrategy/core.py` | `chart_candles = 70`، بازنویسی کامل `_render_chart` (پنجرهٔ ثابت ۷۰ کندلی، رسم LEG + فیبوناچی، **ناحیهٔ طلایی ۶۱٫۸–۷۸٫۶ آبی روشن با شفافیت ۵۰٪**، بج هشدار گوشهٔ بالا-چپ)، افزودن `golden_fib_zone` و `advisory_warnings` به گزارش |
| `alirezastrategy/api.py` | `chart_candles = Field(70, ge=15, le=300)` |
| `technicalview/chart.py` | `_detect_context` بازنویسی شد و همهٔ LEGها را برمی‌گرداند؛ رسم چند-LEG با کلیپ/درون‌یابی برای LEGهای قدیمی‌تر از پنجره؛ **حذف کامل فیبوناچی** |
| تست‌های موجود | با مشخصات جدید هم‌راستا شدند (`test_strategy_rules`, `test_leg_fibonacci_validation`, `test_leg_qualification`, `test_chart_context`) |

### ۳٫۳ رفتار جدید در یک نگاه

```
۱) تشخیص همهٔ سقف‌ها و کف‌های قیمت (از open/close، تأییدشده با کندل‌های بستهٔ اطراف)
۲) اسکن از تازه‌ترین کندل به عقب، بدون هیچ محدودیت تعداد کندل
۳) اولین LEG که «واقعاً بین کف و سقف جابجا شده» → انتخاب و توقف
   (برای یک مقصد ثابت: جدیدترین سقف/کف قیمت مخالف)
۴) AlirezaStrategy: فقط همین LEG + فیبوناچی هم‌جهت HTF + ناحیهٔ طلایی + پنجرهٔ ۷۰ کندلی
۵) TechnicalView: رسم همهٔ LEGها، بدون هیچ فیبوناچی
۶) هر گیت تأییدی که برآورده نشود → فقط هشدار، هرگز حذف LEG یا خروجی ناقص
```

---

## ۴. نتیجهٔ تست‌ها

```
python3 -m unittest alirezastrategy.test_strategy_rules \
                   alirezastrategy.test_leg_fibonacci_validation \
                   alirezastrategy.test_leg_qualification \
                   alirezastrategy.test_leg_definition \
                   technicalview.test_chart_context
→ Ran 61 tests ... OK
```

| تست جدید | چه چیزی را تضمین می‌کند |
|---|---|
| `test_price_ceilings_and_floors_are_read_from_open_close_bodies` | سایهٔ تک‌کندلی هرگز سقف/کف نمی‌سازد |
| `test_no_candle_count_limit_and_scan_stops_at_the_first_match` | حذف محدودیت کندل + `checked_endpoints == 1` |
| `test_newest_floor_to_ceiling_leg_wins_over_older_ones` | جدیدترین LEG بین کف و سقف انتخاب می‌شود |
| `test_leg_between_floor_and_ceiling_is_required` | حرکت بدون جابجایی بین کف و سقف رد می‌شود |
| `test_detect_all_legs_returns_every_leg_for_technicalview` | TechnicalView همهٔ LEGها را می‌گیرد |
| `test_fibonacci_follows_htf_direction_and_leg_anchors` | ۰٪ روی کف، ۱۰۰٪ روی سقف، خطای ناسازگاری HTF |
| `test_golden_fibonacci_band_is_the_61_8_to_78_6_zone` | ناحیهٔ طلایی ۱۶۱٫۸–۱۷۸٫۶ برای LEG ۱۰۰→۲۰۰ |
| `test_chart_is_rendered_with_exactly_the_newest_seventy_candles` | پنجرهٔ دقیقاً ۷۰ کندلی |
| `test_end_to_end_analysis_reports_seventy_rendered_candles` | خروجی کامل تحلیل با ۷۰ کندل رندرشده |
| `test_technicalview_draws_every_leg_and_never_draws_fibonacci` | TV هرگز فیبوناچی محاسبه/رسم نمی‌کند |

---

## ۵. خروجی‌های واقعی (دادهٔ زندهٔ Binance API)

پوشهٔ `results/leg_redefinition/`:

| نماد | AlirezaStrategy | TechnicalView |
|---|---|---|
| FILUSDT 4h | LEG از کف ۱٫۰۰۳۲ (کندل ۴۸۸) تا سقف ۱٫۰۸۳۵ (کندل ۴۹۲) — ۷۰ کندل رندرشده، ناحیهٔ طلایی ۱٫۰۵۲۸–۱٫۰۶۶۳ | ۴۳ LEG رسم‌شده، فیبوناچی رسم نشده |
| CAKEUSDT 4h | LEG از کف ۲٫۲۰۷ (کندل ۴۸۲) تا سقف ۲٫۲۵۳ (کندل ۴۸۶) — ۷۰ کندل رندرشده، ناحیهٔ طلایی ۲٫۲۳۵۴–۲٫۲۴۳۲ | ۵۶ LEG رسم‌شده، فیبوناچی رسم نشده |

خروجی‌ها شامل CSV کندل‌ها، گزارش JSON و چارت PNG برای هر دو نماد هستند.

---

## ۶. نکتهٔ سازگاری

کلیدهای قدیمی `leg_search_windows` و `leg_pivot_lookback` **منسوخ** شده‌اند ولی هنوز
پذیرفته می‌شوند تا کانفیگ‌ها و فراخوانی‌های قدیمی خطا ندهند؛ مقدارشان نادیده گرفته
می‌شود. برای بازگرداندن رفتار سخت‌گیرانهٔ قبلی می‌توان `leg_require_interaction: true`
یا `leg_require_consensus: true` را در `strategy_config` ست کرد.
---

## اصلاح نهایی پس از بازبینی خروجی AlirezaStrategy — ۲۰۲۶-۱۰-۱۰

در بازبینی خروجی مشخص شد که نسخهٔ قبلی در نمودار AlirezaStrategy علاوه بر LEG معتبر،
`POTENTIAL LEG` جدیدتر را هم رسم می‌کرد. این برای بخش راهبردی غلط بود، چون کاربر فقط
آخرین LEG تأییدشده را می‌خواهد. این رفتار اصلاح شد:

- `POTENTIAL LEG` وقتی یک LEG معتبر وجود دارد دیگر در AlirezaStrategy رسم نمی‌شود.
- TechnicalView همچنان همهٔ LEGها را نمایش می‌دهد و قرارداد آن تغییر نکرده است.
- انتخاب AlirezaStrategy اکنون دقیقاً با این ترتیب انجام می‌شود:
  `NEWEST_CONFIRMED_ENDPOINT_THEN_NEWEST_CONFIRMED_PRICE_EXTREME_ORIGIN`.
- برای endpoint ثابت، origin دیگر با «بلندترین بازه» انتخاب نمی‌شود؛ جدیدترین price
  floor/ceiling تأییدشده انتخاب می‌شود.
- price floor/ceiling به کانال یا high/low تاریخی محدود نیست؛ هر swing extreme محلی روی
  قیمت بدنه که با کندل‌های سمت چپ و راست تأیید شده باشد قابل استفاده است.
- validator با همین قرارداد هم‌راستا شد و anchorهای دقیق open/close را کنترل می‌کند.

خروجی زندهٔ نهایی FILUSDT 4h:

```text
HTF: BULLISH
selected LEG: index 488 -> 492
price floor: 1.0032
price ceiling: 1.0835
rendered candles: exactly 70
additional strategy LEG drawn: 0
```

خروجی زندهٔ نهایی CAKEUSDT 4h:

```text
HTF: BULLISH
selected LEG: index 482 -> 486
price floor: 2.207
price ceiling: 2.253
rendered candles: exactly 70
additional strategy LEG drawn: 0
```

تست نهایی: `Ran 61 tests ... OK`.

## بازبینی دوم — سخت‌گیری کمی برای جلوگیری از LEG کاذب

در نسخهٔ قبلی صرفاً pivot بودن anchor و عبور از floor/ceiling کافی بود؛ بنابراین نوسان
کوچک یا حرکت کوتاه می‌توانست LEG تلقی شود. برای رفع آن، detector اکنون علاوه بر تعریف
ساختاری، این شروط را اعمال می‌کند:

- `reversal_pct >= 1.5%`
- `leg_size_atr >= 1.25` با ATR دورهٔ ۱۴
- `directionality_ratio >= 0.55`
- حداقل ۳ کندل و حداقل ۵۰٪ کندل‌های غیر-doji هم‌جهت

این مقادیر سخت‌گیرانه اما قابل‌استفاده‌اند؛ آستانهٔ درصدی از مقدار رایج ۵٪ پایین‌تر
گذاشته شده تا بازارهای کریپتو با حرکت‌های ۲ تا ۴ درصدی کاملاً بدون LEG نشوند.

آخرین اجرای زنده:

| نماد | LEG انتخاب‌شده | جابه‌جایی | ATR | جهت‌داری | کندل چارت |
|---|---:|---:|---:|---:|---:|
| FILUSDT | 488 → 492 | 8.00% | 1.61 | 0.978 | 70 |
| CAKEUSDT | 456 → 462 | 2.68% | 1.54 | 0.579 | 70 |

هر دو خروجی با یک LEG معتبر تولید شدند و نمودار AlirezaStrategy دقیقاً ۷۰ کندل آخر
را نشان می‌دهد. TechnicalView نیز با همین فیلتر، همهٔ LEGهای معتبر را نمایش می‌دهد.

## بازبینی سوم — انتخاب از پنج LEG فعال‌تر و نمودار دقیقاً ۷۰ کندل

قرارداد نهایی AlirezaStrategy اکنون این است:

1. همهٔ داده‌های کندل بسته‌شدهٔ موجود بررسی می‌شوند؛ محدودیت lookback برای جست‌وجو وجود ندارد.
2. از pivotهای floor/ceiling تأییدشده، LEGهای فعال ساخته می‌شوند؛ endpoint می‌تواند extreme جاریِ آخرین حرکت باشد و تا زمانی معتبر است که close فعلی بیش از ۶۰٪ displacement آن را retrace نکرده باشد.
3. LEGهایی که close آخر از بازهٔ قیمتی floor تا ceiling آن‌ها خارج شده است حذف می‌شوند.
4. حداکثر پنج LEG فعال‌تر/جدیدتر نگه داشته می‌شود و از میان آن‌ها LEG با بزرگ‌ترین displacement قیمتی انتخاب می‌شود؛ duration فقط tie-breaker است.
5. اگر هیچ LEG فعالی شامل آخرین close نباشد، LEG تاریخی انتخاب نمی‌شود و خروجی `NO ACTIVE LEG FOUND` است.
6. TechnicalView برخلاف AlirezaStrategy همهٔ LEGهای معتبر را رسم می‌کند.

در renderer، forecast candle boxها حذف شدند. نمودار AlirezaStrategy اکنون فقط ۷۰ کندل واقعی و بسته‌شدهٔ آخر را نمایش می‌دهد؛ خطوط Fib و annotationها در همان viewport فشرده می‌شوند و محور نمودار از ۰ تا ۷۰ محدود است.

آخرین خروجی‌های تولیدشده:

- FILUSDT: active LEG، `start=98`, `end=166`, `current_index=499`, نمودار ۷۰ کندل.
- CAKEUSDT: active LEG، `start=495`, `end=498`, `current_index=499`, نمودار ۷۰ کندل.

## بازبینی نهایی — اصلاح endpoint فعال و viewport تصویری

اصلاح نهایی انجام شد:

- endpoint LEG از یک close دلخواه ساخته نمی‌شود؛ ابتدا body extreme واقعی (سقف/کف) در مسیر از pivot مبدأ تا آخرین کندل بسته‌شده پیدا می‌شود.
- آخرین کندل باید بعد از مبدأ LEG قرار داشته باشد و close آن داخل بازهٔ floor/ceiling همان LEG بماند؛ retracement بیشتر از ۶۰٪ رد می‌شود.
- انتخاب فقط از حداکثر پنج مبدأ تأییدشدهٔ جدیدتر انجام می‌شود و سپس بیشترین displacement انتخاب می‌شود.
- `c2` همان سقف/کف body واقعی است، نه یک قیمت ساختگی؛ `current_index` جداگانه آخرین کندل بسته‌شده است.
- viewport نمودار با ۷۰ ردیف OHLC واقعی ساخته می‌شود، عرض boxها به ۰.۶۴ افزایش یافت تا هر ۷۰ کندل قابل‌دیدن باشند، و هیچ forecast candle box رسم نمی‌شود.
