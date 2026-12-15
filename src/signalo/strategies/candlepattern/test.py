from __future__ import annotations
import argparse,sys
from pathlib import Path
from signalo.strategies.candlepattern.pipeline import run_candlepattern

def _prompt(label,default):
    try: value=input(f"{label} [{default}]: ").strip()
    except EOFError: value=""
    return value or str(default)

def main():
    p=argparse.ArgumentParser(description="Detect candlestick/chart patterns with the existing market pipeline")
    p.add_argument("--symbol"); p.add_argument("--timeframe"); p.add_argument("--analysis-candles",type=int); p.add_argument("--chart-candles",type=int); p.add_argument("--market",default="crypto"); p.add_argument("--output-dir")
    a=p.parse_args(); interactive=not any((a.symbol,a.timeframe,a.analysis_candles is not None,a.chart_candles is not None))
    if interactive:
        print("=== CandlePattern Analyzer ===\n")
        symbol=_prompt("Asset symbol","BTCUSDT"); timeframe=_prompt("Timeframe","15m"); analysis=int(_prompt("Analysis candles","1000")); chart=int(_prompt("Chart candles","40")); market=_prompt("Market (crypto/forex/stock)",a.market); output=_prompt("Output directory","results/candlepattern")
    else:
        symbol=a.symbol or "BTCUSDT"; timeframe=a.timeframe or "15m"; analysis=a.analysis_candles if a.analysis_candles is not None else 1000; chart=a.chart_candles if a.chart_candles is not None else 40; market=a.market; output=a.output_dir
    try:
        print("\nFetching market data...")
        print("Validating closed candles...")
        print("Detecting patterns...")
        print("Running NewPredictor...")
        result=run_candlepattern(symbol,timeframe,analysis,chart,market,output)
        print("Rendering chart and saving PNG, JSON and CSV...")
        print(f"\nResults saved to: {result['run_dir']}")
        print(f"Patterns detected: {result['pattern_count']}")
        print(f"AI prediction status: {result['newpredictor'].get('status')}")
        for key in ("chart_path","patterns_json","patterns_csv","metadata_path"): print(f"{key}: {result.get(key)}")
        if result['newpredictor'].get('error'): print("NewPredictor unavailable: "+result['newpredictor']['error'])
        return 0
    except Exception as exc:
        print(f"CandlePattern failed: {type(exc).__name__}: {exc}",file=sys.stderr); return 1
if __name__=="__main__": raise SystemExit(main())
