#!/usr/bin/env python3
"""Personal full-run orchestrator for the crypto strategy packages.

The runner deliberately keeps the universe and timeframe policy in this file so
an analyst can reproduce a scan without silently changing the asset universe.
It calls the existing strategy modules; it does not place orders.

Examples:
  python "personal full run/run.py" --model scalp_vwap_pullback
  python "personal full run/run.py" --model technicalview_ai --limit 3
  python "personal full run/run.py" --model alirezastrategy --top 10
  python "personal full run/run.py" --list-models
"""
from __future__ import annotations

from signalo.paths import OUTPUTS_DIR, REPO_ROOT

import argparse
import csv
import json
import math
import re
import sys
import tempfile
import time
import traceback
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable

ROOT = REPO_ROOT
from signalo.core.chart_artifacts import resolve_png_chart
from signalo.core.strategy_catalog import model_timeframes as _catalog_model_timeframes

# Fixed, reproducible Binance USDT universe. This is intentionally not fetched
# at runtime: changing market rankings must never change a saved scan implicitly.
# The order is a liquidity/market-cap snapshot, not an investment recommendation.
TOP_150_USDT = [
    "BTCUSDT", "ETHUSDT", "BNBUSDT", "SOLUSDT", "XRPUSDT", "DOGEUSDT", "ADAUSDT", "AVAXUSDT",
    "TRXUSDT", "LINKUSDT", "DOTUSDT", "MATICUSDT", "TONUSDT", "SHIBUSDT", "LTCUSDT", "BCHUSDT",
    "NEARUSDT", "UNIUSDT", "LEOUSDT", "ICPUSDT", "DAIUSDT", "ETCUSDT", "XMRUSDT", "APTUSDT",
    "XLMUSDT", "OKBUSDT", "CROUSDT", "ATOMUSDT", "FILUSDT", "HBARUSDT", "ARB USDT".replace(" ", ""),
    "MKRUSDT", "OPUSDT", "VETUSDT", "INJUSDT", "AAVEUSDT", "GRTUSDT", "ALGOUSDT", "QNTUSDT",
    "SANDUSDT", "MANAUSDT", "EGLDUSDT", "THETAUSDT", "FTMUSDT", "AXSUSDT", "EOSUSDT", "SNXUSDT",
    "FLOWUSDT", "XTZUSDT", "IMXUSDT", "RUNEUSDT", "NEOUSDT", "KCSUSDT", "MNTUSDT", "KLAYUSDT",
    "CHZUSDT", "CRVUSDT", "LDOUSDT", "MKRUSDT", "COMPUSDT", "CAKEUSDT", "1INCHUSDT", "DYDXUSDT",
    "RAYUSDT", "JASMYUSDT", "WLDUSDT", "TIAUSDT", "SEIUSDT", "SUIUSDT", "PEPEUSDT", "FLOKIUSDT",
    "BONKUSDT", "ORDIUSDT", "BOMEUSDT", "JUPUSDT", "WIFUSDT", "ENAUSDT", "PENDLEUSDT", "ONDOUSDT",
    "PYTHUSDT", "STRKUSDT", "NOTUSDT", "IOUSDT", "ZKUSDT", "ZROUSDT", "EIGENUSDT", "TAOUSDT",
    "KASUSDT", "RPLUSDT", "CFXUSDT", "ARUSDT", "ENSUSDT", "SUSHIUSDT", "YFIUSDT", "1INCHUSDT",
    "HYPEUSDT", "WUSDT", "JTOUSDT", "GMTUSDT", "APEUSDT", "ZECUSDT", "CAKEUSDT", "LUNCUSDT",
    # Continuation of the same popularity/liquidity ordering.
    "POLUSDT", "KAVAUSDT", "MINAUSDT", "ROSEUSDT", "IOTAUSDT", "KSMUSDT", "DASHUSDT", "WOOUSDT",
    "BLURUSDT", "MASKUSDT", "LPTUSDT", "HOTUSDT", "CELOUSDT", "1INCHUSDT", "ANKRUSDT", "TWTUSDT",
    "BATUSDT", "ZILUSDT", "ENSUSDT", "GALUSDT", "API3USDT", "ACHUSDT", "SKLUSDT", "AUDIOUSDT",
    "LQTYUSDT", "MAGICUSDT", "SSVUSDT", "IDUSDT", "SFPUSDT", "HIGHUSDT", "STXUSDT", "MAVUSDT",
    "FETUSDT", "RENDERUSDT", "AGIXUSDT", "OCEANUSDT", "GALAUSDT", "ILVUSDT", "YGGUSDT", "GMTUSDT",
    "ALTUSDT", "PORTALUSDT", "AEVOUSDT", "MANTAUSDT", "DYMUSDT", "PIXELUSDT", "SAGAUSDT", "OMNIUSDT",
    "COREUSDT", "BEAMXUSDT", "TNSRUSDT", "REZUSDT", "BBUSDT", "LISTAUSDT", "SCRUSDT", "HMSTRUSDT",
    "CATIUSDT", "MORPHOUSDT", "MOVEUSDT", "MEUSDT", "VANAUSDT", "BERAUSDT", "KAITOUSDT", "NILUSDT",
]
TOP_150_USDT = list(dict.fromkeys(TOP_150_USDT))[:150]

