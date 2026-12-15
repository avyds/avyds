"""Build the versioned forecast.v1 result for a pure strategy run.

The strategy result intentionally reuses the frozen ForecastResult envelope and
adds two optional blocks: ``strategy`` metadata and ``chart`` overlays.  Existing
forecast consumers continue to work because both additions are optional.
"""
from __future__ import annotations

import math
from datetime import datetime, timezone
from typing import Any, Iterable, Mapping

import pandas as pd

import signalo
from signalo.core.indi import indicators
from signalo.core.timeframe_registry import timeframe_duration_seconds
from signalo.saas.contracts import (
    Candle,
    ChartBoundaryLine,
    ChartFibonacci,
    ChartFibonacciAnchor,
    ChartFibonacciLevel,
    ChartGoldenZone,
    ChartLevel,
    ChartLine,
    ChartMarker,
    ChartOrderBlock,
    ChartOverlay,
    ChartPattern,
    ChartPatternKeyPoint,
    ChartPoint,
    ChartPrediction,
    ChartPriceLine,
    ChartSegment,
    ChartZone,
    ForecastMeta,
    ForecastRequest,
    ForecastResult,
    ForecastSeries,
    IndicatorPoint,
    IndicatorsLatest,
    Levels,
    Method,
    ModelDirection,
    Models,
    PriceInfo,
    QualityGate,
    Risk,
    RiskLevel,
    SeriesIndicators,
    Signal,
    SignalOperation,
    StrategyEntryOrder,
    StrategyInfo,
    WarningCode,
    WarningItem,
    to_payload,
)
from signalo.strategy_core import StrategyRun

MAX_BYTES = 512 * 1024


def _finite(value: Any, default: float | None = None) -> float | None:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return default
    return number if math.isfinite(number) else default


def _clamp(value: Any, low: float, high: float, default: float) -> float:
    number = _finite(value, default)
    return min(high, max(low, number))


def _text(value: Any, limit: int = 500, default: str = "") -> str:
    text = default if value is None else str(value).strip()
    return (text or default)[:limit]


def _as_list(value: Any) -> list[Any]:
    return list(value) if isinstance(value, (list, tuple)) else []


def _unix(value: Any) -> int | None:
    try:
        ts = pd.to_datetime(value, utc=True, errors="coerce")
    except (TypeError, ValueError, OverflowError):
        return None
    if pd.isna(ts):
        return None
    try:
        return int(ts.timestamp())
    except (ValueError, OverflowError):
        return None


def _step_seconds(timeframe: str) -> int:
    try:
        return int(timeframe_duration_seconds(timeframe) or 86400)
    except (ValueError, TypeError):
        return 86400


class _TimeMap:
    def __init__(self, df: pd.DataFrame, start: int, timeframe: str) -> None:
        self.df = df
        self.start = start
        self.step = _step_seconds(timeframe)
        self.last_time = _unix(df.iloc[-1].get("open_time")) if len(df) else 0

    def time(self, index: int) -> int | None:
        if len(self.df) == 0:
            return None
        if index < self.start:
            return _unix(self.df.iloc[self.start].get("open_time"))
        if index < len(self.df):
            return _unix(self.df.iloc[index].get("open_time"))
        if self.last_time is None:
            return None
        return int(self.last_time + self.step * (index - len(self.df) + 1))


def _indicator_series(df: pd.DataFrame, start: int, tm: _TimeMap) -> tuple[SeriesIndicators, pd.DataFrame]:
    ind = indicators(df)
    keys = {
        "ema12": "ema12",
        "ema26": "ema26",
        "bbUpper": "bb_upper",
        "bbLower": "bb_lower",
        "rsi14": "rsi14",
        "macd": "macd",
        "macdSignal": "macd_signal",
        "macdHistogram": None,
    }
    points: dict[str, list[IndicatorPoint]] = {key: [] for key in keys}
    for index in range(start, len(df)):
        time_value = tm.time(index)
        if time_value is None:
            continue
        row = ind.iloc[index]
        for key, column in keys.items():
            if key == "macdHistogram":
                value = _finite(row.get("macd"), 0.0)
                signal_value = _finite(row.get("macd_signal"), 0.0)
                value = None if value is None or signal_value is None else value - signal_value
            else:
                value = _finite(row.get(column))
            if value is not None:
                points[key].append(IndicatorPoint(time=time_value, value=value))
    return (
        SeriesIndicators(
            ema12=points["ema12"],
            ema26=points["ema26"],
            bbUpper=points["bbUpper"],
            bbLower=points["bbLower"],
            rsi14=points["rsi14"],
            macd=points["macd"],
            macdSignal=points["macdSignal"],
            macdHistogram=points["macdHistogram"],
        ),
        ind,
    )


