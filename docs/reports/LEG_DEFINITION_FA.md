# تعریف رسمی و مستند LEG (قانون واحد برای AlirezaStrategy و TechnicalView)

> این سند «منبع حقیقت» تعریف LEG در پروژه است. هر جایی که کد دربارهٔ LEG تصمیم می‌گیرد
> (`alirezastrategy/leg_definition.py`) باید دقیقاً همین تعریف را پیاده کرده باشد و
> `technicalview` و `alirezastrategy` هر دو از همان پیاده‌سازی واحد استفاده کنند.

## ۱. تعریف LEG

**LEG یک حرکت قیمتی جهت‌دار و واحد است که از یک «کف قیمت تأییدشده» تا یک «سقف قیمت
تأییدشده» ادامه دارد.**

- **LEG صعودی:** از یک **کف قیمت** (Price Floor / Swing Low) شروع می‌شود و در یک
  **سقف قیمت** (Price Ceiling / Swing High) تمام می‌شود.
- **LEG نزولی:** آینهٔ کامل حالت بالا؛ از یک **سقف قیمت** شروع می‌شود و در یک
  **کف قیمت** تمام می‌شود.

### ۱٫۱ کف قیمت و سقف قیمت چگونه تشخیص داده می‌شوند؟

قیمت‌ها از **open/close همان کندل** خوانده می‌شوند (نه سایه/High/Low)، چون این دو
فیلد همان چیزی هستند که سورس کد از API صرافی فچ می‌کند:

| فیلد | فرمول | منبع |
|---|---|---|
| بدنهٔ بالای کندل (body high) | `max(open, close)` | Binance Spot REST — `GET /api/v3/klines` |
| بدنهٔ پایین کندل (body low) | `min(open, close)` | همان |

- **سقف قیمت:** کندلی که بدنهٔ بالای آن **به‌طور اکید بزرگ‌تر** از بدنهٔ بالای
  `pivot_left` کندل قبل و **بزرگ‌تر یا مساوی** بدنهٔ بالای `pivot_right` کندل بعد باشد.
- **کف قیمت:** آینهٔ همان قانون روی بدنهٔ پایین کندل.
- یک اکسترمم تنها زمانی **تأییدشده** است که `pivot_right` کندل بعدی‌اش **بسته**
  شده باشد. کندل تأییدکننده جداگانه در خروجی ثبت می‌شود (`confirmed_at_index`) تا
  هیچ تصمیمی روی اطلاعات آینده گرفته نشود.
- سایه‌ها (`high`/`low`) فقط برای نمایش و حسابرسی ثبت می‌شوند و **هرگز** لنگر LEG
  نمی‌شوند؛ بنابراین یک سایهٔ تک‌کندلی نمی‌تواند LEG بسازد یا جابه‌جا کند.

### ۱٫۲ شرط «جابجایی بین کف و سقف»

یک حرکت تنها وقتی LEG استراتژی است که **واقعاً بین کف و سقف جابجا شده باشد**:

- صعودی: قیمت بدنهٔ مبدأ، **کمترین** قیمت بدنهٔ کل بازهٔ LEG باشد و قیمت بدنهٔ مقصد،
  **بیشترین** قیمت بدنهٔ کل بازهٔ LEG.
- نزولی: دقیقاً برعکس.

اگر این شرط برقرار نباشد، آن حرکت «شبیه leg» است ولی **LEG استراتژی نیست** و
هرگز مبنای تحلیل قرار نمی‌گیرد.

## ۲. قانون انتخاب (Selection Rule)

1. ابتدا **همهٔ** سقف‌ها و کف‌های قیمت روی کندل‌های موجود تشخیص داده می‌شوند
   (`confirmed_price_extremes`) و **بعد** جست‌وجوی LEG شروع می‌شود.
2. **هیچ محدودیت تعداد کندل وجود ندارد.** عبارت «جست‌وجو در n کندل آخر» حذف شده و
   همهٔ کندل‌های بستهٔ موجود اسکن می‌شوند (`search_scope =
   ALL_AVAILABLE_CLOSED_CANDLES`, `candle_count_limit_removed = true`).
3. جست‌وجو از **تازه‌ترین کندل** شروع و به سمت عقب حرکت می‌کند؛ **اولین** LEG‌ای که
   تعریف بالا را برآورده کند انتخاب می‌شود و بعد از آن **کندل‌های عقب‌تر بررسی
   نمی‌شوند** (`checked_endpoints` این رفتار را قابل حسابرسی می‌کند).
4. برای یک مقصد ثابت، **جدیدترین سقف/کف قیمت تأییدشدهٔ مخالف** ترجیح داده می‌شود
   (اول تازه‌ترین مقصد، بعد تازه‌ترین سقف/کف قیمت مخالف).
