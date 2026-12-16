"""Fast market-ranked signal discovery built on Personal Full Run strategies.

This service only reads market/candle data and analyzes strategies. It never
places trades or sends orders.
"""
from __future__ import annotations

import csv
import json
import logging
import math
import threading
import time
import traceback
import uuid
from concurrent.futures import Future, ThreadPoolExecutor
from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Protocol

import requests
from signalo.core.chart_artifacts import resolve_png_chart
from signalo.core.errors import ClientInputError
from signalo.core.public import public_path, sanitize_public

from signalo.paths import OUTPUTS_DIR, REPO_ROOT
ROOT = REPO_ROOT
LOG = logging.getLogger(__name__)
BINANCE_TICKER_24H_URL = "https://api.binance.com/api/v3/ticker/24hr"
DEFAULT_SIGNAL_TARGET = 3
MAX_SIGNAL_TARGET = 3


class TickerProvider(Protocol):
    def fetch_24h_tickers(self) -> list[dict[str, Any]]: ...


class BinanceTickerProvider:
    """Fetch the public Binance Spot 24-hour ticker array."""

    def __init__(self, timeout: float = 15.0, session: Any = None, base_url: str | None = None):
        self.timeout = float(timeout)
        self.session = session or requests
        self.url = base_url or BINANCE_TICKER_24H_URL

    def fetch_24h_tickers(self) -> list[dict[str, Any]]:
        response = self.session.get(self.url, timeout=self.timeout)
        response.raise_for_status()
        payload = response.json()
        if not isinstance(payload, list):
            raise ValueError("Binance 24-hour ticker endpoint did not return a JSON array")
        return [item for item in payload if isinstance(item, dict)]


def _finite_number(value: Any) -> float | None:
    try:
        number = float(value)
    except (TypeError, ValueError, OverflowError):
        return None
    return number if math.isfinite(number) else None


def rank_24h_markets(tickers: list[dict[str, Any]], top_n: int = 10) -> dict[str, list[dict[str, Any]]]:
    """Rank tradable-looking USDT symbols by 24h range and quote turnover.

    Volatility is defined as (highPrice - lowPrice) / lowPrice * 100, using the
    24-hour rolling high/low supplied by Binance. Trading activity is Binance's
    quoteVolume, which is USDT-denominated for USDT-quoted pairs.
    """
    if top_n < 1:
        raise ValueError("top_n must be at least 1")
    markets: list[dict[str, Any]] = []
    for ticker in tickers:
        symbol = str(ticker.get("symbol", "")).strip().upper()
        if not symbol.endswith("USDT") or len(symbol) <= 4:
            continue
        high = _finite_number(ticker.get("highPrice"))
        low = _finite_number(ticker.get("lowPrice"))
        quote_volume = _finite_number(ticker.get("quoteVolume"))
        last_price = _finite_number(ticker.get("lastPrice"))
        if high is None or low is None or quote_volume is None or low <= 0 or high < low or quote_volume < 0:
            continue
        volatility_pct = (high - low) / low * 100.0
        markets.append({
            "symbol": symbol,
            "volatility_24h_pct": round(volatility_pct, 8),
            "quote_volume_24h": quote_volume,
            "last_price": last_price,
        })

    volatile = sorted(markets, key=lambda row: (-row["volatility_24h_pct"], row["symbol"]))[:top_n]
    active = sorted(markets, key=lambda row: (-row["quote_volume_24h"], row["symbol"]))[:top_n]
    for rank, row in enumerate(volatile, 1):
        row["volatility_rank"] = rank
    for rank, row in enumerate(active, 1):
        row["volume_rank"] = rank
    return {"most_volatile": volatile, "most_traded": active}