def _latest(ind: pd.DataFrame, column: str) -> float | None:
    if column not in ind.columns or len(ind) == 0:
        return None
    return _finite(ind[column].iloc[-1])


def _strategy_direction(report: Mapping[str, Any]) -> str:
    raw = str(
        report.get("direction")
        or report.get("movement_direction")
        or (report.get("signal") or {}).get("direction")
        or ""
    ).upper()
    if raw in {"LONG", "BUY", "UP", "BULLISH"}:
        return "LONG"
    if raw in {"SHORT", "SELL", "DOWN", "BEARISH"}:
        return "SHORT"
    return "NO TRADE"


def _first_entry(report: Mapping[str, Any]) -> float | None:
    for key in ("entry", "entry_price", "entry_reference", "signal_price"):
        value = _finite(report.get(key))
        if value is not None and value > 0:
            return value
    for order in _as_list(report.get("orders") or report.get("entries")):
        if isinstance(order, dict):
            value = _finite(order.get("price") or order.get("entry_price"))
        else:
            value = _finite(order)
        if value is not None and value > 0:
            return value
    return None


def _take_profits(report: Mapping[str, Any]) -> list[float]:
    values: list[float] = []
    for key in ("take_profit", "take_profit_2", "target_price"):
        value = _finite(report.get(key))
        if value is not None and value > 0:
            values.append(value)
    for key in ("targets", "take_profits"):
        for item in _as_list(report.get(key)):
            value = _finite(item.get("price") if isinstance(item, dict) else item)
            if value is not None and value > 0:
                values.append(value)
    result: list[float] = []
    for value in values:
        if all(abs(value - existing) > max(abs(value), 1.0) * 1e-9 for existing in result):
            result.append(value)
    return result[:3]


def _strategy_actionability(report: Mapping[str, Any], direction: str, entry: float | None,
                            stop: float | None, targets: list[float], family: str) -> str:
    status = str(report.get("status") or report.get("setup_state") or "").upper()
    setup = str(report.get("setup_state") or "").upper()
    blocked = any(token in status for token in ("NO_TRADE", "NO_SIGNAL", "MISSED", "EXPIRED", "INVALID", "ERROR", "BLOCKED"))
    if blocked or direction not in {"LONG", "SHORT"} or entry is None or stop is None:
        return "OBSERVATION"
    if family == "technicalview" or family == "candlepattern":
        return "OBSERVATION"
    if family == "scalp":
        manual = report.get("manual_signal")
        if isinstance(manual, dict) and manual.get("is_actionable") is False:
            return "OBSERVATION"
    if targets or family == "alirezastrategy" and setup == "VALIDATED":
        return "ACTIONABLE" if "READY" in status or "VALID" in setup or family == "alirezastrategy" else "OBSERVATION"
    return "OBSERVATION"


def _strategy_info(run: StrategyRun, direction: str, entry: float | None, stop: float | None,
                   targets: list[float]) -> StrategyInfo:
    report = run.report
    status = _text(report.get("status") or report.get("setup_state") or "UNKNOWN", 64, "UNKNOWN")
    setup = _text(report.get("setup_state") or report.get("status") or "UNKNOWN", 64, "UNKNOWN")
    confidence = _finite(report.get("confidence"))
    if confidence is None:
        confidence = _finite(report.get("confidence_score"))
    if confidence is not None and confidence <= 1:
        confidence *= 100
    reasons: list[str] = []
    for key in ("reason", "reasons"):
        value = report.get(key)
        if isinstance(value, str):
            reasons.append(_text(value, 200))
        elif isinstance(value, (list, tuple)):
            reasons.extend(_text(item, 200) for item in value if item)
    for key in ("confirming_factors", "advisory_warnings"):
        reasons.extend(_text(item, 200) for item in _as_list(report.get(key)) if item)
    orders: list[StrategyEntryOrder] = []
    for item in _as_list(report.get("orders") or report.get("entries"))[:10]:
        if isinstance(item, dict):
            price = _finite(item.get("price") or item.get("entry_price"))
            if price is None or price <= 0:
                continue
            orders.append(
                StrategyEntryOrder(
                    price=price,
                    riskFraction=_finite(item.get("risk_fraction")),
                    status=_text(item.get("status"), 64) or None,
                    orderType=_text(item.get("order_type"), 64) or None,
                )
            )
        else:
            price = _finite(item)
            if price is not None and price > 0:
                orders.append(StrategyEntryOrder(price=price))
    warnings = list(dict.fromkeys(
        _text(item, 300) for item in _as_list(report.get("warnings")) if item
    ))[:20]
    return StrategyInfo(
        id=str(run.strategy["id"]),
        name=str(run.strategy["name"]),
        family=str(run.strategy["family"]),
        status=status,
        actionability=_strategy_actionability(report, direction, entry, stop, targets, run.family),
        direction=direction,
        setupState=setup,
        confidencePct=_clamp(confidence, 0, 100, 0) if confidence is not None else None,
        riskReward=max(0.0, _finite(report.get("risk_reward") or report.get("rr1"), 0.0) or 0.0) or None,
        entryOrders=orders,
        reasons=[item for item in dict.fromkeys(reasons) if item][:10],
        warnings=warnings,
    )