5. **AlirezaStrategy فقط همین جدیدترین LEG را می‌خواهد**؛ LEG‌های قدیمی‌تر یا
   حرکت‌هایی که بین سقف و کف جابجا نشده‌اند کاربردی ندارند.
6. **TechnicalView همهٔ LEG‌ها را رسم می‌کند** (هر جا LEG وجود دارد)، ولی
   **در TechnicalView اصلاً فیبوناچی رسم نمی‌شود**.

## ۳. فیبوناچی

- جهت فیبوناچی **الزاماً هم‌جهت با جهت روند HTF** است؛ در غیر این صورت تابع
  `build_leg_fibonacci_chart` با خطای `MUST_MATCH_HTF_AND_LEG` متوقف می‌شود.
- نقطهٔ آغاز و پایان فیبوناچی **دقیقاً از کف و سقف همان LEG** گرفته می‌شود:
  `0%` روی لنگر شروع و `100%` روی لنگر پایان.
- سطوح نمایشی: `0, 23.6, 38.2, 50, 61.8, 78.6, 100`.
- **ناحیهٔ طلایی (Golden Zone):** بین `61.8%` و `78.6%` با مستطیل آبی روشن و
  شفافیت ۵۰٪ روی چارت AlirezaStrategy رسم می‌شود.
- **تأیید نهایی نگرفتن LEG هرگز باعث خروجی ناقص نمی‌شود:** فقط یک هشدار در گوشهٔ
  بالا-سمت-چپ چارت نمایش داده می‌شود.

## ۴. منابع قابل استناد

| # | منبع | چه چیزی از آن گرفته شده |
|---|---|---|
| ۱ | TradingView — *Pine Script v6 Reference, `ta.pivothigh()` / `ta.pivotlow()`* — <https://www.tradingview.com/pine-script-reference/v6/#fun_ta.pivothigh> | قانون pivot با `leftbars`/`rightbars` و تأیید شدن آن با کندل‌های سمت راست؛ همان چیزی که برای «سقف/کف قیمت تأییدشده» استفاده شده است. |
| ۲ | TradingView — *Fibonacci Retracement Drawing Tool* — <https://www.tradingview.com/support/solutions/43000518158-fibonacci-retracement-drawing-tool/> | فیبوناچی بین دو نقطه رسم می‌شود: مبدأ LEG و مقصد LEG (0% روی یک سر و 100% روی سر دیگر). |
| ۳ | Investopedia — *Swing High* / *Swing Low* — <https://www.investopedia.com/terms/s/swinglow.asp> | تعریف سقف/کف سوئینگ به‌عنوان قله/دره‌ای بالاتر/پایین‌تر از کندل‌های اطراف. |
| ۴ | Investopedia — *Zig Zag Indicator* — <https://www.investopedia.com/terms/z/zig_zag_indicator.asp> | مفهوم «پاهای (legs) خطوط مستقیم بین سقف‌ها و کف‌های متوالی»؛ همان تصویری که LEG را تعریف می‌کند. |
| ۵ | Edwards & Magee — *Technical Analysis of Stock Trends* | تعریف روند بر پایهٔ سقف‌ها و کف‌های متوالی (پایهٔ انتخاب جهت از HTF). |
| ۶ | Lo, Mamaysky & Wang (2000) — *Foundations of Technical Analysis*, NBER WP 7613 — <https://www.nber.org/system/files/working_papers/w7613/w7613.pdf> | ضرورت تعریف الگوریتمی، تکرارپذیر و قابل آزمون برای الگوهای تکنیکال. |
| ۷ | Binance Spot REST API — *Market Data Endpoints / Kline* — <https://developers.binance.com/docs/binance-spot-api-docs/rest-api/market-data-endpoints> | منبع open/close کندل‌ها؛ همان مقادیری که لنگرهای LEG از آن‌ها ساخته می‌شوند. |

## ۵. نگاشت تعریف به کد

| مفهوم | تابع / کلید |
|---|---|
| تشخیص سقف/کف قیمت | `alirezastrategy.leg_definition.confirmed_price_extremes` |
| شرط جابجایی بین کف و سقف | `leg_definition.travels_between_floor_and_ceiling` |
| همهٔ LEGها (برای TechnicalView) | `leg_definition.detect_legs(..., newest_first=False)` / `strategy_rules.detect_all_legs` |
| جدیدترین LEG (برای AlirezaStrategy) | `leg_definition.detect_latest_leg` / `strategy_rules.detect_ltf_leg` |
| فیبوناچی هم‌جهت با HTF | `strategy_rules.build_leg_fibonacci_chart` |
| ناحیهٔ طلایی | `strategy_rules.golden_fibonacci_band` / `GOLDEN_FIB_LEVELS = (61.8, 78.6)` |
| پنجرهٔ ۷۰ کندلی چارت | `StrategyRequest.chart_candles = 70` |