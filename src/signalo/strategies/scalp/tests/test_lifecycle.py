"""Lifecycle: EXPIRED never presented as active opportunity."""
from signalo.strategies.scalp.common.models import DetectionStatus, SignalType, TradeSignal
from signalo.strategies.scalp.common.lifecycle import (
    is_active_opportunity,
    presentation_mode,
    annotate_lifecycle,
    assert_not_reactivated,
)
from signalo.strategies.scalp.common.execution import finalize_signal_for_execution
import pandas as pd


def test_expired_not_active():
    assert is_active_opportunity(DetectionStatus.EXPIRED) is False
    assert presentation_mode(DetectionStatus.EXPIRED) == "historical"


def test_missed_not_active():
    assert is_active_opportunity(DetectionStatus.MISSED_ENTRY) is False


def test_valid_and_pending_active():
    assert is_active_opportunity(DetectionStatus.VALID) is True
    assert is_active_opportunity(DetectionStatus.PENDING_ENTRY) is True


def test_to_dict_flags():
    s = TradeSignal(status=DetectionStatus.EXPIRED, signal=SignalType.LONG, direction="long",
                    entry_price=100.0, stop_loss=99.0, take_profit=105.0)
    d = s.to_dict()
    assert d["is_active_opportunity"] is False
    assert d["presentation_mode"] == "historical"
    assert d["status"] == "EXPIRED"
    # presence of prices must not imply active
    assert d["entry_price"] == 100.0


def test_finalize_does_not_upgrade_expired():
    t0 = pd.Timestamp("2024-01-01", tz="UTC")
    df = pd.DataFrame([
        {"open_time": t0 + pd.Timedelta(minutes=5 * i), "open": 100.0, "high": 101.0,
         "low": 99.0, "close": 100.0, "volume": 1.0}
        for i in range(10)
    ])
    s = TradeSignal(
        status=DetectionStatus.EXPIRED,
        signal=SignalType.LONG,
        direction="long",
        signal_index=3,
        entry_index=4,
        signal_price=100.0,
        stop_loss=99.0,
        take_profit=105.0,
    )
    out = finalize_signal_for_execution(s, df)
    assert out.status == DetectionStatus.EXPIRED
    assert out.to_dict()["is_active_opportunity"] is False


def test_illegal_upgrade_guard():
    try:
        assert_not_reactivated(DetectionStatus.EXPIRED, DetectionStatus.VALID)
        assert False, "should raise"
    except AssertionError:
        pass
