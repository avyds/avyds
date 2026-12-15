from __future__ import annotations

from pathlib import Path

from signalo.core.chart_artifacts import resolve_png_chart
from signalo.strategies.fast_signal_finder.core import (
    FastScanRequest,
    FastSignalFinderService,
    actionability_decision,
    build_alternating_scan_order,
    is_actionable_signal,
    rank_24h_markets,
)
from signalo.strategies.personal_full_run.core import _legacy


def test_rank_24h_markets_filters_and_sorts():
    tickers = [
        {"symbol": "AAAUSDT", "highPrice": "120", "lowPrice": "100", "quoteVolume": "40", "lastPrice": "110"},
        {"symbol": "BBBUSDT", "highPrice": "130", "lowPrice": "100", "quoteVolume": "15", "lastPrice": "120"},
        {"symbol": "CCCUSDT", "highPrice": "110", "lowPrice": "100", "quoteVolume": "90", "lastPrice": "105"},
        {"symbol": "AAABTC", "highPrice": "500", "lowPrice": "100", "quoteVolume": "999", "lastPrice": "200"},
        {"symbol": "BADUSDT", "highPrice": "NaN", "lowPrice": "100", "quoteVolume": "999", "lastPrice": "1"},
    ]
    ranked = rank_24h_markets(tickers, top_n=2)
    assert [row["symbol"] for row in ranked["most_volatile"]] == ["BBBUSDT", "AAAUSDT"]
    assert [row["symbol"] for row in ranked["most_traded"]] == ["CCCUSDT", "AAAUSDT"]
    assert ranked["most_volatile"][0]["volatility_24h_pct"] == 30.0
    assert ranked["most_traded"][0]["volume_rank"] == 1


def test_alternating_order_deduplicates_shared_symbols_and_keeps_both_ranks():
    volatile = [
        {"symbol": "AAAUSDT", "volatility_rank": 1, "volatility_24h_pct": 20.0},
        {"symbol": "BBBUsdt", "volatility_rank": 2, "volatility_24h_pct": 19.0},
        {"symbol": "CCCUSDT", "volatility_rank": 3, "volatility_24h_pct": 18.0},
    ]
    traded = [
        {"symbol": "AAAUSDT", "volume_rank": 1, "quote_volume_24h": 100.0},
        {"symbol": "DDDUSDT", "volume_rank": 2, "quote_volume_24h": 90.0},
        {"symbol": "BBBUsdt", "volume_rank": 3, "quote_volume_24h": 80.0},
    ]
    order = build_alternating_scan_order(volatile, traded)
    assert [row["symbol"] for row in order] == ["AAAUSDT", "BBBUSDT", "DDDUSDT", "CCCUSDT"]
    assert order[0]["selection_sources"] == ["most_volatile", "most_traded"]
    assert order[1]["volatility_rank"] == 2
    assert order[1]["volume_rank"] == 3


def test_actionable_signal_requires_full_trade_levels_and_valid_status():
    row = {"ok": True, "rank_label": "ACTIONABLE", "direction": "LONG", "status": "READY",
           "entry": 100.0, "tp": 110.0, "sl": 95.0}
    assert is_actionable_signal(row)
    assert not is_actionable_signal({**row, "status": "INVALID_SETUP"})
    assert not is_actionable_signal({**row, "sl": None})
    assert not is_actionable_signal({**row, "direction": ""})


def test_alireza_validated_setup_extracts_entry_orders_without_inventing_tp():
    report = {
        "model": "alirezastrategy_shadow",
        "direction": "SHORT",
        "status": "READY",
        "setup_state": "VALIDATED",
        "entries": [{"price": 140.0, "risk_fraction": 0.25}],
        "orders": [{"price": 140.0, "status": "PENDING", "order_type": "LIMIT"}],
        "stop_loss": 148.74,
        "targets": [],
        "rr1": None,
    }
    fields = _legacy.signal_fields(report)
    assert fields["entry"] == 140.0
    assert fields["sl"] == 148.74
    assert fields["tp"] is None
    assert fields["target_status"] == "DEFERRED_UNTIL_FILL"
    row = {"ok": True, "rank_label": "ACTIONABLE", "model": "alirezastrategy_shadow", **fields}
    assert is_actionable_signal(row)
    assert actionability_decision(row) == (True, "validated_limit_setup_tp_deferred_until_fill")
    assert not is_actionable_signal({**row, "entry_orders": []})
    assert not is_actionable_signal({**row, "setup_state": "INVALID"})


def test_png_resolver_accepts_generated_png_and_rejects_outside_or_non_png(tmp_path: Path):
    run_root = tmp_path / "run"
    run_root.mkdir()
    chart = run_root / "chart.png"
    chart.write_bytes(b"\x89PNG\r\n\x1a\nchart")
    assert resolve_png_chart(chart, run_root) == chart.resolve()

    outside = tmp_path / "outside.png"
    outside.write_bytes(b"\x89PNG\r\n\x1a\nchart")
    assert resolve_png_chart(outside, run_root) is None

    invalid = run_root / "not-really.png"
    invalid.write_bytes(b"not a png")
    assert resolve_png_chart(invalid, run_root) is None


class FakeTickerProvider:
    def __init__(self, tickers):
        self.tickers = tickers

    def fetch_24h_tickers(self):
        return self.tickers


