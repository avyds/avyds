"""Interactive end-to-end runner with unique artifacts and English terminal output."""
from __future__ import annotations
import json
from pathlib import Path
from signalo.core.data_pipeline import CandleCrawler, MarketParser, run_stamp
from signalo.core.newsSentiments import MarketNewsAnalyzer
from signalo.core.models import ForecastEngine, accepted_predictions
from signalo.core.indi import IndicatorPredictor
from signalo.cli import session_filter, _risk, auto_leverage
from signalo.core.reporting import save_summary


def ask(label, default):
    value=input(f"{label} [{default}]: ").strip()
    return value or str(default)


def ask_int(label, default, minimum=100):
    while True:
        try:
            value=int(ask(label, default))
            if value < minimum: raise ValueError
            return value
        except ValueError:
            print(f"Invalid value. Enter an integer >= {minimum}.")


def section(title):
    print("\n" + "="*78 + f"\n{title}\n" + "="*78)


def run_interactive():
    section("FASTTEST | ONLINE END-TO-END MARKET FORECAST")
    market=ask("Market (crypto/forex/stock)","crypto").lower()
    symbol=ask("Symbol", "BTCUSDT" if market=="crypto" else "EURUSD=X" if market=="forex" else "SPY")
    timeframe=ask("Timeframe (e.g. 1h, 4h, 1d)","4h")
    candles=ask_int("Number of candles",5000)
    session=ask("Session (utc/new_york/tokyo/london/california)","utc")
    futures=ask("Futures? (y/n)","n").lower() in {"y","yes","1"}
    out=Path(ask("Output directory", "fasttest_output")); out.mkdir(parents=True,exist_ok=True); run_id=run_stamp(symbol)

    section("STEP 1/7 | FETCH MARKET CANDLES")
    crawler=CandleCrawler(); df=crawler.get_klines(market,symbol,timeframe,candles); source=df.attrs.get("data_source","unknown"); df=session_filter(df,session)
    raw_path=crawler.save_to_csv(df,symbol=symbol,directory=out,kind="raw",run_id=run_id)
    print(f"Source: {source}\nRows: {len(df):,}\nRange: {df.open_time.iloc[0]} -> {df.open_time.iloc[-1]}\nRaw file: {raw_path}")

    section("STEP 2/7 | PARSE INTO THREE UNIQUE CSV FILES")
    window=min(32,max(10,len(df)//10)); datasets=MarketParser(df,window=window,symbol=symbol,run_id=run_id).build_all(out)
    for name,path in datasets.items(): print(f"{name:12} -> {path}")

    section("STEP 3/7 | CHECK ASSET AND BROAD-MARKET NEWS")
    news=MarketNewsAnalyzer().score(symbol,market); news_score=.55*news.get("asset_score",0)+.45*news.get("market_score",0)
    print(f"Asset news: {news.get('asset_news',0)} | Total news: {news.get('total_news',0)} | Asset score: {news.get('asset_score',0):+.4f} | Market score: {news.get('market_score',0):+.4f} | Overall: {news.get('overall','neutral')} | Confidence: {news.get('confidence',0):.1f}%")

    section("STEP 4/7 | INDICATORS AND PRICE CHANNEL")
    engine=ForecastEngine(df,window=window); indicator_results=IndicatorPredictor(window).predict(df,"both")
    for method,res in indicator_results.items(): print(f"{method.upper()} indicator: prediction={res['prediction']:.8f} | direction_accuracy={res['direction_accuracy']:.2%} | passed={res['passed']} | channel={res['channel']}")

    section("STEP 5/7 | RUN 8 MODELS: 4 ANALYSES x 2 METHODS")
    results={}
    for method in ("ml","dl"):
        for analysis in ("technical","fundamental","candle_pattern","indicator"):
            key=f"{method}_{analysis}"
            try:
                result=indicator_results[method] if analysis=="indicator" else getattr(engine,analysis)(method); results[key]=result
                print(f"{key:24} prediction={result['prediction']:.8f} | direction_accuracy={result.get('direction_accuracy',0):.2%} | passed={result.get('passed',False)}")
            except Exception as exc: results[key]={"error":str(exc),"passed":False}; print(f"{key:24} ERROR: {exc}")

    section("STEP 6/7 | STRICT QUALITY GATE AND RISK")
    accepted=accepted_predictions(results); valid=list(accepted.values()); current=float(df.close.iloc[-1])
    target=(sum(float(r["prediction"]) for r in valid)/len(valid) if valid else current*(1+news_score*.01))*(1+news_score*.003); preliminary=_risk(current,target,df,False,1); leverage_result=auto_leverage(df,news,accepted,preliminary["operation"],preliminary["risk_reward"],futures); risk=_risk(current,target,df,futures,leverage_result["applied_leverage"] if futures else 1)
    print(f"Accepted and included: {len(accepted)}/{len(results)} -> {', '.join(accepted) or 'none'}")
    print(f"Rejected and excluded: {len(results)-len(accepted)} -> {', '.join(k for k in results if k not in accepted) or 'none'}")
    print(f"Current={current:.8f} | Target={target:.8f} | Operation={risk['operation']} | Confidence={risk['confidence_pct']:.2f}% | R:R={risk['risk_reward']}")
    print(f"Automatic leverage recommendation: {leverage_result['recommended_leverage']}x | Applied: {leverage_result['applied_leverage']}x | Risk level: {leverage_result['risk_level']} | Reasons: {', '.join(leverage_result['reasons'])}")

    section("STEP 7/7 | USER SUMMARY")
    result={"run_id":run_id,"market":market,"symbol":symbol,"timeframe":timeframe,"session":session,"data_source":source,"candles":len(df),"news":news,"models":results,"accepted_models":list(accepted),"rejected_models":[k for k in results if k not in accepted],"current_price":current,"target_price":target,"risk":risk,"leverage_analysis":leverage_result,"datasets":{k:str(v) for k,v in datasets.items()},"quality_gate":{"policy":"only explicit passed=true and finite predictions are included","used_models":len(accepted),"total_models":len(results)}}
    txt,js=save_summary(result,out); print(f"TXT summary: {txt}\nJSON summary: {js}"); print(json.dumps(result,ensure_ascii=False,indent=2,default=str)); return result

if __name__=="__main__": run_interactive()
