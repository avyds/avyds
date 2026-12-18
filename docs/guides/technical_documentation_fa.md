# مستند فنی سامانهٔ پیش‌بینی بازار

**نسخه:** 2.0  
**زبان مستند:** فارسی  
**دامنه:** کریپتو، فارکس و سهام  
**نقطهٔ ورود اصلی:** `src/signalo/runners/testfinal.py` (`python -m signalo.runners.testfinal`)  
**رابط خط فرمان:** `src/signalo/cli.py` (`python -m signalo.cli`، تابع `run_prediction`)  
**رابط HTTP:** `src/signalo/app.py` (`POST /predict`)

> این سند، معماری و رفتار نسخهٔ فعلی کد را توضیح می‌دهد. سامانه ابزار تحلیل و پژوهش است و هیچ سفارش معاملاتی ارسال نمی‌کند. پیش‌بینی قیمت قطعی نیست و در بازارهای اهرمی ریسک از دست رفتن سرمایه وجود دارد.

## 1. هدف و محدودهٔ سامانه

سامانه یک pipeline همگام برای دریافت OHLCV، پاک‌سازی و استانداردسازی زمان، تولید سه dataset تحلیلی، استخراج احساسات اخبار، آموزش چند مدل پیش‌بینی و تولید یک خروجی واحد شامل قیمت هدف و پارامترهای ریسک است. کاربر می‌تواند بازار، نماد، تایم‌فریم، تعداد کندل، جلسهٔ زمانی، نوع تحلیل و روش مدل را انتخاب کند.

در حالت پیش‌فرض، بازار `crypto`، نماد `BTCUSDT`، تایم‌فریم `4h`، تعداد 5000 کندل، همهٔ چهار تحلیل و هر دو روش `ml` و `dl` فعال هستند. اگر نوع تحلیل یا روش مشخص نشود، سامانه همهٔ گزینه‌های مربوط را اجرا می‌کند.

| ورودی | مقدار نمونه | کاربرد |
|---|---|---|
| `market` | `crypto`, `forex`, `stock` | انتخاب منبع و رفتار دریافت داده |
| `symbol` | `BTCUSDT`, `EURUSD=X`, `SPY` | دارایی هدف |
| `timeframe` | `4h`, `1h`, `1d` | تفکیک زمانی کندل |
| `analysis` | `technical,fundamental,candle,indicator` | شاخه‌های تحلیلی |
| `method` | `ml,dl` | مدل آماری/یادگیری ماشین یا شبکهٔ عصبی |
| `candles` | `5000` | عمق تاریخ مورد استفاده |
| `session` | `new_york`, `tokyo`, `london`, `utc` | برچسب‌گذاری زمان محلی بازار |
| `futures` | `true/false` | فعال‌سازی اطلاعات leverage در خروجی |
| `leverage` | `1..100` | اهرم نمایشی خروجی futures |

## 2. معماری منطقی سامانه

معماری فعلی از چند لایهٔ مستقل تشکیل شده است، اما اجرای آن در یک process انجام می‌شود و پایگاه داده یا صف پیام دائمی ندارد.

```mermaid
flowchart LR
    U[کاربر یا Backend] --> E[runners/testfinal.py / cli.py]
    E --> A[data_pipeline.py\nCandleCrawler]
    A --> C1[Binance REST\nCrypto Klines]
    A --> C2[Yahoo Chart API\nForex / Stock]
    A --> N[newsSentiments.py]
    N --> R1[RSS دارایی]
    N --> R2[RSS بازار و اقتصاد]
    N --> R3[RSS ژئوپلیتیک]
    A --> P[MarketParser]
    P --> T[output_technical.csv]
    P --> F[output_fundamental.csv]
    P --> K[output_candle_patterns.csv]
    E --> I[indi.py\nIndicators + Channels]
    E --> M[models.py\nForecastEngine]
    M --> ML[HistGradientBoosting\nML]
    M --> DL[MLPRegressor\nDL neural backend]
    I --> ML
    I --> DL
    N --> X[News composite score]
    ML --> G[Aggregation + Quality Gate]
    DL --> G
    X --> G
    G --> Q[Target + Confidence + Risk]
    Q --> O[JSON / Console output]
    E --> H[app.py\nFastAPI]
    H --> O
```