class FakePersonalService:
    available_models = {"test_model": ("1h",)}

    def __init__(self):
        self.calls = []

    def find_signal(self, **kwargs):
        self.calls.append(kwargs)
        chart = Path(kwargs["output_dir"]) / kwargs["model"] / kwargs["symbol"] / kwargs["timeframe"] / "chart.png"
        chart.parent.mkdir(parents=True, exist_ok=True)
        chart.write_bytes(b"\x89PNG\r\n\x1a\nchart")
        return {"ok": True, "rank_label": "ACTIONABLE", "symbol": kwargs["symbol"],
                "timeframe": kwargs["timeframe"], "model": kwargs["model"],
                "direction": "LONG", "status": "READY", "signal": "BUY",
                "entry": 10.0, "tp": 12.0, "sl": 9.0, "ror": 2.0,
                "chart_path": str(chart)}


class _NoShutdownPersonalService(FakePersonalService):
    def shutdown(self, wait=False):
        return None


def test_scan_uses_model_timeframes_and_stops_immediately_at_three(tmp_path: Path):
    # Higher high-low range gives C19..C10 the ten most volatile ranks; quote
    # volume gives C00..C09 the ten most-traded ranks, so the order alternates.
    tickers = []
    for index in range(20):
        range_size = index + 1
        tickers.append({
            "symbol": f"C{index:02d}USDT",
            "highPrice": str(100 + range_size),
            "lowPrice": "100",
            "quoteVolume": str(20 - index),
            "lastPrice": "100",
        })
    personal = _NoShutdownPersonalService()
    service = FastSignalFinderService(
        project_root=tmp_path,
        ticker_provider=FakeTickerProvider(tickers),
        personal_service=personal,
    )
    try:
        result = service.scan(FastScanRequest(model="test_model", output_dir=str(tmp_path / "out")))
    finally:
        service.shutdown(wait=True)

    assert result["signals_found"] == 3
    assert result["stop_reason"] == "target_reached"
    assert len(personal.calls) == 3
    assert all(signal["chart_status"] == "available" for signal in result["signals"])
    assert all(Path(signal["chart_path"]).is_file() for signal in result["signals"])
    assert [(call["symbol"], call["timeframe"]) for call in personal.calls] == [
        ("C19USDT", "1h"), ("C00USDT", "1h"), ("C18USDT", "1h")
    ]
    assert all(call["timeframe"] in FakePersonalService.available_models["test_model"] for call in personal.calls)
    assert (tmp_path / "out" / "manifest.json").is_file()
    assert (tmp_path / "out" / "signals.csv").is_file()


def test_scan_stops_on_three_alireza_ready_setups_even_when_tp_is_deferred(tmp_path: Path):
    tickers = [{"symbol": f"A{index:02d}USDT", "highPrice": "110", "lowPrice": "100",
                "quoteVolume": str(100-index), "lastPrice": "105"} for index in range(12)]

    class AlirezaPersonalService(FakePersonalService):
        available_models = {"alirezastrategy_shadow": ("4h", "12h", "1d")}

        def find_signal(self, **kwargs):
            self.calls.append(kwargs)
            report = {"direction": "SHORT", "status": "READY", "setup_state": "VALIDATED",
                      "entries": [{"price": 140.0}],
                      "orders": [{"price": 140.0, "status": "PENDING", "order_type": "LIMIT"}],
                      "stop_loss": 148.74, "targets": []}
            fields = _legacy.signal_fields(report)
            chart = Path(kwargs["output_dir"]) / kwargs["model"] / kwargs["symbol"] / kwargs["timeframe"] / "chart.png"
            if kwargs.get("save_chart"):
                chart.parent.mkdir(parents=True, exist_ok=True)
                chart.write_bytes(b"\x89PNG\r\n\x1a\nchart")
            return {"ok": True, "rank_label": "ACTIONABLE", "symbol": kwargs["symbol"],
                    "timeframe": kwargs["timeframe"], "model": kwargs["model"], **fields,
                    "chart_path": str(chart) if chart.is_file() else "",
                    "chart_status": "available" if chart.is_file() else "deferred",
                    "duration_seconds": 0.01}

    personal = AlirezaPersonalService()
    service = FastSignalFinderService(project_root=tmp_path, ticker_provider=FakeTickerProvider(tickers),
                                      personal_service=personal)
    try:
        result = service.scan(FastScanRequest(model="alirezastrategy_shadow", output_dir=str(tmp_path / "alireza-out")))
    finally:
        service.shutdown(wait=True)
    assert result["signals_found"] == 3
    assert result["stop_reason"] == "target_reached"
    screen_calls = [call for call in personal.calls if not call.get("save_chart")]
    chart_calls = [call for call in personal.calls if call.get("save_chart")]
    assert len(screen_calls) == 3
    assert len(chart_calls) == 3
    assert {call["symbol"] for call in screen_calls} == {result["signals"][0]["symbol"]}
    assert all(signal["tp"] is None for signal in result["signals"])
    assert all(signal["target_status"] == "DEFERRED_UNTIL_FILL" for signal in result["signals"])
    assert all(signal["actionability_reason"] == "validated_limit_setup_tp_deferred_until_fill"
               for signal in result["signals"])
    assert [signal["timeframe"] for signal in result["signals"]] == ["4h", "12h", "1d"]
    assert all(signal["chart_status"] == "available" for signal in result["signals"])
    assert result["parallel_timeframe_overhang"] == 0
    assert result["average_attempt_seconds"] == 0.01