MODEL_TIMEFRAMES: dict[str, tuple[str, ...]] = _catalog_model_timeframes()


def _jsonable(value: Any) -> Any:
    if isinstance(value, dict):
        return {str(k): _jsonable(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [_jsonable(v) for v in value]
    try:
        import numpy as np
        if isinstance(value, np.generic):
            return value.item()
    except Exception:
        pass
    if isinstance(value, Path):
        return str(value)
    if isinstance(value, float) and not math.isfinite(value):
        return None
    return value


def _slug(text: str) -> str:
    return re.sub(r"[^A-Za-z0-9_.-]+", "_", str(text)).strip("_") or "item"


def _first_number(value: Any) -> float | None:
    try:
        number = float(value)
        return number if math.isfinite(number) else None
    except (TypeError, ValueError):
        return None


def _deep_get(obj: Any, names: set[str]) -> list[Any]:
    found: list[Any] = []
    if isinstance(obj, dict):
        for key, value in obj.items():
            if str(key).lower() in names:
                found.append(value)
            found.extend(_deep_get(value, names))
    elif isinstance(obj, list):
        for value in obj:
            found.extend(_deep_get(value, names))
    return found


def score_result(report: dict[str, Any]) -> tuple[float, str]:
    direction = str(next(iter(_deep_get(report, {"direction", "signal", "decision"})), "")).upper()
    status_values = [str(x).upper() for x in _deep_get(report, {"status", "setup_state", "classification", "signal_status"})]
    confidence = max([x for x in (_first_number(v) for v in _deep_get(report, {"confidence", "score", "strength"})) if x is not None] or [0.0])
    rr = max([x for x in (_first_number(v) for v in _deep_get(report, {"rr", "risk_reward", "rr1", "risk_reward_ratio"})) if x is not None] or [0.0])
    # Do not infer actionability from incidental nested words such as VALID in
    # an execution flag. Pending/preparation reports are not trade setups.
    blocked_statuses = ("NO_SIGNAL", "MISSED_ENTRY", "INVALID", "EXPIRED", "ERROR", "PENDING_ENTRY", "PREPARATION", "OBSERVATION")
    blocked = any(any(token in status for token in blocked_statuses) for status in status_values)
    actionable_statuses = {"ACTIONABLE", "READY", "VALIDATED", "BUY", "SELL", "LONG", "SHORT"}
    actionable = not blocked and any(status in actionable_statuses for status in status_values)
    manual = report.get("manual_signal") if isinstance(report.get("manual_signal"), dict) else None
    if manual is not None and manual.get("is_actionable") is False:
        actionable = False
    has_trade_direction = any(word in direction for word in ("LONG", "SHORT", "BUY", "SELL", "UP", "DOWN"))
    score = (50.0 if actionable else 0.0) + (20.0 if has_trade_direction else 0.0)
    score += min(max(confidence, 0.0), 1.0) * 20.0
    score += min(max(rr, 0.0), 5.0) * 2.0
    native = _native_actionable_fields(report)
    if (native.get("is_actionable") and native.get("direction") in {"LONG", "SHORT"}
            and all(native.get(key) is not None and float(native[key]) > 0
                    for key in ("entry", "tp", "sl", "ror"))):
        # Native strategy output is authoritative when it contains a complete
        # actionable setup, even if its status text is ``WAITING`` or its
        # actionability flag is nested under manual_signal.
        score = max(score, 70.0 + min(max(float(native["ror"]), 0.0), 5.0) * 2.0)
        return round(score, 6), "ACTIONABLE"
    return round(score, 6), "ACTIONABLE" if actionable else "OBSERVATION"


def _native_actionable_fields(report: dict[str, Any]) -> dict[str, Any]:
    """Return normalized native fields that are sufficient for a real trade setup.

    Some strategy packages expose their actionability only inside ``manual_signal``
    or a nested signal object.  The old ranker looked only at status text and could
    therefore label a valid scalp setup as OBSERVATION.  This helper is deliberately
    conservative: it accepts only an explicit actionable flag, a LONG/SHORT
    direction, and complete positive entry/TP/SL/ROR values.  It never derives a
    level from the current price or from a percentage.
    """
    fields = signal_fields(report)
    status = str(fields.get("status") or "").upper().replace(" ", "_")
    blocked = {"NO_SIGNAL", "MISSED_ENTRY", "INVALID", "EXPIRED", "ERROR", "BLOCKED"}
    if status in blocked or not fields.get("is_actionable"):
        return fields
    if fields.get("direction") not in {"LONG", "SHORT"}:
        return fields
    if any(fields.get(key) is None or float(fields[key]) <= 0 for key in ("entry", "tp", "sl", "ror")):
        return fields
    return fields


def _signal_dict(report: dict[str, Any]) -> dict[str, Any]:
    """Read the existing TradeSignal payload without inventing prices."""
    candidates = [report]
    if isinstance(report.get("signal"), dict):
        candidates.insert(0, report["signal"])
    for item in candidates:
        if any(key in item for key in ("entry_price", "entry_reference", "entries", "orders",
                                       "stop_loss", "take_profit", "targets", "risk_reward_ratio", "rr1")):
            return item
    return {}


def _positive_price(value: Any) -> float | None:
    """Extract the first positive price from a scalar, order, or level list."""
    if isinstance(value, dict):
        for key in ("price", "entry_price", "value"):
            if key in value:
                price = _positive_price(value[key])
                if price is not None:
                    return price
        return None
    if isinstance(value, (list, tuple)):
        for item in value:
            price = _positive_price(item)
            if price is not None:
                return price
        return None
    number = _first_number(value)
    return number if number is not None and number > 0 else None


def signal_fields(report: dict[str, Any]) -> dict[str, Any]:
    signal = _signal_dict(report)
    manual = report.get("manual_signal") if isinstance(report.get("manual_signal"), dict) else {}
    # Keep the native nested payloads in precedence order.  Several scalp
    # adapters put the complete trade plan under manual_signal; omitting it
    # silently erased valid Entry/TP/SL/ROR values before Fast Finder saw them.
    sources = [signal, manual, report]
    status = str(signal.get("status") or report.get("status") or report.get("setup_state") or "").upper()
    direction = str(signal.get("direction") or manual.get("direction") or report.get("direction")
                    or report.get("movement_direction") or "").upper()
    entry = next((_positive_price(source.get(key)) for source in sources
                  for key in ("entry_price", "entry_reference", "average_entry", "entry")
                  if _positive_price(source.get(key)) is not None), None)
    entry_orders = (report.get("orders") or report.get("entries") or report.get("entry_orders")
                    or signal.get("orders") or signal.get("entries") or [])
    if entry is None:
        entry = _positive_price(entry_orders)
    tp = next((_positive_price(source.get(key)) for source in sources
               for key in ("take_profit", "tp", "target", "target_price")
               if _positive_price(source.get(key)) is not None), None)
    if tp is None:
        tp = next((_positive_price(source.get("targets")) for source in sources
                   if _positive_price(source.get("targets")) is not None), None)
    sl = next((_positive_price(source.get(key)) for source in sources
               for key in ("stop_loss", "sl")
               if _positive_price(source.get(key)) is not None), None)
    ror = next((_first_number(source.get(key)) for source in sources
                for key in ("risk_reward_ratio", "rr", "rr1")
                if _first_number(source.get(key)) is not None), None)
    raw_signal = signal.get("signal") or report.get("signal") or direction
    if isinstance(raw_signal, dict):
        raw_signal = raw_signal.get("signal") or raw_signal.get("direction") or direction
    setup_state = str(report.get("setup_state") or "").upper()
    target_status = ("AVAILABLE" if tp is not None else
                     "DEFERRED_UNTIL_FILL" if setup_state == "VALIDATED" and entry_orders else "MISSING")
    return {
        "signal": str(raw_signal).upper(),
        "status": status,
        "direction": direction,
        "entry": entry,
        "tp": tp,
        "sl": sl,
        "ror": ror,
        "signal_price": signal.get("signal_price"),
        "manual_signal_type": manual.get("classification") or signal.get("manual_signal_type"),
        "is_actionable": bool(manual.get("is_actionable", signal.get("is_actionable", False))),
        "setup_state": setup_state,
        "entry_orders": entry_orders,
        "target_status": target_status,
    }


def is_valid_scalp_signal(report: dict[str, Any]) -> bool:
    fields = signal_fields(report)
    return (
        fields["status"] not in {"NO_SIGNAL", "MISSED_ENTRY", "INVALID", "EXPIRED"}
        and fields["is_actionable"]
        and fields["direction"] in {"LONG", "SHORT"}
        and fields["entry"] is not None
        and fields["tp"] is not None
        and fields["sl"] is not None
        and fields["ror"] is not None
    )


def _run_technicalview(model: str, symbol: str, timeframe: str, out: Path, candles: int, chart: int,
                       save_chart: bool = True) -> dict[str, Any]:
    """Run TechnicalView (full or simple) through the shared engine.

    The removed ``technicalviewsimple`` packages are represented as catalog
    presets: the same analysis engine with a compact chart profile and no ML.
    """
    module = __import__("signalo.strategies.technicalview.chart",
                        fromlist=["TechnicalViewRequest", "run_technical_view"])
    TechnicalViewRequest = module.TechnicalViewRequest
    run_technical_view = module.run_technical_view
    use_ml = model in {"technicalview_ai", "technicalviewsimple_ai"}
    simple = model.startswith("technicalviewsimple_")
    request = TechnicalViewRequest(
        symbol=symbol,
        timeframe=timeframe,
        analysis_candles=candles,
        chart_candles=min(max(15, int(chart)), 50) if simple else min(max(15, int(chart)), 300),
        output_dir=str(out),
        use_ml=use_ml,
        save_chart=save_chart,
        save_report=save_chart,
        simple_chart=simple,
    )
    result = run_technical_view(request)
    structure_direction = str(result.get("analysis_direction") or "").upper()
    direction = "LONG" if structure_direction == "BULLISH" else "SHORT" if structure_direction == "BEARISH" else "NO TRADE"
    result.setdefault("direction", direction)
    result.setdefault("status", "READY" if direction != "NO TRADE" else "NO TRADE")
    result["model"] = model
    result["ai_prediction_enabled"] = use_ml
    result["chart_profile"] = "simple" if simple else "full"
    return result


def _run_candlepattern(model: str, symbol: str, timeframe: str, out: Path, candles: int, chart: int,
                       save_chart: bool = True) -> dict[str, Any]:
    pipeline = __import__("signalo.strategies.candlepattern.pipeline",
                          fromlist=["run_candlepattern"])
    fast = model == "candlepattern_no_ml"
    analysis_candles = min(int(candles), 40) if fast else int(candles)
    result = pipeline.run_candlepattern(
        symbol=symbol,
        timeframe=timeframe,
        analysis_candles=analysis_candles,
        chart_candles=min(max(15, int(chart)), 300) if not fast else min(max(15, int(chart)), 40),
        market="crypto",
        output_dir=str(out),
        render=save_chart,
        use_ml=not fast,
        fast=fast,
        write_outputs=save_chart,
    )
    summary = result.get("signal_summary") or {}
    consensus = str(summary.get("consensus_direction") or "none").lower()
    direction = "LONG" if consensus == "bullish" else "SHORT" if consensus == "bearish" else "NO TRADE"
    result.setdefault("direction", direction)
    result.setdefault("status", "READY" if direction != "NO TRADE" else "NO TRADE")
    result["model"] = model
    result["ai_prediction_enabled"] = not fast
    return result


def _run_scalp(model: str, symbol: str, timeframe: str, out: Path, candles: int, chart: int,
               save_chart: bool = True) -> dict[str, Any]:
    relaxed = model.startswith("scalprelaxed_")
    strategy = model.split("_", 1)[1] if not relaxed else model[len("scalprelaxed_"):]
    module = __import__(f"signalo.strategies.scalp.{strategy}.strategy", fromlist=["run_strategy"])
    data_access = __import__("signalo.strategies.scalp.common.data_access",
                             fromlist=["fetch_scalp_ohlcv"])
    df = data_access.fetch_scalp_ohlcv(symbol, timeframe, candles, source="binance")
    source = str(df.attrs.get("data_source", "binance"))
    out = Path(out).resolve()
    out.mkdir(parents=True, exist_ok=True)
    kwargs = dict(df=df, symbol=symbol, timeframe=timeframe, analysis_candles=candles,
                  chart_candles=chart, data_source=source, write_chart=save_chart,
                  write_csv=save_chart, write_json=save_chart,
                  preset="relaxed" if relaxed else "strict")
    try:
        result = module.run_strategy(**kwargs, output_dir=str(out))
    except FileNotFoundError as exc:
        failed_path = str(getattr(exc, "filename", ""))
        if not failed_path.lower().endswith((".json", ".csv", ".png")):
            raise
        fallback = Path(tempfile.gettempdir()) / "personal_full_run" / _slug(model) / _slug(symbol) / _slug(timeframe)
        fallback.mkdir(parents=True, exist_ok=True)
        result = module.run_strategy(**kwargs, output_dir=str(fallback))
        result["output_path_fallback"] = True
        result["output_path_warning"] = f"Primary output path failed: {failed_path}"
    result["model"] = model
    result["preset"] = "relaxed" if relaxed else "strict"
    return result


def _run_alireza(model: str, symbol: str, timeframe: str, out: Path, candles: int, chart: int,
                 save_chart: bool = True) -> dict[str, Any]:
    module = __import__("signalo.strategies.alirezastrategy.core",
                        fromlist=["StrategyRequest", "StrategyService"])
    preset = {
        "alirezastrategy": "body",
        "alirezastrategy_shadow": "shadow",
        "alirezastrategy_relaxed": "relaxed",
    }[model]
    htf = {"4h": "12h", "12h": "1d", "1d": "1w"}.get(timeframe, "1d")
    request = module.StrategyRequest(
        symbol=symbol,
        timeframe=timeframe,
        higher_timeframe=htf,
        candle_count=candles,
        chart_candles=max(15, min(chart, 300)),
        use_ml=False,
        use_news=False,
        save_data=save_chart,
        save_chart=save_chart,
        output_dir=str(out),
        run_id=f"{_slug(symbol)}_{timeframe}_{_slug(model)}",
        preset=preset,
    )
    result = module.StrategyService().analyze(request)
    result["model"] = model
    result["preset"] = preset
    return result


def run_one(model: str, symbol: str, timeframe: str, out: Path, candles: int, chart: int,
            save_chart: bool = True) -> dict[str, Any]:
    started = time.perf_counter()
    try:
        if model.startswith(("technicalview_", "technicalviewsimple_")):
            report = _run_technicalview(model, symbol, timeframe, out, candles, chart, save_chart)
        elif model.startswith("candlepattern"):
            report = _run_candlepattern(model, symbol, timeframe, out, candles, chart, save_chart)
        elif model.startswith("scalp"):
            report = _run_scalp(model, symbol, timeframe, out, candles, chart, save_chart)
        elif model.startswith("alirezastrategy"):
            report = _run_alireza(model, symbol, timeframe, out, candles, chart, save_chart)
        else:
            raise ValueError(f"Unknown model: {model}")
        score, rank_label = score_result(report)
        fields = signal_fields(report)
        chart_path = _find_path(report, {"chart_path", "chart"})
        chart_status = ("available" if resolve_png_chart(chart_path, out)
                        else "missing" if save_chart else "deferred")
        return {"symbol": symbol, "timeframe": timeframe, "model": model, "ok": True,
                "score": score, "rank_label": rank_label,
                "signal": fields["signal"], "direction": fields["direction"], "status": fields["status"],
                "entry": fields["entry"], "tp": fields["tp"], "sl": fields["sl"], "ror": fields["ror"],
                "setup_state": fields["setup_state"], "entry_orders": fields["entry_orders"],
                "target_status": fields["target_status"],
                "signal_contract": ("VALIDATED_LIMIT_ENTRY_AND_STOP; TARGET_DEFERRED_UNTIL_FILL"
                                     if model.startswith("alirezastrategy") and fields["setup_state"] == "VALIDATED"
                                     else "STRATEGY_NATIVE"),
                "manual_signal_type": fields["manual_signal_type"],
                "valid_scalp_signal": is_valid_scalp_signal(report),
                "chart_path": chart_path, "chart_status": chart_status,
                "csv_path": _find_path(report, {"csv_path", "candles_csv", "patterns_csv"}),
                "report_path": _find_path(report, {"report_path", "report_json", "patterns_json", "metadata_path", "json_path"}),
                "duration_seconds": round(time.perf_counter() - started, 3), "report": report}
    except Exception as exc:
        return {"symbol": symbol, "timeframe": timeframe, "model": model, "ok": False,
                "score": -1.0, "rank_label": "ERROR", "direction": "", "status": "ERROR",
                "signal": "", "entry": None, "tp": None, "sl": None, "ror": None,
                "manual_signal_type": "", "valid_scalp_signal": False,
                "chart_path": "", "chart_status": "error", "csv_path": "", "report_path": "",
                "duration_seconds": round(time.perf_counter() - started, 3),
                "error": f"{type(exc).__name__}: {exc}",
                "traceback": traceback.format_exc(limit=4)}


def _find_path(report: dict[str, Any], names: set[str]) -> str:
    values = _deep_get(report, {x.lower() for x in names})
    for value in values:
        if isinstance(value, str) and (value.endswith((".png", ".csv", ".json")) or "/" in value or "\\" in value):
            return value
    return ""


def _write_csv(path: Path, rows: list[dict[str, Any]]) -> None:
    fields = ["rank", "symbol", "timeframe", "model", "ok", "score", "rank_label", "signal", "direction", "status",
              "entry", "tp", "sl", "ror", "manual_signal_type", "valid_scalp_signal",
              "chart_path", "chart_status", "csv_path", "report_path", "duration_seconds", "error"]
    with path.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=fields, extrasaction="ignore")
        writer.writeheader()
        for rank, row in enumerate(rows, 1):
            writer.writerow({"rank": rank, **{key: row.get(key, "") for key in fields if key != "rank"}})


def consolidate_symbol_signals(rows: list[dict[str, Any]], timeframes: list[str]) -> dict[str, Any] | None:
    """Apply the requested higher-timeframe precedence without inventing levels."""
    valid = [row for row in rows if row.get("ok") and row.get("valid_scalp_signal")]
    if not valid:
        return None
    rank = {tf: index for index, tf in enumerate(timeframes)}
    valid.sort(key=lambda row: rank.get(row.get("timeframe", ""), -1), reverse=True)
    higher = valid[0]
    same_direction = [row for row in valid if row.get("direction") == higher.get("direction")]
    opposing = [row for row in valid if row.get("direction") != higher.get("direction")]
    if opposing:
        chosen = dict(higher)
        chosen["multi_timeframe_decision"] = "HIGHER_TIMEFRAME_PRECEDENCE"
        chosen["rejected_lower_timeframe"] = [{"timeframe": row.get("timeframe"), "direction": row.get("direction")} for row in opposing]
        return chosen
    chosen = max(same_direction, key=lambda row: _first_number(row.get("ror")) or -1.0)
    chosen = dict(chosen)
    chosen["multi_timeframe_decision"] = "SAME_DIRECTION_MAX_ROR"
    chosen["validated_timeframes"] = [row.get("timeframe") for row in same_direction]
    return chosen


def _choose_model_interactively() -> str:
    names = list(MODEL_TIMEFRAMES)
    print("\nPersonal Full Run - model selection")
    for index, name in enumerate(names, 1):
        print(f"  {index:2d}. {name} ({', '.join(MODEL_TIMEFRAMES[name])})")
    print("\nPress Enter for technicalview_no_ai, or enter the model number/name.")
    try:
        answer = input("Model: ").strip()
    except (EOFError, KeyboardInterrupt):
        print("\nNo interactive input received; using technicalview_no_ai.")
        return "technicalview_no_ai"
    if not answer:
        return "technicalview_no_ai"
    if answer.isdigit() and 1 <= int(answer) <= len(names):
        return names[int(answer) - 1]
    if answer in MODEL_TIMEFRAMES:
        return answer
    print(f"Unknown model '{answer}'; using technicalview_no_ai.")
    return "technicalview_no_ai"


def _validate_host_project(model: str) -> None:
    if not model.startswith("scalp"):
        return
    try:
        import signalo.core.data_pipeline  # noqa: F401
        import signalo.core.timeframe_registry  # noqa: F401
    except ImportError as exc:
        raise SystemExit(f"Scalp cannot start because required core modules are not importable: {exc}") from exc


def main() -> int:
    parser = argparse.ArgumentParser(description="Run one existing crypto model over the fixed 150-symbol universe.")
    parser.add_argument("--model", choices=sorted(MODEL_TIMEFRAMES), help="Model/strategy to scan")
    parser.add_argument("--timeframes", help="Comma-separated override; defaults come from the selected model")
    parser.add_argument("--symbols", help="Comma-separated symbol override; default is fixed TOP_150_USDT")
    parser.add_argument("--limit", type=int, default=150, help="Number of symbols from the fixed list (default: 150)")
    parser.add_argument("--analysis-candles", type=int, default=500, help="Candles analyzed per symbol/timeframe")
    parser.add_argument("--chart-candles", type=int, default=70, help="Candles displayed in each chart")
    parser.add_argument("--top", type=int, default=10, help="Number of ranked signals to copy to top_10_signals.csv")
    parser.add_argument("--target-signals", type=int, default=10, help="Stop Scalp scan after this many valid multi-timeframe signals")
    parser.add_argument("--output-dir", default=None, help="Output root; default: personal full run/runs/<timestamp>")
    parser.add_argument("--stop-on-error", action="store_true", help="Stop after first failed item")
    parser.add_argument("--list-models", action="store_true", help="Print available models and timeframes")
    args = parser.parse_args()
    if args.list_models:
        for name, tfs in MODEL_TIMEFRAMES.items():
            print(f"{name}: {', '.join(tfs)}")
        return 0
    if not args.model:
        if sys.stdin.isatty():
            args.model = _choose_model_interactively()
        else:
            args.model = "technicalview_no_ai"
            args.limit = 1
            print("No --model supplied in non-interactive mode; running a one-symbol technicalview_no_ai smoke scan. Use --model for a full scan.")
    _validate_host_project(args.model)
    if args.analysis_candles < 80:
        parser.error("--analysis-candles must be at least 80 for TechnicalView/NewPredictor")
    if args.limit < 1 or args.limit > len(TOP_150_USDT):
        parser.error(f"--limit must be between 1 and {len(TOP_150_USDT)}")
    symbols = [x.strip().upper() for x in args.symbols.split(",") if x.strip()] if args.symbols else TOP_150_USDT[:args.limit]
    timeframes = [x.strip() for x in args.timeframes.split(",") if x.strip()] if args.timeframes else list(MODEL_TIMEFRAMES[args.model])
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    root = Path(args.output_dir) if args.output_dir else OUTPUTS_DIR / "personal_full_run" / "runs" / f"{_slug(args.model)}_{stamp}"
    root.mkdir(parents=True, exist_ok=True)
    manifest = {"model": args.model, "symbols": symbols, "timeframes": timeframes, "analysis_candles": args.analysis_candles,
                "chart_candles": args.chart_candles, "started_at_utc": datetime.now(timezone.utc).isoformat(),
                "universe_policy": "fixed TOP_150_USDT in personal full run/run.py; not fetched dynamically"}
    (root / "manifest.json").write_text(json.dumps(_jsonable(manifest), indent=2, ensure_ascii=False), encoding="utf-8")
    rows: list[dict[str, Any]] = []
    accepted: list[dict[str, Any]] = []
    total = len(symbols) * len(timeframes)
    completed = 0
    for symbol in symbols:
        symbol_rows: list[dict[str, Any]] = []
        for timeframe in timeframes:
            completed += 1
            item_dir = root / _slug(args.model) / _slug(symbol) / _slug(timeframe)
            item_dir.mkdir(parents=True, exist_ok=True)
            print(f"[{completed}/{total}] {args.model} {symbol} {timeframe}", flush=True)
            row = run_one(args.model, symbol, timeframe, item_dir, args.analysis_candles, args.chart_candles)
            report = row.pop("report", None)
            if report is not None:
                (item_dir / "result.json").write_text(json.dumps(_jsonable(report), indent=2, ensure_ascii=False), encoding="utf-8")
            rows.append(row)
            symbol_rows.append(row)
            if not row["ok"]:
                print(f"  ERROR: {row.get('error')}", file=sys.stderr, flush=True)
                if args.stop_on_error:
                    break
        if args.model.startswith("scalp"):
            consolidated = consolidate_symbol_signals(symbol_rows, timeframes)
            if consolidated is not None:
                consolidated["accepted_rank"] = len(accepted) + 1
                accepted.append(consolidated)
                print(
                    f"  ACCEPTED {consolidated['symbol']} {consolidated['timeframe']} "
                    f"{consolidated['direction']} entry={consolidated['entry']} "
                    f"tp={consolidated['tp']} sl={consolidated['sl']} ror={consolidated['ror']}",
                    flush=True,
                )
                if len(accepted) >= args.target_signals:
                    print(f"Target reached: {len(accepted)} valid Scalp signals; stopping early.", flush=True)
                    break
        if args.stop_on_error and rows and not rows[-1]["ok"]:
            break
    ranked = sorted(accepted if args.model.startswith("scalp") else (row for row in rows if row["ok"]),
                    key=lambda x: x.get("score", -1), reverse=True)
    top = ranked[:max(1, args.top)]
    _write_csv(root / "all_results.csv", sorted(rows, key=lambda x: x.get("score", -1), reverse=True))
    _write_csv(root / "top_10_signals.csv", top)
    (root / "top_10_signals.json").write_text(json.dumps(_jsonable(top), indent=2, ensure_ascii=False), encoding="utf-8")
    manifest.update({"finished_at_utc": datetime.now(timezone.utc).isoformat(), "items_attempted": len(rows),
                     "successful_items": sum(1 for row in rows if row["ok"]), "failed_items": sum(1 for row in rows if not row["ok"]),
                     "accepted_signals": len(accepted),
                     "top_results": [{k: row.get(k, "") for k in ("symbol", "timeframe", "model", "score", "rank_label", "signal", "direction", "status", "entry", "tp", "sl", "ror", "chart_path", "csv_path", "report_path")} for row in top]})
    (root / "manifest.json").write_text(json.dumps(_jsonable(manifest), indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"\nCompleted: {manifest['successful_items']}/{manifest['items_attempted']}")
    print(f"Top signals: {root / 'top_10_signals.csv'}")
    print(f"All results: {root / 'all_results.csv'}")
    return 0 if manifest["successful_items"] else 2


if __name__ == "__main__":
    raise SystemExit(main())