### 2.1 اجزای اصلی

| ماژول | مسئولیت | ورودی اصلی | خروجی اصلی |
|---|---|---|---|
| `data_pipeline.py` | دریافت، نرمال‌سازی و تولید dataset | بازار، نماد، تایم‌فریم، تعداد | DataFrame استاندارد و سه CSV |
| `newsSentiments.py` | دریافت خبر و امتیازدهی sentiment | نماد و بازار | امتیاز دارایی، بازار، اقتصاد و ژئوپلیتیک |
| `indi.py` | ساخت اندیکاتورها و channel | OHLCV | featureهای EMA/MACD/RSI/ATR/OBV و پیش‌بینی indicator |
| `models.py` | آموزش و ارزیابی شاخه‌های مدل | دادهٔ خام و featureها | prediction و متریک‌های تست |
| `src/signalo/cli.py` | orchestration و تجمیع (`run_prediction`) | پارامترهای کاربر | گزارش JSON نهایی |
| `src/signalo/app.py` | API HTTP | JSON درخواست | JSON پاسخ پیش‌بینی |
| `src/signalo/runners/testfinal.py` | entry point اجرای کامل یا انتخابی (واگذار به `cli.run_prediction`) | CLI | خروجی کنسول/JSON |

## 3. DFD سطح صفر؛ نمودار زمینه

در سطح زمینه، سامانه با چهار موجودیت بیرونی تعامل دارد: کاربر/Backend، سرویس دادهٔ بازار، فیدهای اخبار و سرویس‌گیرندهٔ API.

```mermaid
flowchart TB
    User[کاربر / Backend] -->|پارامترهای پیش‌بینی| System((سامانهٔ پیش‌بینی بازار))
    Market[Binance یا Yahoo Finance] -->|OHLCV خام| System
    News[RSS دارایی، اقتصاد، بازار، جنگ] -->|عنوان و خلاصهٔ خبر| System
    System -->|قیمت هدف، متریک تست، confidence، TP/SL، R:R| User
    System -->|درخواست HTTP و پاسخ JSON| APIClient[کلاینت FastAPI]
    APIClient -->|POST /predict| System
```

## 4. DFD سطح یک؛ گردش دادهٔ داخلی

```mermaid
flowchart LR
    P0((1. دریافت پارامتر)) --> D1[(Config در حافظه)]
    D1 --> P1((2. دریافت OHLCV))
    P1 --> D2[(Raw DataFrame / raw_market.csv)]
    D2 --> P2((3. نرمال‌سازی UTC و پاک‌سازی))
    P2 --> P3((4. Feature Engineering))
    P3 --> D3[(Technical CSV)]
    P3 --> D4[(Fundamental CSV)]
    P3 --> D5[(Candle Pattern CSV)]
    P3 --> P4((5. محاسبه اندیکاتورها))
    P4 --> D6[(Indicator Features)]
    P0 --> P5((6. دریافت اخبار))
    P5 --> D7[(News Records)]
    D7 --> P6((7. امتیازدهی sentiment))
    P6 --> D8[(News Composite Score)]
    D3 --> P7((8. مدل Technical))
    D4 --> P8((9. مدل Fundamental))
    D5 --> P9((10. مدل Candle + Similarity))
    D6 --> P10((11. مدل Indicator))
    D8 --> P11((12. News Context))
    P7 --> P12((13. ارزیابی زمانی))
    P8 --> P12
    P9 --> P12
    P10 --> P12
    P12 --> P13((14. Quality Gate و Ensemble))
    P11 --> P13
    P13 --> P14((15. مدیریت ریسک))
    P14 --> O[JSON نهایی]
```

