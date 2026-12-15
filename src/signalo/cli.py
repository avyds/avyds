from __future__ import annotations

import argparse
import json
from pathlib import Path

from signalo.core.data_pipeline import CandleCrawler, MarketParser, run_stamp
from signalo.core.reporting import save_summary
from signalo.forecast_core import (
    SESSIONS,
    ForecastParams,
    _risk,
    auto_leverage,
    compute_forecast,
    load_candles,
    session_filter,
)

__all__ = [
    "SESSIONS",
    "session_filter",
    "_risk",
    "auto_leverage",
    "run_prediction",
    "main",
]


def run_prediction(
    market="crypto",
    symbol="BTCUSDT",
    timeframe="4h",
    analysis="",
    method="",
    candles=5000,
    session="utc",
    futures=False,
    leverage=1,
    raw_csv=None,
    output_dir=".",
    include_llm=False,
    llm=None,
):
    market = (market or "crypto").lower()
    symbol = symbol or (
        "BTCUSDT"
        if market == "crypto"
        else "EURUSD=X"
        if market == "forex"
        else "SPY"
    )
    timeframe = timeframe or "4h"
    candles = int(candles or 5000)
    raw_csv = raw_csv or None

    output = Path(output_dir)
    output.mkdir(parents=True, exist_ok=True)
    run_id = run_stamp(symbol)

    try:
        leverage_value = float(leverage)
    except (TypeError, ValueError):
        leverage_value = 1.0

    # Opt-in LLM: explicit flag or "llm" token inside --analysis.
    want_llm = bool(include_llm or llm)

    params = ForecastParams(
        market=market,
        symbol=symbol,
        timeframe=timeframe,
        analysis=analysis,
        method=method,
        candles=candles,
        session=session,
        futures=futures,
        leverage=leverage_value,
        news_mode="live",
        news_timeout=12.0,
        include_llm=want_llm,
    )

    crawler = CandleCrawler() if raw_csv is None else None
    df, data_source = load_candles(params, raw_csv=raw_csv, crawler=crawler)

    if raw_csv is None and crawler is not None:
        # session_filter only adds local_hour; dropping it restores the
        # unfiltered crawl without storing a DataFrame in df.attrs.
        raw_df = df.drop(columns=["local_hour"], errors="ignore")
        crawler.save_to_csv(
            raw_df,
            symbol=symbol,
            directory=output,
            kind="raw",
            run_id=run_id,
        )

    window = min(32, max(10, len(df) // 10))
    parser = MarketParser(
        df,
        window=window,
        symbol=symbol,
        run_id=run_id,
    )
    datasets = parser.build_all(output)

    result = compute_forecast(
        df,
        params,
        data_source=data_source,
        run_id=run_id,
        window=window,
    )
    result["datasets"] = {key: str(path) for key, path in datasets.items()}

    txt, js = save_summary(result, output)
    result["summary_txt"] = str(txt)
    result["summary_json"] = str(js)
    return result


def main():
    p=argparse.ArgumentParser(); p.add_argument("--market",default="crypto"); p.add_argument("--symbol",default="BTCUSDT"); p.add_argument("--timeframe",default="4h"); p.add_argument("--analysis",default=""); p.add_argument("--method",default=""); p.add_argument("--candles",type=int,default=5000); p.add_argument("--session",default="utc"); p.add_argument("--futures",action="store_true"); p.add_argument("--raw-csv"); p.add_argument("--output-dir",default="."); p.add_argument("--include-llm",dest="include_llm",action="store_true",help="opt-in advisory LLM block (requires LLM_* env)"); p.add_argument("--llm",dest="llm",action="store_true",help="alias for --include-llm"); args=p.parse_args(); print(json.dumps(run_prediction(**vars(args)),ensure_ascii=False,indent=2,default=str))
if __name__=="__main__": main()
