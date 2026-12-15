"""Market data acquisition and leakage-safe feature datasets.

Supports Binance crypto klines and Yahoo Finance chart data for FX/stocks.
The parser creates exactly three datasets: technical, fundamental and candle.
"""
from __future__ import annotations
import io, time, os, re
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional
import numpy as np
import pandas as pd
import requests
from signalo.core.timeframe_registry import normalize_timeframe, validate_binance_timeframe

BINANCE_URL = "https://api.binance.com/api/v3/klines"
YAHOO_URL = "https://query1.finance.yahoo.com/v8/finance/chart/{symbol}"
# Public UDF endpoints are used as optional Iranian crypto fallbacks.
WALLEX_URL = os.getenv("WALLEX_CANDLE_URL", "https://api.wallex.ir/v1/udf/history")
NOBITEX_URL = os.getenv("NOBITEX_CANDLE_URL", "https://api.nobitex.ir/market/udf/history")


def safe_slug(value):
    return re.sub(r"[^A-Za-z0-9._-]+", "_", str(value or "asset")).strip("_") or "asset"


class MarketDataUnavailable(RuntimeError):
    """Every configured provider for the requested market failed."""


def run_stamp(symbol, now=None):
    now=now or datetime.now(timezone.utc)
    return f"{safe_slug(symbol)}_{now.strftime('%Y%m%d_%H%M%S_%f')[:-3]}Z"


def unique_path(directory, stem, suffix=".csv"):
    directory=Path(directory); directory.mkdir(parents=True,exist_ok=True); candidate=directory/f"{stem}{suffix}"; i=1
    while candidate.exists(): candidate=directory/f"{stem}_{i:02d}{suffix}"; i+=1
    return candidate


def _interval_seconds(interval: str) -> int:
    n, unit = int(interval[:-1]), interval[-1].lower()
    return n * {"m":60, "h":3600, "d":86400, "w":604800}.get(unit, 3600)


def _parse_timestamp(values: pd.Series) -> pd.Series:
    """Parse ISO and Unix timestamps (s/ms/us/ns), including mixed columns."""
    numeric = pd.to_numeric(values, errors="coerce")
    result = pd.Series(pd.NaT, index=values.index, dtype="datetime64[ns, UTC]")
    numeric_mask = numeric.notna()
    if numeric_mask.any():
        magnitude = float(numeric[numeric_mask].abs().median())
        if magnitude >= 1e18:
            unit = "ns"
        elif magnitude >= 1e15:
            unit = "us"
        elif magnitude >= 1e12:
            unit = "ms"
        else:
            unit = "s"
        result.loc[numeric_mask] = pd.to_datetime(numeric[numeric_mask], unit=unit, utc=True, errors="coerce")
    text_mask = ~numeric_mask
    if text_mask.any():
        result.loc[text_mask] = pd.to_datetime(values[text_mask], utc=True, errors="coerce")
    return result


def _normalise_ohlcv(df: pd.DataFrame) -> pd.DataFrame:
    df = df.copy()
    rename = {c: c.lower() for c in df.columns}
    df.rename(columns=rename, inplace=True)
    required = ["open_time","open","high","low","close","volume"]
    for c in required:
        if c not in df.columns:
            raise ValueError(f"Missing required column: {c}")
    for c in ["open","high","low","close","volume"]:
        df[c] = pd.to_numeric(df[c], errors="coerce")
    df["open_time"] = _parse_timestamp(df["open_time"])
    if "close_time" not in df.columns:
        df["close_time"] = df["open_time"] + pd.to_timedelta(_interval_seconds("1h"), unit="s")
    else:
        df["close_time"] = _parse_timestamp(df["close_time"])
    for c in ["quote_volume","num_trades","taker_buy_base_volume","taker_buy_quote_volume"]:
        if c not in df.columns: df[c] = 0.0
        df[c] = pd.to_numeric(df[c], errors="coerce").fillna(0.0)
    return df.dropna(subset=["open_time","open","high","low","close"]).drop_duplicates("open_time").sort_values("open_time").reset_index(drop=True)