## 5. UML مؤلفه‌ای

```mermaid
flowchart TB
    subgraph Interface[لایهٔ رابط]
      TF[runners/testfinal.py]
      CLI[cli.py]
      API[app.py / FastAPI]
    end
    subgraph Services[لایهٔ سرویس]
      Crawler[CandleCrawler]
      Parser[MarketParser]
      News[MarketNewsAnalyzer]
      Indi[IndicatorPredictor]
      Engine[ForecastEngine]
    end
    subgraph Models[لایهٔ مدل]
      HGB[HistGradientBoostingRegressor]
      MLP[MLPRegressor + RobustScaler]
    end
    subgraph External[منابع بیرونی]
      Binance[Binance REST]
      Yahoo[Yahoo Chart REST]
      RSS[RSS Feeds]
    end
    TF --> CLI
    API --> CLI
    CLI --> Crawler
    CLI --> Parser
    CLI --> News
    CLI --> Indi
    CLI --> Engine
    Crawler --> Binance
    Crawler --> Yahoo
    News --> RSS
    Engine --> HGB
    Engine --> MLP
    Parser --> Engine
    Indi --> Engine
```

## 6. UML کلاس‌ها و قرارداد متدها

```mermaid
classDiagram
    class CandleCrawler {
      +timeout: int
      +get_crypto_klines(symbol, interval, total_candles)
      +get_yahoo_klines(symbol, interval, total_candles)
      +get_klines(market, symbol, interval, total_candles)
      +save_to_csv(df, path)
    }
    class MarketParser {
      +raw
      +window: int
      +load()
      +technical(output)
      +fundamental(output)
      +candle_patterns(output)
      +build_all(directory)
    }
    class MarketNewsAnalyzer {
      +fetch_news(asset, market, limit_per_feed)
      +full_analysis(asset, market, limit_per_feed)
      +market_mood(asset, market)
      +score(asset, market)
    }
    class IndicatorPredictor {
      +window: int
      +predict(raw, method)
    }
    class ForecastEngine {
      +raw_csv
      +window: int
      +technical(method)
      +fundamental(method)
      +candle_pattern(method)
      +all(methods, analyses)
    }
    class FastAPIApp {
      +GET /health
      +POST /predict
    }
    CandleCrawler --> MarketParser : supplies OHLCV
    MarketParser --> ForecastEngine : feature datasets
    MarketNewsAnalyzer --> ForecastEngine : news context
    IndicatorPredictor --> ForecastEngine : indicator prediction
    FastAPIApp --> ForecastEngine : invokes orchestration
```

## 7. ترتیب عملکرد از ابتدا تا انتها

### مرحلهٔ اول: دریافت ورودی

`src/signalo/runners/testfinal.py` یا `src/signalo/cli.py` پارامترها را دریافت می‌کند (testfinal به `run_prediction` در cli.py واگذار می‌کند). مقادیر خالی با defaults جایگزین می‌شوند. رشتهٔ تحلیل با کاما جدا شده و به فهرستی از `technical`، `fundamental`، `candle` و `indicator` تبدیل می‌شود. رشتهٔ روش نیز به `ml` و `dl` تبدیل می‌شود.

### مرحلهٔ دوم: دریافت دادهٔ بازار

برای کریپتو، `CandleCrawler.get_crypto_klines` به Binance متصل می‌شود و در batchهای حداکثر 1000تایی، تعداد درخواست‌شده را تکمیل می‌کند. برای فارکس و سهام، `get_yahoo_klines` از Yahoo Chart استفاده می‌کند. داده‌ها به ستون‌های استاندارد `open_time`, `open`, `high`, `low`, `close`, `volume` و ستون‌های حجمی تکمیلی تبدیل می‌شوند.

### مرحلهٔ سوم: پاک‌سازی و زمان