def _price_lines(entry: float | None, stop: float | None, targets: list[float],
                 current: float, levels: Iterable[ChartLevel]) -> list[ChartPriceLine]:
    lines: list[ChartPriceLine] = []

    def add(price: float | None, title: str, tone: str, style: str = "solid") -> None:
        if price is None or not math.isfinite(price):
            return
        if any(abs(price - existing.price) <= max(abs(price), 1.0) * 1e-9 for existing in lines):
            return
        lines.append(ChartPriceLine(price=price, title=title, tone=tone, style=style, axisLabel=True))

    add(entry, "ورود", "entry", "dashed")
    add(stop, "حد ضرر", "stop", "dashed")
    for index, target in enumerate(targets, 1):
        add(target, f"هدف سود {index}", "target", "dashed")
    add(current, "قیمت فعلی", "neutral", "dotted")
    for level in levels:
        tone = "support" if level.kind == "support" else "resistance" if level.kind == "resistance" else "level"
        add(level.price, level.label, tone, "dashed")
    return lines[:20]


def _levels_from_report(report: Mapping[str, Any], current: float) -> list[ChartLevel]:
    result: list[ChartLevel] = []
    raw = report.get("levels")
    if isinstance(raw, dict):
        for key, kind in (("supports", "support"), ("support", "support"),
                          ("resistances", "resistance"), ("resistance", "resistance")):
            for item in _as_list(raw.get(key)):
                price = _finite(item.get("price") if isinstance(item, dict) else item)
                if price is not None and price > 0:
                    label = f"{'حمایت' if kind == 'support' else 'مقاومت'} {price:.8g}"
                    result.append(ChartLevel(price=price, kind=kind, label=label,
                                             touches=int(item.get("touches", 0)) if isinstance(item, dict) else None))
    for item in _as_list(report.get("levels")):
        if isinstance(item, dict):
            price = _finite(item.get("price"))
            if price is not None and price > 0:
                kind = "support" if "support" in str(item.get("level_type", "")).lower() else "resistance"
                result.append(ChartLevel(price=price, kind=kind,
                                         label=_text(item.get("level_type"), 32) or kind,
                                         touches=int(item.get("touches", 0) or 0)))
    # Deduplicate and keep the five closest levels per side.
    result.sort(key=lambda item: abs(item.price - current))
    deduped: list[ChartLevel] = []
    for item in result:
        if all(abs(item.price - existing.price) > max(abs(item.price), 1.0) * 1e-9 for existing in deduped):
            deduped.append(item)
    return deduped[:20]