class CandleCrawler:
    def __init__(self, timeout: int = 20): self.timeout = timeout

    def get_crypto_klines(self, symbol="BTCUSDT", interval="4h", limit=1000, total_candles=None):
        total = int(total_candles or limit); rows = []; end = None
        while len(rows) < total:
            batch = min(1000, total-len(rows)); p={"symbol":symbol.upper(),"interval":interval,"limit":batch}
            if end is not None: p["endTime"] = end
            r=requests.get(BINANCE_URL, params=p, timeout=self.timeout); r.raise_for_status(); data=r.json()
            if not data: break
            rows = data + rows; end = data[0][0]-1
            if len(data) < batch: break
            time.sleep(0.05)
        cols=["open_time","open","high","low","close","volume","close_time","quote_volume","num_trades","taker_buy_base_volume","taker_buy_quote_volume","ignore"]
        # API returns oldest-to-newest batches; sorting then tail() guarantees the
        # result contains exactly the newest requested candles.
        return _normalise_ohlcv(pd.DataFrame(rows, columns=cols).drop(columns=["ignore"])).tail(total).reset_index(drop=True)

    def get_wallex_klines(self, symbol="BTCUSDT", interval="1h", total_candles=1000):
        now=int(time.time()); resolution={"1m":"1","5m":"5","15m":"15","30m":"30","1h":"60","4h":"240","1d":"D"}.get(interval, "60"); p={"symbol":symbol.upper(),"resolution":resolution,"from":now-_interval_seconds(interval)*int(total_candles*1.2+20),"to":now}
        r=requests.get(WALLEX_URL,params=p,timeout=self.timeout); r.raise_for_status(); data=r.json();
        if str(data.get("s", "ok")).lower() not in {"ok","success"}: raise ValueError(f"Wallex returned status {data.get('s')}")
        ts=data.get("t",[]); return _normalise_ohlcv(pd.DataFrame({"open_time":pd.to_datetime(ts,unit="s",utc=True),"open":data.get("o",[]),"high":data.get("h",[]),"low":data.get("l",[]),"close":data.get("c",[]),"volume":data.get("v",[]) })).tail(int(total_candles)).reset_index(drop=True)

    def get_nobitex_klines(self, symbol="BTCIRT", interval="1h", total_candles=1000):
        now=int(time.time()); resolution={"1m":"1","5m":"5","15m":"15","30m":"30","1h":"60","4h":"240","1d":"D"}.get(interval, "60"); p={"symbol":symbol.upper(),"resolution":resolution,"from":now-_interval_seconds(interval)*int(total_candles*1.2+20),"to":now}
        r=requests.get(NOBITEX_URL,params=p,timeout=self.timeout); r.raise_for_status(); data=r.json();
        if str(data.get("s", "ok")).lower() not in {"ok","success"}: raise ValueError(f"Nobitex returned status {data.get('s')}")
        ts=data.get("t",[]); return _normalise_ohlcv(pd.DataFrame({"open_time":pd.to_datetime(ts,unit="s",utc=True),"open":data.get("o",[]),"high":data.get("h",[]),"low":data.get("l",[]),"close":data.get("c",[]),"volume":data.get("v",[]) })).tail(int(total_candles)).reset_index(drop=True)

    def get_yahoo_klines(self, symbol="EURUSD=X", interval="1h", total_candles=1000):
        seconds = _interval_seconds(interval); end=int(time.time()); start=end-seconds*int(total_candles*1.2+20)
        p={"period1":start,"period2":end,"interval":interval,"events":"history","includeAdjustedClose":"true"}
        r=requests.get(YAHOO_URL.format(symbol=symbol), params=p, headers={"User-Agent":"Mozilla/5.0"}, timeout=self.timeout); r.raise_for_status()
        result=r.json()["chart"]["result"][0]; q=result["indicators"]["quote"][0]; ts=result["timestamp"]
        df=pd.DataFrame({"open_time":pd.to_datetime(ts,unit="s",utc=True), **{k:q.get(k) for k in ["open","high","low","close","volume"]}})
        return _normalise_ohlcv(df).tail(int(total_candles)).reset_index(drop=True)

    def get_klines(self, market="crypto", symbol=None, interval="4h", total_candles=5000):
        if market.lower() in {"crypto","cryptocurrency"}:
            timeframe_info = validate_binance_timeframe(interval)
            if not timeframe_info["valid"]:
                raise ValueError("INVALID_TIMEFRAME")
            interval = normalize_timeframe(interval)
            symbol=symbol or "BTCUSDT"; errors=[]
            for source, loader in (("binance",self.get_crypto_klines),("wallex",self.get_wallex_klines),("nobitex",self.get_nobitex_klines)):
                try:
                    df=loader(symbol,interval,total_candles=total_candles); df.attrs["data_source"]=source; return df
                except Exception as exc: errors.append(f"{source}: {exc}")
            raise MarketDataUnavailable("All crypto candle sources failed; " + " | ".join(errors))
        df=self.get_yahoo_klines(symbol or ("EURUSD=X" if market.lower()=="forex" else "SPY"), interval, total_candles=total_candles); df.attrs["data_source"]="yahoo"; return df

    @staticmethod
    def save_to_csv(df, path=None, symbol="asset", directory=".", kind="raw", run_id=None):
        target=Path(path) if path else unique_path(directory, f"{safe_slug(run_id or run_stamp(symbol))}_{kind}")
        if target.exists(): target=unique_path(target.parent,target.stem,target.suffix)
        target.parent.mkdir(parents=True, exist_ok=True); df.to_csv(target,index=False); return target