زمان‌ها UTC می‌شوند، ردیف‌های ناقص حذف، timestampهای تکراری deduplicate و داده بر اساس زمان مرتب می‌شود. `session` زمان محلی را به‌عنوان `local_hour` اضافه می‌کند تا مدل بتواند تفاوت ساعت‌های نیویورک، توکیو، لندن، کالیفرنیا یا UTC را در featureها مشاهده کند.

### مرحلهٔ چهارم: ساخت سه CSV

`MarketParser` روی پنجرهٔ لغزان اجرا می‌شود. هر ردیف خروجی، پنجره‌ای از گذشته و `target_close` کندل بعدی است. در نتیجه target در زمان آینده قرار دارد و split زمانی بعدی می‌تواند بدون shuffle انجام شود.

| فایل | محتوای اصلی |
|---|---|
| `output_technical.csv` | OHLC، بازده، log-return، دامنه، بدنه، سایه‌ها، close-position، نوسان و volume-z |
| `output_fundamental.csv` | حجم، quote volume، تعداد معاملات، taker volume، buy/sell volume، money flow، نوسان و close |
| `output_candle_patterns.csv` | body/wick/range/close-position/money-flow برای هر کندل، `pattern_id`، `ref_close` و `target_close` |

### مرحلهٔ پنجم: تحلیل خبر

`MarketNewsAnalyzer` فیدهای خبری مربوط به دارایی را همراه با فیدهای عمومی کریپتو، اقتصاد کلان، بانک‌های مرکزی و اخبار جهان دریافت می‌کند. هر خبر به یکی از scopeهای `asset`، `macro` یا `geopolitical` تعلق می‌گیرد. امتیاز کلمات مثبت و منفی به یک score محدودشده در بازهٔ تقریبی `-1` تا `+1` تبدیل می‌شود. score دارایی و score بازار با وزن‌های 55/45 ترکیب می‌شوند. اگر فیدها در دسترس نباشند، score خنثی و تعداد خبر صفر برگردانده می‌شود.

### مرحلهٔ ششم: استخراج اندیکاتورها

`indi.py` EMA12، EMA26، MACD و signal، RSI14، Bollinger Bands و width، ATR14، Stochastic، OBV، buy/sell volume، money flow، channel high/low/position، بازده، volatility و trend strength را محاسبه می‌کند. دو مسیر پیش‌بینی indicator وجود دارد: `HistGradientBoostingRegressor` برای ML و `MLPRegressor` با `RobustScaler` برای DL.

### مرحلهٔ هفتم: آموزش و ارزیابی مدل‌ها

`ForecastEngine` سه feature view می‌سازد. view تکنیکال تمام featureهای عددی اندیکاتوری را شامل می‌شود؛ view فاندامنتال بر حجم و جریان پول تمرکز دارد؛ view الگو فقط مورفولوژی کندل و money flow را وارد می‌کند. برای هر view، `window` کندل گذشته به‌صورت sequence feature ساخته و close کندل فعلی target می‌شود.

داده‌ها به‌صورت زمانی به 80 درصد train و 20 درصد test تقسیم می‌شوند. هیچ shuffle انجام نمی‌شود. ML از `HistGradientBoostingRegressor` با regularization استفاده می‌کند. DL در این نسخه یک شبکهٔ عصبی چندلایهٔ سبک با hidden layerهای 96 و 48، نرمال‌سازی robust و early stopping است؛ این انتخاب به‌منظور کاهش زمان اجرا و وابستگی‌های سنگین انجام شده است.

### مرحلهٔ هشتم: الگو و شباهت تاریخی

در شاخهٔ candle، sequence فعلی با تمام پنجره‌های تاریخی مقایسه و نزدیک‌ترین پنج پنجره انتخاب می‌شود. برای هر همسایه فاصله، target تاریخی و جهت تاریخی گزارش می‌شود. `pattern_similarity` از معکوس فاصلهٔ متوسط ساخته می‌شود. این بخش مکمل مدل رگرسیون است و ادعا نمی‌کند که یک نام سنتی مانند Head-and-Shoulders را به‌صورت قطعی تشخیص داده است.