def build_alternating_scan_order(
    most_volatile: list[dict[str, Any]], most_traded: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Interleave rank 1 from each list through rank 10, keeping each symbol once.

    When a symbol belongs to both lists, its first occurrence determines where
    it is scanned. Both ranking positions and both source labels are retained.
    """
    volatile_by_symbol = {str(row["symbol"]).upper(): row for row in most_volatile}
    traded_by_symbol = {str(row["symbol"]).upper(): row for row in most_traded}
    scan_order: list[dict[str, Any]] = []
    seen: set[str] = set()
    for rank_index in range(max(len(most_volatile), len(most_traded))):
        for source, rows in (("most_volatile", most_volatile), ("most_traded", most_traded)):
            if rank_index >= len(rows):
                continue
            source_row = rows[rank_index]
            symbol = str(source_row.get("symbol", "")).strip().upper()
            if not symbol or symbol in seen:
                continue
            seen.add(symbol)
            vol = volatile_by_symbol.get(symbol)
            traded = traded_by_symbol.get(symbol)
            scan_order.append({
                "symbol": symbol,
                "scan_rank": len(scan_order) + 1,
                "selection_sources": [
                    name for name, match in (("most_volatile", vol), ("most_traded", traded)) if match is not None
                ],
                "volatility_rank": vol.get("volatility_rank") if vol else None,
                "volume_rank": traded.get("volume_rank") if traded else None,
                "volatility_24h_pct": vol.get("volatility_24h_pct") if vol else None,
                "quote_volume_24h": traded.get("quote_volume_24h") if traded else None,
                "last_price": (vol or traded or {}).get("last_price"),
            })
    return scan_order


def actionability_decision(row: dict[str, Any]) -> tuple[bool, str]:
    """Evaluate the strategy's native setup contract and explain the decision.

    AlirezaStrategyShadow exposes validated limit-entry orders and a stop loss,
    but deliberately leaves take-profit targets unset until an entry fills.
    Other models still need their own complete entry/TP/SL levels.
    """
    if not row.get("ok"):
        return False, "strategy_error"
    if str(row.get("rank_label", "")).upper() != "ACTIONABLE":
        return False, "strategy_rank_not_actionable"
    status_text = str(row.get("status", "")).upper().replace(" ", "_")
    if any(token in status_text for token in ("NO_TRADE", "NO_SIGNAL", "MISSED_ENTRY", "INVALID", "EXPIRED", "ERROR", "OBSERVATION", "BLOCKED")):
        return False, "blocked_or_non_ready_status"
    direction = str(row.get("direction", "")).upper()
    signal = str(row.get("signal", "")).upper()
    if direction not in {"LONG", "SHORT"}:
        direction = signal if signal in {"LONG", "SHORT"} else ""
    if not direction:
        return False, "missing_direction"
    entry = _finite_number(row.get("entry"))
    stop = _finite_number(row.get("sl"))
    if entry is None or entry <= 0 or stop is None or stop <= 0:
        return False, "missing_positive_entry_or_stop"

    model = str(row.get("model", "")).lower()
    if model.startswith("alirezastrategy"):
        if status_text != "READY" or str(row.get("setup_state", "")).upper() != "VALIDATED":
            return False, "alireza_setup_not_validated"
        orders = row.get("entry_orders") or []
        if not isinstance(orders, (list, tuple)):
            return False, "alireza_missing_entry_orders"
        has_price = any(
            (_finite_number(order.get("price")) if isinstance(order, dict) else _finite_number(order)) is not None
            and (_finite_number(order.get("price")) if isinstance(order, dict) else _finite_number(order)) > 0
            for order in orders
        )
        if not has_price:
            return False, "alireza_missing_entry_orders"
        return True, "validated_limit_setup_tp_deferred_until_fill"

    target = _finite_number(row.get("tp"))
    if target is None or target <= 0:
        return False, "missing_positive_take_profit"
    return True, "complete_directional_entry_tp_sl"


def is_actionable_signal(row: dict[str, Any]) -> bool:
    """Boolean convenience wrapper around the diagnostic setup decision."""
    return actionability_decision(row)[0]


def _jsonable(value: Any) -> Any:
    if isinstance(value, dict):
        return {str(key): _jsonable(item) for key, item in value.items()}
    if isinstance(value, (list, tuple)):
        return [_jsonable(item) for item in value]
    if isinstance(value, Path):
        return str(value)
    if isinstance(value, float) and not math.isfinite(value):
        return None
    try:
        import numpy as np
        if isinstance(value, np.generic):
            return value.item()
    except Exception:
        pass
    return value


def _slug(value: str) -> str:
    import re
    return re.sub(r"[^A-Za-z0-9_.-]+", "_", str(value)).strip("_") or "item"


@dataclass(frozen=True)
class FastScanRequest:
    model: str
    analysis_candles: int = 500
    chart_candles: int = 70
    output_dir: str | None = None


@dataclass
class FastScanJob:
    job_id: str
    status: str = "QUEUED"
    created_at_utc: str = field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    started_at_utc: str | None = None
    finished_at_utc: str | None = None
    request: dict[str, Any] = field(default_factory=dict)
    output_dir: str | None = None
    items_attempted: int = 0
    successful_items: int = 0
    failed_items: int = 0
    signals_found: int = 0
    signals: list[dict[str, Any]] = field(default_factory=list)
    duration_seconds: float = 0.0
    average_attempt_seconds: float = 0.0
    actionability_counts: dict[str, int] = field(default_factory=dict)
    stop_reason: str = ""
    parallel_timeframes_per_symbol: int = 1
    parallel_timeframe_overhang: int = 0
    error: str | None = None

    def public(self) -> dict[str, Any]:
        # Never serialize tracebacks or absolute output paths (#37); the
        # absolute run root stays in the non-field ``output_root`` attribute.
        return sanitize_public(_jsonable(asdict(self)))

    @property
    def output_root(self) -> str | None:
        """Absolute run root for server-side file access; never serialized."""
        return getattr(self, "_output_root", None)

    @output_root.setter
    def output_root(self, value: str | None) -> None:
        self._output_root = value


class FastSignalFinderService:
    """Market-ranked, early-stopping scanner over the existing 13 strategies."""

    def __init__(
        self,
        project_root: Path | None = None,
        ticker_provider: TickerProvider | None = None,
        personal_service: Any = None,
        max_workers: int = 1,
    ):
        self.project_root = Path(project_root or ROOT).resolve()
        self.ticker_provider = ticker_provider or BinanceTickerProvider()
        if personal_service is None:
            from signalo.strategies.personal_full_run.core import PersonalFullRunService
            personal_service = PersonalFullRunService(project_root=self.project_root, max_workers=1)
        self.personal_service = personal_service
        self._executor = ThreadPoolExecutor(max_workers=max_workers, thread_name_prefix="fast-signal-finder")
        self._jobs: dict[str, FastScanJob] = {}
        self._futures: dict[str, Future[Any]] = {}
        self._lock = threading.RLock()

    @property
    def available_models(self) -> dict[str, tuple[str, ...]]:
        return self.personal_service.available_models

    def validate(self, request: FastScanRequest) -> FastScanRequest:
        if request.model not in self.available_models:
            raise ClientInputError("unsupported model")
        if request.analysis_candles < 80:
            raise ClientInputError("analysis_candles must be at least 80")
        if request.chart_candles < 15:
            raise ClientInputError("chart_candles must be at least 15")
        return request

    def scan(self, request: FastScanRequest) -> dict[str, Any]:
        request = self.validate(request)
        started = time.perf_counter()
        rankings = rank_24h_markets(self.ticker_provider.fetch_24h_tickers(), top_n=10)
        order = build_alternating_scan_order(rankings["most_volatile"], rankings["most_traded"])
        if not order:
            raise RuntimeError("Binance returned no eligible USDT spot tickers for the 24-hour rankings")

        timeframes = list(self.available_models[request.model])
        stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S_%fZ")
        output_root = Path(request.output_dir) if request.output_dir else (
            OUTPUTS_DIR / "fast_signal_finder" / "runs" / f"{_slug(request.model)}_{stamp}_{uuid.uuid4().hex[:6]}"
        )
        if not output_root.is_absolute():
            output_root = self.project_root / output_root
        output_root = output_root.resolve()
        output_root.mkdir(parents=True, exist_ok=True)
        manifest: dict[str, Any] = {
            "service": "fast_signal_finder",
            "model": request.model,
            "timeframes": timeframes,
            "analysis_candles": request.analysis_candles,
            "chart_candles": request.chart_candles,
            "max_actionable_signals": DEFAULT_SIGNAL_TARGET,
            "ranking_policy": {
                "universe": "Binance Spot USDT-quoted symbols from the 24-hour ticker endpoint",
                "volatility": "(highPrice - lowPrice) / lowPrice * 100, descending",
                "trading_activity": "quoteVolume, descending",
                "scan_order": "most_volatile rank 1, most_traded rank 1, repeating; duplicate symbols scanned once",
                "timeframe_execution": "up to three timeframes run concurrently for the current symbol; results are consumed in configured order; no later symbol is started after the signal target",
                "chart_policy": "skip chart rendering during screening; render charts only for accepted signals",
            },
            "most_volatile": rankings["most_volatile"],
            "most_traded": rankings["most_traded"],
            "scan_order": order,
            "started_at_utc": datetime.now(timezone.utc).isoformat(),
        }
        (output_root / "manifest.json").write_text(json.dumps(_jsonable(manifest), ensure_ascii=False, indent=2), encoding="utf-8")

        attempts: list[dict[str, Any]] = []
        signals: list[dict[str, Any]] = []
        decision_counts: dict[str, int] = {}
        parallel_timeframe_overhang = 0
        stop_reason = "universe_exhausted"
        max_parallel = 3 if request.model.startswith("alirezastrategy") else 2
        parallelism = min(max_parallel, len(timeframes))
        with ThreadPoolExecutor(max_workers=max(1, parallelism), thread_name_prefix="fast-signal-timeframe") as tf_pool:
            for market in order:
                symbol = market["symbol"]
                # Only this symbol's timeframe batch is in flight. Futures are
                # consumed in strategy-defined order so ranking remains stable.
                future_pairs = []
                for timeframe in timeframes:
                    future = tf_pool.submit(
                        self.personal_service.find_signal,
                        model=request.model,
                        symbol=symbol,
                        timeframe=timeframe,
                        analysis_candles=request.analysis_candles,
                        chart_candles=request.chart_candles,
                        output_dir=str(output_root),
                        save_chart=False,
                    )
                    future_pairs.append((timeframe, future))

                for timeframe_rank, (timeframe, future) in enumerate(future_pairs, 1):
                    item_dir = output_root / _slug(request.model) / _slug(symbol) / _slug(timeframe)
                    try:
                        row = future.result()
                    except Exception as exc:
                        row = {"symbol": symbol, "timeframe": timeframe, "model": request.model,
                               "ok": False, "rank_label": "ERROR", "status": "ERROR",
                               "error": f"{type(exc).__name__}: {exc}"}
                    actionable, decision_reason = actionability_decision(row)
                    decision_counts[decision_reason] = decision_counts.get(decision_reason, 0) + 1
                    chart_file = resolve_png_chart(row.get("chart_path"), output_root)
                    chart_generation_seconds = 0.0
                    chart_generation_warning = ""
                    if actionable and chart_file is None:
                        # The fast pass suppresses PNG work. Re-run only selected
                        # hits with normal output enabled to retain native charts.
                        chart_started = time.perf_counter()
                        try:
                            chart_row = self.personal_service.find_signal(
                                model=request.model,
                                symbol=symbol,
                                timeframe=timeframe,
                                analysis_candles=request.analysis_candles,
                                chart_candles=request.chart_candles,
                                output_dir=str(output_root),
                                save_chart=True,
                            )
                            chart_generation_seconds = round(time.perf_counter() - chart_started, 3)
                            same_setup = (chart_row.get("ok")
                                          and str(chart_row.get("direction", "")).upper() == str(row.get("direction", "")).upper()
                                          and str(chart_row.get("status", "")).upper() == str(row.get("status", "")).upper())
                            if same_setup:
                                chart_file = resolve_png_chart(chart_row.get("chart_path"), output_root)
                            if chart_file is None:
                                chart_generation_warning = ("chart_rerun_setup_changed" if not same_setup
                                                            else "chart_not_generated_or_invalid")
                        except Exception as exc:
                            chart_generation_seconds = round(time.perf_counter() - chart_started, 3)
                            chart_generation_warning = f"chart_generation_failed:{type(exc).__name__}"
                    chart_status = ("available" if chart_file else
                                    "missing" if actionable else
                                    "deferred_until_signal" if row.get("chart_status") == "deferred" else "missing")
                    attempt = {
                        "symbol": symbol,
                        "timeframe": timeframe,
                        "timeframe_rank": timeframe_rank,
                        "model": request.model,
                        "market_rank": market,
                        "ok": bool(row.get("ok")),
                        "rank_label": row.get("rank_label", "ERROR"),
                        "signal": row.get("signal", ""),
                        "direction": row.get("direction", ""),
                        "status": row.get("status", ""),
                        "entry": row.get("entry"),
                        "tp": row.get("tp"),
                        "sl": row.get("sl"),
                        "ror": row.get("ror"),
                        "setup_state": row.get("setup_state", ""),
                        "entry_orders": row.get("entry_orders") or [],
                        "target_status": row.get("target_status", ""),
                        "signal_contract": row.get("signal_contract", "STRATEGY_NATIVE"),
                        "actionability_reason": decision_reason,
                        "duration_seconds": row.get("duration_seconds", 0.0),
                        "chart_generation_seconds": chart_generation_seconds,
                        "chart_generation_warning": chart_generation_warning,
                        "chart_path": str(chart_file) if chart_file else "",
                        "chart_status": chart_status,
                        "output_dir": row.get("output_dir", str(item_dir)),
                        "error": row.get("error"),
                    }
                    attempts.append(attempt)
                    if actionable:
                        signal = dict(attempt)
                        signal["signal_rank"] = len(signals) + 1
                        signals.append(signal)
                        if len(signals) >= DEFAULT_SIGNAL_TARGET:
                            stop_reason = "target_reached"
                            parallel_timeframe_overhang += len(future_pairs) - timeframe_rank
                            for _, not_consumed in future_pairs[timeframe_rank:]:
                                not_consumed.cancel()
                            break
                if len(signals) >= DEFAULT_SIGNAL_TARGET:
                    break

        result = {
            "status": "COMPLETED",
            "model": request.model,
            "timeframes": timeframes,
            "output_dir": str(output_root),
            "items_attempted": len(attempts),
            "successful_items": sum(1 for item in attempts if item["ok"]),
            "failed_items": sum(1 for item in attempts if not item["ok"]),
            "signals_found": len(signals),
            "signals": signals,
            "attempts": attempts,
            "actionability_counts": decision_counts,
            "parallel_timeframes_per_symbol": parallelism,
            "parallel_timeframe_overhang": parallel_timeframe_overhang,
            "average_attempt_seconds": round(
                sum(float(item.get("duration_seconds") or 0.0) for item in attempts) / len(attempts), 3
            ) if attempts else 0.0,
            "stop_reason": stop_reason,
            "duration_seconds": round(time.perf_counter() - started, 3),
        }
        manifest.update({
            "finished_at_utc": datetime.now(timezone.utc).isoformat(),
            "items_attempted": len(attempts),
            "successful_items": result["successful_items"],
            "failed_items": result["failed_items"],
            "signals_found": len(signals),
            "actionability_counts": decision_counts,
            "parallel_timeframes_per_symbol": parallelism,
            "parallel_timeframe_overhang": parallel_timeframe_overhang,
            "average_attempt_seconds": result["average_attempt_seconds"],
            "stop_reason": stop_reason,
            "signals": signals,
        })
        (output_root / "manifest.json").write_text(json.dumps(_jsonable(manifest), ensure_ascii=False, indent=2), encoding="utf-8")
        (output_root / "results.json").write_text(json.dumps(_jsonable(result), ensure_ascii=False, indent=2), encoding="utf-8")
        csv_fields = ["signal_rank", "symbol", "timeframe", "model", "scan_rank", "selection_sources",
                      "volatility_rank", "volume_rank", "volatility_24h_pct", "quote_volume_24h",
                      "direction", "status", "setup_state", "entry", "entry_orders_json", "tp", "target_status",
                      "sl", "ror", "signal_contract", "actionability_reason", "duration_seconds",
                      "chart_generation_seconds", "chart_generation_warning", "chart_path", "chart_status"]
        with (output_root / "signals.csv").open("w", newline="", encoding="utf-8") as handle:
            writer = csv.DictWriter(handle, fieldnames=csv_fields, extrasaction="ignore")
            writer.writeheader()
            for signal in signals:
                row = dict(signal)
                market = row.pop("market_rank", {})
                row["entry_orders_json"] = json.dumps(_jsonable(row.get("entry_orders") or []), ensure_ascii=False)
                for key in ("scan_rank", "selection_sources", "volatility_rank", "volume_rank", "volatility_24h_pct", "quote_volume_24h"):
                    row[key] = market.get(key, "")
                writer.writerow(row)
        return _jsonable(result)

    def start_scan(self, request: FastScanRequest) -> FastScanJob:
        request = self.validate(request)
        job_id = uuid.uuid4().hex
        record = FastScanJob(job_id=job_id, request=sanitize_public(_jsonable(asdict(request))))
        with self._lock:
            self._jobs[job_id] = record
            self._futures[job_id] = self._executor.submit(self._execute_scan, job_id, request)
        return record

    def get_job(self, job_id: str) -> FastScanJob | None:
        with self._lock:
            return self._jobs.get(job_id)

    def cancel(self, job_id: str) -> bool:
        with self._lock:
            future = self._futures.get(job_id)
            record = self._jobs.get(job_id)
            if not future or not record or record.status != "QUEUED":
                return False
            if not future.cancel():
                return False
            record.status = "CANCELLED"
            record.finished_at_utc = datetime.now(timezone.utc).isoformat()
            return True

    def shutdown(self, wait: bool = False) -> None:
        self._executor.shutdown(wait=wait, cancel_futures=not wait)
        personal_shutdown = getattr(self.personal_service, "shutdown", None)
        if callable(personal_shutdown):
            personal_shutdown(wait=wait)

    def _execute_scan(self, job_id: str, request: FastScanRequest) -> None:
        with self._lock:
            record = self._jobs[job_id]
            record.status = "RUNNING"
            record.started_at_utc = datetime.now(timezone.utc).isoformat()
        try:
            result = self.scan(request)
            with self._lock:
                record.status = "COMPLETED"
                record.finished_at_utc = datetime.now(timezone.utc).isoformat()
                record.output_root = result["output_dir"]
                record.output_dir = public_path(result["output_dir"])
                record.items_attempted = result["items_attempted"]
                record.successful_items = result["successful_items"]
                record.failed_items = result["failed_items"]
                record.signals_found = result["signals_found"]
                record.signals = result["signals"]
                record.duration_seconds = result["duration_seconds"]
                record.average_attempt_seconds = result["average_attempt_seconds"]
                record.actionability_counts = result["actionability_counts"]
                record.stop_reason = result["stop_reason"]
                record.parallel_timeframes_per_symbol = result["parallel_timeframes_per_symbol"]
                record.parallel_timeframe_overhang = result["parallel_timeframe_overhang"]
        except Exception as exc:
            LOG.exception("fast_signal_finder job %s failed", job_id)
            with self._lock:
                record.status = "FAILED"
                record.finished_at_utc = datetime.now(timezone.utc).isoformat()
                # Public error stays generic; the full message/traceback live
                # in non-field attributes that asdict()/public() never see.
                record.error = f"{type(exc).__name__}: scan failed"
                record.__dict__["_error_detail"] = f"{type(exc).__name__}: {exc}"
                record.__dict__["_traceback"] = traceback.format_exc(limit=6)