def _technicalview_overlay(run: StrategyRun, tm: _TimeMap, levels: list[ChartLevel]) -> ChartOverlay:
    report = run.report
    markers: list[ChartMarker] = []
    segments: list[ChartSegment] = []
    zones: list[ChartZone] = []
    for index in _as_list(report.get("swing_highs"))[:20]:
        time_value = tm.time(int(index))
        if time_value is not None:
            markers.append(ChartMarker(time=time_value, position="aboveBar", shape="arrowDown", tone="bearish", text="SH"))
    for index in _as_list(report.get("swing_lows"))[:20]:
        time_value = tm.time(int(index))
        if time_value is not None:
            markers.append(ChartMarker(time=time_value, position="belowBar", shape="arrowUp", tone="bullish", text="SL"))
    for leg in _as_list(report.get("legs"))[:20]:
        try:
            start_index, end_index = int(leg["start_index"]), int(leg["end_index"])
            start_time, end_time = tm.time(start_index), tm.time(end_index)
            if start_time is None or end_time is None:
                continue
            segments.append(ChartSegment(
                startTime=start_time, startPrice=float(leg["leg_open"]),
                endTime=end_time, endPrice=float(leg["leg_close"]),
                label=_text(leg.get("direction"), 64) or "LEG", tone="neutral", style="solid",
            ))
            zones.append(ChartZone(
                startTime=start_time, endTime=end_time,
                low=float(leg["leg_low"]), high=float(leg["leg_high"]),
                label="LEG", tone="neutral", opacity=0.10,
            ))
        except (KeyError, TypeError, ValueError):
            continue
    lines: list[ChartLine] = []
    channel = report.get("channel")
    if isinstance(channel, dict):
        start_index = int(channel.get("start_index", 0))
        end_index = int(channel.get("end_index", len(run.df) - 1))
        points = list(range(max(tm.start, start_index), end_index + 1, max(1, (end_index - start_index) // 60 or 1)))
        for key, label, tone in (
            ("center", "کانال — مرکز", "neutral"),
            ("upper", "کانال — سقف", "bearish"),
            ("lower", "کانال — کف", "bullish"),
        ):
            series: list[ChartPoint] = []
            for index in points:
                time_value = tm.time(index)
                if time_value is None:
                    continue
                center = float(channel["slope"]) * (index - start_index) + float(channel["intercept"])
                value = center + float(channel["spread"]) if key == "upper" else center - float(channel["spread"]) if key == "lower" else center
                series.append(ChartPoint(time=time_value, value=float(value)))
            if series:
                lines.append(ChartLine(id=f"channel_{key}", label=label, tone=tone, style="dashed", points=series))
    flag = report.get("flag")
    if isinstance(flag, dict):
        try:
            start_time = tm.time(int(flag["start_index"]))
            end_time = tm.time(int(flag["end_index"]))
            if start_time and end_time:
                zones.append(ChartZone(
                    startTime=start_time, endTime=end_time,
                    low=float(flag["flag_low"]), high=float(flag["flag_high"]),
                    label=_text(flag.get("direction"), 64) or "FLAG", tone="neutral", opacity=0.10,
                ))
        except (KeyError, TypeError, ValueError):
            pass
    order_block = report.get("order_block")
    ob = None
    if isinstance(order_block, dict):
        try:
            start_time = tm.time(int(order_block["index"]))
            end_time = tm.time(len(run.df) - 1)
            if start_time and end_time:
                ob = ChartOrderBlock(
                    startTime=start_time, endTime=end_time,
                    low=float(order_block["low"]), high=float(order_block["high"]),
                    label="Order Block", tone="warning",
                )
        except (KeyError, TypeError, ValueError):
            ob = None
    prediction = None
    pred = (report.get("newpredictor") or {}).get("prediction") or {}
    candle_1 = pred.get("candle_1") if isinstance(pred, dict) else None
    if isinstance(candle_1, dict):
        target = _finite(candle_1.get("close"))
        future_time = tm.time(len(run.df) + 3)
        if target is not None and future_time:
            prediction = ChartPrediction(
                time=future_time, price=target,
                direction=str((report.get("newpredictor") or {}).get("direction") or ""),
                label="پیش‌بینی مدل",
            )
    return ChartOverlay(
        priceLines=_price_lines(_first_entry(report), _finite(report.get("stop_loss")), _take_profits(report),
                                _finite(report.get("current_price"), 0) or 0, levels),
        levels=levels,
        zones=zones[:20], segments=segments[:40], markers=markers[:60],
        lines=lines[:6], prediction=prediction, orderBlock=ob,
    )


def _candlepattern_overlay(run: StrategyRun, tm: _TimeMap, levels: list[ChartLevel]) -> ChartOverlay:
    report = run.report
    patterns: list[ChartPattern] = []
    zones: list[ChartZone] = []
    markers: list[ChartMarker] = []
    for pattern in _as_list(report.get("patterns"))[:20]:
        try:
            start_time, end_time = tm.time(int(pattern["start_index"])), tm.time(int(pattern["end_index"]))
            if start_time is None or end_time is None:
                continue
            key_points = [
                ChartPatternKeyPoint(time=tm.time(int(point["index"])) or start_time,
                                     price=float(point["price"]), label=_text(point.get("name"), 64))
                for point in _as_list(pattern.get("key_points"))[:30]
                if point.get("index") is not None and _finite(point.get("price")) is not None
            ]
            boundaries = [
                ChartBoundaryLine(
                    startTime=tm.time(int(line.get("start_index", pattern["start_index"]))) or start_time,
                    startPrice=float(line.get("start_price", 0)),
                    endTime=tm.time(int(line.get("end_index", pattern["end_index"]))) or end_time,
                    endPrice=float(line.get("end_price", line.get("start_price", 0))),
                    type=_text(line.get("type"), 32) or "line",
                )
                for line in _as_list(pattern.get("boundary_lines"))[:10]
                if _finite(line.get("start_price")) is not None
            ]
            patterns.append(ChartPattern(
                id=_text(pattern.get("pattern_id"), 64) or "pattern",
                name=_text(pattern.get("pattern_name"), 128) or "Pattern",
                direction=_text(pattern.get("direction"), 32),
                status=_text(pattern.get("status"), 32),
                confidence=_finite(pattern.get("confidence_score")),
                startTime=start_time, endTime=end_time,
                keyPoints=key_points, boundaryLines=boundaries,
            ))
            markers.append(ChartMarker(
                time=end_time,
                position="aboveBar" if str(pattern.get("direction")) != "bearish" else "belowBar",
                shape="circle",
                tone="bullish" if pattern.get("direction") == "bullish" else "bearish" if pattern.get("direction") == "bearish" else "neutral",
                text=_text(pattern.get("pattern_name"), 64),
            ))
        except (KeyError, TypeError, ValueError):
            continue
    prediction = None
    ai = report.get("newpredictor") or {}
    target = _finite(ai.get("close"))
    future_time = tm.time(len(run.df) + 3)
    if target is not None and future_time:
        prediction = ChartPrediction(time=future_time, price=target,
                                     direction=str(ai.get("direction") or ""), label="پیش‌بینی مدل")
    return ChartOverlay(
        priceLines=_price_lines(None, None, _take_profits(report),
                                _finite(report.get("current_price"), 0) or 0, levels),
        levels=levels, zones=zones, segments=[], markers=markers[:60],
        patterns=patterns, prediction=prediction,
    )


def _scalp_overlay(run: StrategyRun, tm: _TimeMap, levels: list[ChartLevel]) -> ChartOverlay:
    report = run.report
    signal = report.get("signal") or {}
    manual = report.get("manual_signal") or {}
    markers: list[ChartMarker] = []
    for key, position, text in (("signal_index", "aboveBar", "سیگنال"), ("entry_index", "belowBar", "ورود")):
        index = signal.get(key)
        if index is None:
            continue
        time_value = tm.time(int(index))
        if time_value is not None:
            markers.append(ChartMarker(time=time_value, position=position, shape="circle",
                                       tone="entry" if key == "entry_index" else "neutral", text=text))
    lines: list[ChartLine] = []
    vwap = report.get("vwap")
    if isinstance(vwap, list):
        points = []
        for index, value in enumerate(vwap):
            price = _finite(value)
            time_value = tm.time(index)
            if price is not None and time_value is not None:
                points.append(ChartPoint(time=time_value, value=price))
        if points:
            lines.append(ChartLine(id="vwap", label="VWAP", tone="neutral", style="solid", points=points[-300:]))
    zones: list[ChartZone] = []
    low = _finite(manual.get("entry_zone_low"))
    high = _finite(manual.get("entry_zone_high"))
    if low is not None and high is not None and high > low:
        start_time = tm.time(max(tm.start, len(run.df) - 3))
        end_time = tm.time(len(run.df) - 1)
        if start_time and end_time:
            zones.append(ChartZone(startTime=start_time, endTime=end_time, low=low, high=high,
                                   label="ناحیه ورود", tone="entry", opacity=0.12))
    prediction = None
    return ChartOverlay(
        priceLines=_price_lines(_first_entry(report), _finite(report.get("stop_loss")),
                                _take_profits(report), _finite(report.get("current_price"), 0) or 0, levels),
        levels=levels, zones=zones, markers=markers[:60], lines=lines[:6], prediction=prediction,
    )


def _alireza_overlay(run: StrategyRun, tm: _TimeMap, levels: list[ChartLevel]) -> ChartOverlay:
    report = run.report
    leg = report.get("leg") or {}
    segments: list[ChartSegment] = []
    zones: list[ChartZone] = []
    markers: list[ChartMarker] = []
    if isinstance(leg, dict) and leg.get("valid"):
        try:
            start_time = tm.time(int(leg["start_index"]))
            end_time = tm.time(int(leg["end_index"]))
            if start_time and end_time:
                segments.append(ChartSegment(
                    startTime=start_time, startPrice=float(leg["leg_open"]),
                    endTime=end_time, endPrice=float(leg["leg_close"]),
                    label=str(leg.get("direction") or "LEG"), tone="neutral",
                ))
                zones.append(ChartZone(
                    startTime=start_time, endTime=end_time,
                    low=float(leg["leg_low"]), high=float(leg["leg_high"]),
                    label="LEG", tone="neutral", opacity=0.10,
                ))
                markers.extend([
                    ChartMarker(time=start_time, position="belowBar", shape="circle", tone="bullish", text="LEG start"),
                    ChartMarker(time=end_time, position="aboveBar", shape="circle", tone="bearish", text="LEG end"),
                ])
        except (KeyError, TypeError, ValueError):
            pass
    fib_raw = report.get("fibonacci_for_chart") or {}
    fib = None
    fib_levels = _as_list(fib_raw.get("levels"))
    anchor = fib_raw.get("anchor") or {}
    if fib_levels and anchor:
        try:
            start_time = tm.time(int(anchor["start_index"]))
            end_time = tm.time(int(anchor["end_index"]))
            if start_time and end_time:
                fib = ChartFibonacci(
                    direction=str(fib_raw.get("direction") or ""),
                    anchor=ChartFibonacciAnchor(
                        startTime=start_time, endTime=end_time,
                        startPrice=float(anchor.get("a", anchor.get("start_price", 0))),
                        endPrice=float(anchor.get("b", anchor.get("end_price", 0))),
                    ),
                    levels=[
                        ChartFibonacciLevel(ratio=float(item["level"]) / 100.0, price=float(item["price"]))
                        for item in fib_levels[:10]
                        if _finite(item.get("price")) is not None and _finite(item.get("level")) is not None
                    ],
                    goldenZone=(
                        ChartGoldenZone(low=float(report["golden_fib_zone"]["low"]),
                                        high=float(report["golden_fib_zone"]["high"]))
                        if isinstance(report.get("golden_fib_zone"), dict)
                        and _finite(report["golden_fib_zone"].get("low")) is not None
                        and _finite(report["golden_fib_zone"].get("high")) is not None
                        else None
                    ),
                )
        except (KeyError, TypeError, ValueError):
            fib = None
    ob_raw = report.get("order_block")
    ob = None
    if isinstance(ob_raw, dict):
        try:
            start_time = tm.time(int(ob_raw["index"]))
            end_time = tm.time(len(run.df) - 1)
            if start_time and end_time:
                ob = ChartOrderBlock(startTime=start_time, endTime=end_time,
                                     low=float(ob_raw["bottom"]), high=float(ob_raw["top"]),
                                     label="Order Block", tone="warning")
        except (KeyError, TypeError, ValueError):
            ob = None
    # A light regression channel over the newest 60 bars mirrors the legacy chart.
    lines: list[ChartLine] = []
    count = min(60, len(run.df))
    if count >= 6:
        import numpy as np
        x = np.arange(count, dtype=float)
        close = run.df["close"].astype(float).to_numpy()[-count:]
        slope, intercept = np.polyfit(x, close, 1)
        center = slope * x + intercept
        spread = max(float(np.std(close - center) * 1.8), float(report.get("atr") or 0) * 0.55, 1e-9)
        points_center, points_upper, points_lower = [], [], []
        for offset, index in enumerate(range(len(run.df) - count, len(run.df))):
            time_value = tm.time(index)
            if time_value is None:
                continue
            value = float(center[offset])
            points_center.append(ChartPoint(time=time_value, value=value))
            points_upper.append(ChartPoint(time=time_value, value=value + spread))
            points_lower.append(ChartPoint(time=time_value, value=value - spread))
        lines = [
            ChartLine(id="channel_center", label="کانال — مرکز", tone="neutral", points=points_center),
            ChartLine(id="channel_upper", label="کانال — سقف", tone="bearish", style="dashed", points=points_upper),
            ChartLine(id="channel_lower", label="کانال — کف", tone="bullish", style="dashed", points=points_lower),
        ]
    price_lines = _price_lines(_first_entry(report), _finite(report.get("stop_loss")),
                               _take_profits(report), _finite(report.get("current_price"), 0) or 0, levels)
    if fib:
        for item in fib.levels:
            title = f"Fib {item.ratio * 100:.1f}%"
            if not any(abs(item.price - line.price) <= max(abs(item.price), 1.0) * 1e-9 for line in price_lines):
                price_lines.append(ChartPriceLine(price=item.price, title=title, tone="level", style="dashed"))
    return ChartOverlay(
        priceLines=price_lines[:20], levels=levels, zones=zones[:20], segments=segments[:40],
        markers=markers[:60], lines=lines[:6], fibonacci=fib, orderBlock=ob,
    )


def build_chart_overlay(
    run: StrategyRun,
    *,
    timeframe: str | None = None,
    series_limit: int = 300,
) -> ChartOverlay:
    """Build the ChartOverlay for a pure strategy run.

    This is the structured replacement for legacy PNG rendering on the SaaS
    path.  ``timeframe`` and ``series_limit`` default to the values carried by
    the run when omitted.
    """
    df = run.df
    if len(df) == 0:
        return ChartOverlay()

    limit = max(1, min(300, int(series_limit)))
    start = max(0, len(df) - limit)
    tf = timeframe or str(run.report.get("timeframe") or run.strategy.get("default_timeframe") or "1h")
    tm = _TimeMap(df, start, tf)

    current = _finite(run.report.get("current_price"))
    if current is None:
        current = _finite(df["close"].iloc[-1], 0.0) or 0.0
    levels_list = _levels_from_report(run.report, current)

    if run.family == "technicalview":
        chart = _technicalview_overlay(run, tm, levels_list)
    elif run.family == "candlepattern":
        chart = _candlepattern_overlay(run, tm, levels_list)
    elif run.family == "scalp":
        chart = _scalp_overlay(run, tm, levels_list)
    elif run.family == "alirezastrategy":
        chart = _alireza_overlay(run, tm, levels_list)
    else:
        chart = ChartOverlay(levels=levels_list)

    if run.family == "technicalview" and run.strategy.get("chart_profile") == "simple":
        chart = ChartOverlay(
            priceLines=chart.priceLines,
            levels=chart.levels,
            prediction=chart.prediction,
        )
    return chart


def build_strategy_result(
    run: StrategyRun,
    request: ForecastRequest,
    *,
    duration_ms: int,
    series_limit: int = 300,
    max_bytes: int = MAX_BYTES,
) -> ForecastResult:
    df = run.df
    if len(df) == 0:
        raise ValueError("INSUFFICIENT_DATA")
    limit = max(1, min(300, int(series_limit)))
    start = max(0, len(df) - limit)
    tm = _TimeMap(df, start, request.timeframe.value)
    candles: list[Candle] = []
    for index in range(start, len(df)):
        row = df.iloc[index]
        time_value = tm.time(index)
        o, h, l, c = (_finite(row.get(key)) for key in ("open", "high", "low", "close"))
        if time_value is None or any(value is None for value in (o, h, l, c)):
            continue
        candles.append(Candle(
            time=time_value, open=float(o), high=float(h), low=float(l), close=float(c),
            volume=max(0.0, _finite(row.get("volume"), 0.0) or 0.0),
        ))
    indicators_series, ind = _indicator_series(df, start, tm)
    current = _finite(run.report.get("current_price")) or (_finite(df["close"].iloc[-1]) or 0.0)
    direction = _strategy_direction(run.report)
    entry = _first_entry(run.report)
    stop = _finite(run.report.get("stop_loss"))
    targets = _take_profits(run.report)
    if targets:
        target = targets[0]
    elif run.family == "alirezastrategy":
        # Alireza deliberately leaves targets unset until a limit entry fills.
        target = current
    else:
        target = _finite(run.report.get("target_price"), current) or current
    levels_list = _levels_from_report(run.report, current)
    support = [level.price for level in levels_list if level.kind == "support"][:5]
    resistance = [level.price for level in levels_list if level.kind == "resistance"][:5]
    if not support:
        lows = [value for value in (_finite(item) for item in df["low"].tail(20)) if value is not None]
        support = [min(lows)] if lows else []
    if not resistance:
        highs = [value for value in (_finite(item) for item in df["high"].tail(20)) if value is not None]
        resistance = [max(highs)] if highs else []
    operation = (
        SignalOperation.LONG if direction == "LONG"
        else SignalOperation.SHORT if direction == "SHORT"
        else SignalOperation.STAYOUT
    )
    confidence = _finite(run.report.get("confidence") or run.report.get("confidence_score"), 0.0) or 0.0
    if confidence <= 1:
        confidence *= 100
    risk_reward = _finite(run.report.get("risk_reward") or run.report.get("rr1"), 0.0) or 0.0
    strategy_info = _strategy_info(run, direction, entry, stop, targets)
    signal = Signal(
        operation=operation,
        confidencePct=_clamp(confidence, 0, 100, 0),
        riskReward=max(0.0, risk_reward),
        entry=entry or current,
        stopLoss=stop or current,
        takeProfits=targets,
        suggestedLeverage=1.0,
        appliedLeverage=1.0,
    )
    risk_distance = abs((entry or current) - (stop or current))
    risk_level = RiskLevel.HIGH if risk_distance / max(current, 1e-12) > 0.03 else RiskLevel.MEDIUM
    notes = [item for item in strategy_info.warnings][:10]
    if not notes and strategy_info.reasons:
        notes = strategy_info.reasons[:10]
    risk = Risk(level=risk_level, riskPerUnit=max(0.0, risk_distance), notes=notes)
    warnings: list[WarningItem] = []
    if len(df) > limit:
        warnings.append(WarningItem(code=WarningCode.SERIES_TRUNCATED,
                                    message=f"only the last {limit} candles are included"))
    if run.warnings:
        warnings.append(WarningItem(code=WarningCode.MODEL_ERROR,
                                    message="; ".join(run.warnings)[:500]))
    if (run.data_source or "").lower() in {"", "unknown"}:
        warnings.append(WarningItem(code=WarningCode.DATA_SOURCE_UNKNOWN,
                                    message="market data source is unknown"))
    chart = build_chart_overlay(run, timeframe=request.timeframe.value, series_limit=limit)
    result = ForecastResult(
        schemaVersion="forecast.v1",
        meta=ForecastMeta(
            engineVersion=str(getattr(signalo, "__version__", "2.0.0"))[:32],
            createdAt=datetime.now(timezone.utc),
            market=request.market,
            symbol=request.symbol,
            timeframe=request.timeframe,
            session=request.session,
            analysis=list(request.analysis),
            methods=list(request.method),
            dataSource=_text(run.data_source, 64, "unknown"),
            candlesRequested=request.candles,
            candlesUsed=min(len(df), 5000),
            durationMs=max(0, int(duration_ms)),
        ),
        price=PriceInfo(current=current, target=target,
                        changePct=((target - current) / current * 100) if current else 0.0),
        series=ForecastSeries(
            limit=limit, totalCandles=min(len(df), 5000),
            truncated=len(df) > limit, candles=candles, indicators=indicators_series,
        ),
        indicatorsLatest=IndicatorsLatest(
            ema12=_latest(ind, "ema12"), ema26=_latest(ind, "ema26"),
            macd=_latest(ind, "macd"), rsi14=_latest(ind, "rsi14"),
            atr14=_latest(ind, "atr14"), bbWidth=_latest(ind, "bb_width"),
            channelPos=_latest(ind, "channel_pos"),
        ),
        levels=Levels(support=support, resistance=resistance, pivot=current),
        signal=signal, risk=risk,
        models=Models(accepted=[], rejected=[], items=[]),
        qualityGate=QualityGate(
            usedModels=0, totalModels=0, allPassed=True,
            policy="strategy execution; no ML ensemble",
        ),
        warnings=warnings,
        strategy=strategy_info,
        chart=chart,
    )
    payload = to_payload(result)
    if len(payload.encode("utf-8")) > int(max_bytes):
        # Drop the most expensive optional overlay blocks and retry once.
        result.chart = ChartOverlay(priceLines=chart.priceLines[:10], levels=chart.levels[:10])
        payload = to_payload(result)
        if len(payload.encode("utf-8")) > int(max_bytes):
            raise ValueError("RESULT_TOO_LARGE")
    return result