### مرحلهٔ نهم: Quality Gate و تجمیع

برای هر مدل متریک‌های `r2`، `mae`، `rmse` و `direction_accuracy` تولید می‌شود. مدل زمانی `passed` است که دقت جهت حداقل 50 درصد و RMSE نسبی کمتر از 8 درصد باشد. فقط نتایج معتبر برای target نهایی استفاده می‌شوند؛ اگر نتیجهٔ معتبر وجود نداشته باشد، target با اثر محدود sentiment نسبت به قیمت فعلی تخمین زده می‌شود.

### مرحلهٔ دهم: خروجی ریسک

target نهایی از میانهٔ پیش‌بینی‌های معتبر مدل‌ها و اصلاح بسیار محدود news score ساخته می‌شود. اگر حرکت کمتر از 0.1 درصد باشد، operation برابر `stayout` می‌شود. برای حالت‌های جهت‌دار، entry، stop loss، سه take-profit، confidence و R:R ساخته می‌شوند. فاصلهٔ stop طوری محدود می‌شود که در حالت قابل معامله، R:R ترجیحاً حداقل 2:1 باشد. `leverage` فقط وقتی `futures=true` است در خروجی معتبر است.

## 8. قرارداد API

### `GET /health`

```json
{"status":"ok"}
```

### `POST /predict`

```json
{
  "market": "crypto",
  "symbol": "BTCUSDT",
  "timeframe": "4h",
  "analysis": "technical,fundamental,candle,indicator",
  "method": "ml,dl",
  "candles": 5000,
  "session": "new_york",
  "futures": false,
  "raw_csv": null,
  "output_dir": "data/outputs/predict"
}
```

خروجی شامل `market`، `symbol`، `timeframe`، تعداد کندل دریافت‌شده، `news`، دیکشنری `models`، جدول `test_accuracy`، قیمت فعلی و target و شیء `risk` است.