class MarketParser:
    def __init__(self, raw_csv_or_df, window=30, symbol="asset", run_id=None): self.raw=raw_csv_or_df; self.window=int(window); self.symbol=symbol; self.run_id=run_id or run_stamp(symbol)
    def load(self): return _normalise_ohlcv(pd.read_csv(self.raw) if isinstance(self.raw,(str,Path)) else self.raw)

    @staticmethod
    def _base_features(df):
        x=df.copy(); o,h,l,c,v=[x[k].astype(float) for k in ["open","high","low","close","volume"]]
        tr=(h-l).replace(0,np.nan); ret=c.pct_change().fillna(0); logret=np.log(c).diff().fillna(0)
        x["return"]=ret; x["log_return"]=logret; x["range_pct"]=(h-l)/o.replace(0,np.nan); x["body_pct"]=(c-o)/o.replace(0,np.nan)
        x["upper_wick"]=(h-np.maximum(o,c))/o.replace(0,np.nan); x["lower_wick"]=(np.minimum(o,c)-l)/o.replace(0,np.nan)
        x["close_position"]=(c-l)/tr; x["buy_volume"]=(v*(1+(c-o)/(h-l).replace(0,np.nan))/2).clip(lower=0)
        x["sell_volume"]=(v-x["buy_volume"]).clip(lower=0); x["money_flow"]=(x["buy_volume"]-x["sell_volume"])/(v+1e-12)
        x["volatility_20"]=logret.rolling(20).std(); x["volume_z"]=(v-v.rolling(20).mean())/(v.rolling(20).std()+1e-12)
        return x.replace([np.inf,-np.inf],np.nan).fillna(0)

    def _windows(self, features, prefix, target="close"):
        df=self._base_features(self.load()); cols=[c for c in features if c in df.columns]; w=self.window; rows=[]
        values=df[cols].to_numpy(float); close=df[target].to_numpy(float)
        for end in range(w, len(df)):
            row={"timestamp":df["open_time"].iloc[end],"ref_close":close[end-1],"target_close":close[end]}
            for j in range(w):
                for col,val in zip(cols,values[end-w+j]): row[f"{prefix}{j+1}_{col}"]=val
            rows.append(row)
        return pd.DataFrame(rows)

    def technical(self, output="output_technical.csv"):
        output=unique_path(Path(output).parent, Path(output).stem, Path(output).suffix or ".csv")
        cols=["open","high","low","close","return","log_return","range_pct","body_pct","upper_wick","lower_wick","close_position","volatility_20","volume_z"]
        out=self._windows(cols,"t_"); out.to_csv(output,index=False); return out

    def fundamental(self, output="output_fundamental.csv"):
        output=unique_path(Path(output).parent, Path(output).stem, Path(output).suffix or ".csv")
        cols=["volume","quote_volume","num_trades","taker_buy_base_volume","taker_buy_quote_volume","buy_volume","sell_volume","money_flow","volume_z","volatility_20","close"]
        df=self._base_features(self.load());
        for c in ["quote_volume","num_trades","taker_buy_base_volume","taker_buy_quote_volume"]:
            if c not in df: df[c]=0.0
        out=self._windows(cols,"f_"); out.to_csv(output,index=False); return out

    def candle_patterns(self, output="candle_patterns.csv"):
        output=unique_path(Path(output).parent, Path(output).stem, Path(output).suffix or ".csv")
        df=self._base_features(self.load()); w=self.window; rows=[]; morph=["body_pct","upper_wick","lower_wick","range_pct","close_position","money_flow"]
        for end in range(w,len(df)):
            seq=df.iloc[end-w:end]; row={"timestamp":df["open_time"].iloc[end],"ref_close":float(df["close"].iloc[end-1]),"target_close":float(df["close"].iloc[end])}
            for j,(_,r) in enumerate(seq.iterrows(),1):
                for k in morph: row[f"v{j}_{k}"]=float(r[k])
            row["pattern_id"]="|".join((np.sign(seq["body_pct"])*1).astype(int).astype(str).tolist())
            rows.append(row)
        out=pd.DataFrame(rows); out.to_csv(output,index=False); return out

    def build_all(self, directory="."):
        d=Path(directory); d.mkdir(parents=True,exist_ok=True); prefix=safe_slug(self.run_id)
        paths={"technical":unique_path(d,f"{prefix}_technical"),"fundamental":unique_path(d,f"{prefix}_fundamental"),"candle":unique_path(d,f"{prefix}_candle_patterns")}
        self.technical(paths["technical"]); self.fundamental(paths["fundamental"]); self.candle_patterns(paths["candle"])
        return {key:str(path) for key,path in paths.items()}

CsvParser=MarketParser
candleCrawler=CandleCrawler