مسیرهای `raw_csv` و `output_dir` در مرز API محدود می‌شوند (#11): `raw_csv` فقط زیر `data/samples` یا `data/outputs` و `output_dir` فقط زیر `data/outputs` (با دنبال‌کردن symlink)؛ مسیر بیرون از این ریشه‌ها با HTTP 422 رد می‌شود و پیش‌فرض `output_dir` برابر `data/outputs/predict` است.

کران ورودی‌های عددی/لیستی در همه اپ‌های legacy یکدست شد (#15) و مقدار بیرون از کران با HTTP 422 رد می‌شود (مقادیر پیش‌فرض قبلی بدون تغییرند):

| ورودی | کران |
|---|---|
| `candles` در `/predict` و `/combined/analyze` | ۱۰۰ تا ۲۰۰۰۰ |
| `candle_count` در APIهای `alirezastrategy` و `market_predictor` | ۱ تا ۲۰۰۰۰ |
| `max_rows` در `/fasttest/run` | ۱ تا ۲۰۰۰۰ |
| `simulations` در `/fasttest/run` | ۰ تا ۱۰۰۰۰ |
| `candles` و `model_predictions` در `/api/v2/trading/analyze` | حداکثر ۲۰۰۰۰ عضو در هر لیست |
| `analysis_candles` در پروفایل scheduler | ۸۰ تا ۲۰۰۰۰ (با `ValueError` رد می‌شود) |
| `chart_candles` در پروفایل scheduler | ۱۵ تا ۳۰۰ |
| `interval_minutes` در پروفایل scheduler | ۱ تا ۵۲۵۶۰۰ |
| `target_signals` در پروفایل scheduler | ۰ تا ۱۰۰۰۰ |
| `universe.limit` در پروفایل scheduler | ۰ تا ۱۰۰۰۰ (روی جهان ثابت ۱۵۰ نمادی بریده می‌شود) |
| مجموع jobهای یک پروفایل | حداکثر ۵۰۰۰ |
| مجموع اجرای timeframe در یک پروفایل | حداکثر ۱۰۰۰۰ |

پروفایل‌های scheduler (#52) هنگام ساخت اعتبارسنجی می‌شوند و هر خطای پیکربندی با `ValueError` و نام پروفایل گزارش می‌شود (نه `KeyError` خام): `name` اجباری و یکتا است، `model` هر job و هر مدل باید در `MODEL_TIMEFRAMES` باشد و فیلدهای بدشکل (نوع اشتباه `schedule`/`symbols`/`universe`/`jobs`/`models`/`timeframes`/`output_dir`، `enabled` غیربولین و `universe.source` غیر از `fixed`) رد می‌شوند. سقف ۵۰۰۰ job و ۱۰۰۰۰ اجرای timeframe از انفجار یک پروفایل اشتباه جلوگیری می‌کند؛ پروفایل پیش‌فرض `full_scalp_scan` با ۱۵۰ نماد × ۶ مدل = ۹۰۰ job و ۱۸۰۰ اجرا زیر این سقف‌ها می‌ماند (و با `target_signals` زودتر هم متوقف می‌شود). `output_dir` مطلق همان‌طور استفاده می‌شود؛ مسیر نسبی نسبت به `base_dir` حل می‌شود که پیش‌فرض آن `OUTPUTS_DIR` (`data/outputs`) است و اگر `output_dir` حذف شود مقدار پیش‌فرض `data/outputs/cycle_runs` است (هرگز کنار `profiles.json` در درخت سورس نوشته نمی‌شود). ماژول legacy_runner فقط در اولین استفاده بارگذاری می‌شود، پس `import signalo.scheduler` آن را اجرا یا در `sys.modules` ثبت نمی‌کند، و در `run_forever` خطای یک پروفایل فقط با `logging.exception` ثبت شده و بقیه پروفایل‌ها ادامه می‌دهند؛ وضعیت زمان‌بندی با index نگهداری می‌شود تا نام‌های تکراری روی هم نیفتند.

ادعاهای سلامت/اطمینان ساختگی در مسیر legacy حذف شدند (#17): در `GET /api/v2/trading/health` چون مدل پایداری بارگذاری نمی‌شود (پیش‌بینی‌ها به‌ازای هر درخواست ارسال می‌شوند) و ورودی ریسک پرتفوی وجود ندارد، `model_status` و `risk_status` برابر `UNKNOWN` هستند (`UNAVAILABLE` فقط وقتی assistant ساخته نشود)؛ کلیدهای پاسخ بدون تغییرند و فقط مقدارها اصلاح شده‌اند. در `TradingAssistant.analyze` مؤلفه‌های `mtf` و `historical` که محاسبه نمی‌شوند `None` هستند (موتور اطمینان `None` را حذف و وزن‌ها را نرمال می‌کند، نه ۰٫۵ ثابت) و `risk_status` تا وقتی `RiskGuard.check` عملاً صدا زده نشود `UNKNOWN` می‌ماند، پس موتور سیگنال با دلیل `RISK_GUARD` معامله را مسدود می‌کند (پیش‌فرض `decide` نیز `UNKNOWN` است، نه `PASS`). در `fasttest_final` نیز `validation_summary` از ردیف‌های واقعی اجرا محاسبه می‌شود (هزینه، فولدهای walk-forward، Monte Carlo و پایداری پارامتر فقط با شواهد موجود در ردیف‌ها `PASS` می‌گیرند) و بررسی‌هایی که این ماژول انجام نمی‌دهد (`look_ahead`، `data_leakage`، `regime`) صادقانه `UNKNOWN` هستند؛ فیلد افزودهٔ `walk_forward_folds` در هر ردیف تعداد فولدهای اجراشده را ثبت می‌کند.

در مسیر مالی legacy (#20) اطمینان و تازگی دادهٔ ساختگی حذف و کران تخصیص enforced شد: مؤلفه‌های `confidence` از وضعیت واقعی snapshotها و ورودی کاربر می‌آیند (`data_quality` نسبت ورودی‌های `known` است و چون snapshotهای فعلی پیکربندی نشده و همه `unknown` هستند برابر ۰ می‌شود؛ مؤلفه‌های محاسبه‌نشده مانند `source_agreement` و `historical_stability` مقدار `None` دارند و مانند موتور اطمینان intelligence حذف و وزن‌ها روی مؤلفه‌های اندازه‌گیری‌شده نرمال می‌شوند، پس ورودی کاملاً `unknown` حالت `conservative` دارد نه `standard`)؛ تابع `unknown()` مقدار `retrieved_at=None` و `stale=True` برمی‌گرداند؛ درصد تخصیص هر دارایی ابتدا به کران پروفایل ریسک (`max_crypto_pct`/`max_single_asset_pct`) clip و سپس renormalise می‌شود تا مجموع برابر ۱۰۰٪ و هر درصد ≤ کران بماند (و `validation` نیز نقض کران را خطا می‌دهد)؛ `FinanceInput.__post_init__` مقدار `safety_buffer_pct` خارج از [۰,۱]، افق منفی، مبالغ منفی (`budget` و…​)، `debt_interest_rate` منفی و نرخ‌های `exchange_rates` نامعتبر (≤۰) را با `ValueError` نام‌برده رد می‌کند — تابع `currency.convert` در برابر نرخ صفر/منفی/نامعتبر (مستقیم یا معکوس) به‌جای `ZeroDivisionError` وضعیت `unknown` برمی‌گرداند؛ در APIهای `/management/analyze` و `/combined/analyze` ورودی نامعتبر یا `validation.passed=false` با HTTP 422 رد می‌شود و پاسخ موفق بدون تغییر است.

قرارداد خطای اپ‌های legacy (#37): پاسخ خطا به کلاینت کوتاه و امن است و هرگز متن خام استثنا (`str(exc)`) که ممکن است مسیر مطلق یا بخشی از traceback را آشکار کند برگردانده نمی‌شود. خطاهای 4xx ورودی نامعتبر پیام ثابت یا فیلدمحورِ امن دارند (برای مسیر نامعتبر: `path is outside the allowed directory` بدون تکرار مسیر ورودی) و خطاهای پیش‌بینی‌نشده با `internal error` پاسخ داده می‌شوند؛ بدنهٔ 422 خود pydantic بدون تغییر می‌ماند. استثنای کامل همراه traceback و زمینهٔ درخواست فقط سمت سرور با `logging.exception` ثبت می‌شود. در jobهای scan، `traceback` در فیلد غیرعمومی می‌ماند و خروجی عمومی `public()` هیچ `traceback` یا `output_dir` مطلقی ندارد (مسیر نسبی یا نام پاک‌شده). routerهای `app.py` بدون `try/except` وارد می‌شوند تا شکست import در startup آشکارا متوقف شود، نه اینکه API ناقص بالا بیاید. در `/combined/analyze` نیز ورودی بازار پیش از نوشتن فایل‌های مالی اعتبارسنجی می‌شود تا درخواست نامعتبر (مثلاً `candles` نامعتبر) هیچ فایل مالی به جا نگذارد.

## 9. ساختار خروجی مدل

| فیلد | معنا |
|---|---|
| `prediction` | close پیش‌بینی‌شده توسط مدل |
| `current` | آخرین close موجود |
| `r2` | ضریب تعیین روی بخش test زمانی |
| `mae` | میانگین قدرمطلق خطا |
| `rmse` | ریشهٔ میانگین مربع خطا |
| `direction_accuracy` | درصد تشخیص درست جهت نسبت به close مرجع |
| `passed` | عبور یا عدم عبور از quality gate |
| `similar_patterns` | نزدیک‌ترین نمونه‌های تاریخی در شاخهٔ candle |
| `pattern_similarity` | امتیاز نسبی شباهت توالی فعلی |

## 10. ملاحظات فنی و محدودیت‌ها

این نسخه stateless است؛ مدل‌ها در هر اجرای prediction دوباره آموزش می‌بینند و artifact دائمی مانند joblib یا فایل وزن مدل ذخیره نمی‌شود. برای محیط production بهتر است training و inference از هم جدا شوند، مدل‌ها version شوند و متریک‌ها در یک پایگاه داده ذخیره شوند.

منابع RSS ممکن است در زمان اجرا rate-limit، تغییر ساختار یا قطعی داشته باشند. در این حالت سامانه fail-open عمل می‌کند و sentiment خنثی می‌شود. برای کاربرد production باید cache، retry با backoff، ثبت منبع و timestamp، و یک منبع خبری دارای قرارداد SLA اضافه شود.

`session` در نسخهٔ فعلی ساعت محلی را به feature داده اضافه می‌کند و به‌تنهایی تقویم کامل ساعات باز و بستهٔ هر بورس یا تعطیلات رسمی را اعمال نمی‌کند. برای بورس‌های واقعی باید calendar رسمی exchange و timezone معتبر همان بازار اضافه شود.

R² منفی یا دقت جهت نزدیک به 50 درصد به معنی وجود edge قابل اتکا نیست. متریک‌ها فقط بر اساس holdout زمانی همین dataset هستند و تضمین عملکرد آینده، سود یا قابلیت استفادهٔ مستقیم برای execution نیستند.

## 11. روش اجرا و تست

```bash
pip install -r requirements-dev.txt
pip install -e .
python -m signalo.runners.testfinal --raw-csv data/samples/crypto_data.csv --candles 500 --output-dir ./run
python -m signalo.cli --market crypto --symbol BTCUSDT --timeframe 4h --analysis technical,fundamental,candle,indicator --method ml,dl --candles 5000
uvicorn signalo.app:app --host 127.0.0.1 --port 8000
```

برای اجرای آفلاین، `--raw-csv` بدهید. برای دریافت آنلاین، آن را حذف کنید. API legacy به‌طور پیش‌فرض احراز هویت ندارد؛ فقط روی loopback (`127.0.0.1`) اجرا شود. از #3 احراز هویت اختیاری توکنی هم هست: اگر `SIGNALO_API_TOKEN` ست باشد، همه مسیرها به‌جز `/health` هدر `Authorization: Bearer <token>` یا `X-API-Token: <token>` می‌خواهند (در غیر این صورت 401 عمومی `{"detail":"unauthorized"}`)؛ بدون آن رفتار قبلی حفظ می‌شود و هشدار startup دربارهٔ نبود احراز هویت لاگ می‌شود. پیش‌فرض `--output-dir` در CLI/testfinal برابر `.` (پوشه جاری) است، پس مثل مثال بالا مسیر خروجی را صریح بدهید؛ پیش‌فرض `POST /predict` برابر `data/outputs/predict` است (بخش ۸). تست smoke موجود در `tests/test_smoke.py` تولید سه CSV، import شدن FastAPI و پاسخ `POST /predict` را کنترل می‌کند.

## 12. مبنای علمی انتخاب روش

طراحی شاخهٔ الگو از ایدهٔ کدگذاری مورفولوژی کندل، استخراج الگوی ترتیبی و مقایسهٔ شباهت توالی الهام گرفته است [1]. ترکیب جداگانهٔ sentiment با featureهای تکنیکال نیز با پژوهشی که اثر افزودن sentiment به مدل‌های مبتنی بر شاخص‌های تکنیکال را بررسی کرده، هم‌راستا است [2]. این منابع برای طراحی pipeline استفاده شده‌اند و نتایج آن‌ها به معنی تضمین عملکرد روی BTC، فارکس یا سهام نیست.

## References

[1]: https://www.sciencedirect.com/science/article/pii/S0957417422009071 "A stock time series forecasting approach incorporating candlestick patterns and sequence similarity"
[2]: https://www.nature.com/articles/s41598-024-61106-2 "Deep-learning-based stock market prediction incorporating ESG sentiment and technical indicators"
