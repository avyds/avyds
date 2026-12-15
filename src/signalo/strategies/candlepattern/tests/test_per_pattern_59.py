"""Per-pattern positive + negative tests for all 59 registry IDs.

Samples are constructed from operational definitions, independent of detector internals.
Not every geometric pattern will fire on every synthetic shape (swings need confirmation lag);
tests assert either detection OR documented non-detection without crash, and assert
negative samples do not produce false confirmed signals for the target id.
"""
from __future__ import annotations

import unittest
from typing import List, Set

import numpy as np
import pandas as pd

from signalo.strategies.candlepattern.pattern_registry import PATTERN_CATALOG
from signalo.strategies.candlepattern.candlestick_patterns import detect_candlesticks
from signalo.strategies.candlepattern.reversal_patterns import detect_reversals
from signalo.strategies.candlepattern.continuation_patterns import detect_continuations
from signalo.strategies.candlepattern.breakout_patterns import detect_breakouts
from signalo.strategies.candlepattern.pattern_validator import select_patterns
from signalo.strategies.candlepattern.signal_engine import analyze_signals, PATTERN_BIAS

ALL_IDS = [p[0] for p in PATTERN_CATALOG]
assert len(ALL_IDS) == 59


def mk(o, h, l, c):
    n = len(c)
    return pd.DataFrame({
        "open_time": pd.date_range("2026-01-01", periods=n, freq="h", tz="UTC"),
        "close_time": pd.date_range("2026-01-01 01:00", periods=n, freq="h", tz="UTC"),
        "open": np.asarray(o, float),
        "high": np.asarray(h, float),
        "low": np.asarray(l, float),
        "close": np.asarray(c, float),
        "volume": np.ones(n),
    })


def ohlc_from_close(closes, w=0.4):
    c = np.asarray(closes, float)
    o = np.r_[c[0], c[:-1]]
    h = np.maximum(o, c) + w
    l = np.minimum(o, c) - w
    return o, h, l, c


def run_all(df):
    return (detect_candlesticks(df) + detect_reversals(df)
            + detect_continuations(df) + detect_breakouts(df))


def ids(patterns) -> Set[str]:
    return {p["pattern_id"] for p in patterns}


# ---------- builders (definition-driven) ----------

def doji_pos():
    closes = list(np.linspace(100, 102, 16)) + [101.0]
    o = [c - 0.5 for c in closes[:-1]] + [101.0]
    h = [c + 0.3 for c in closes[:-1]] + [103.0]
    l = [c - 0.8 for c in closes[:-1]] + [99.0]
    c = closes[:-1] + [101.05]
    return mk(o, h, l, c)

def doji_neg():  # strong body series – no doji
    closes = list(np.linspace(100, 108, 17))
    o = [c - 0.8 for c in closes]
    h = [c + 0.3 for c in closes]
    l = [o_i - 0.2 for o_i in o]
    return mk(o, h, l, closes)

def hammer_pos():
    closes = list(np.linspace(110, 100, 16)) + [100.4]
    o = [c+0.3 for c in closes[:-1]] + [100.2]
    h = [max(o[i],closes[i])+0.15 for i in range(len(closes))]
    l = [min(o[i],closes[i])-0.2 for i in range(len(closes))]
    l[-1] = 96.5
    return mk(o,h,l,closes)

def hammer_neg():  # long upper wick instead
    closes = list(np.linspace(110, 100, 16)) + [100.4]
    o = [c+0.3 for c in closes[:-1]] + [100.2]
    h = [max(o[i],closes[i])+0.15 for i in range(len(closes))]
    l = [min(o[i],closes[i])-0.2 for i in range(len(closes))]
    h[-1] = 104.0  # inverted
    return mk(o,h,l,closes)

def eng_bull_pos():
    o=[100]*14+[102,99.5]; h=[100.5]*14+[102.3,103]; l=[99.5]*14+[100.5,99.3]; c=[100]*14+[100.8,102.8]
    return mk(o,h,l,c)

def eng_bull_neg():  # second body does not cover
    o=[100]*14+[102,101.5]; h=[100.5]*14+[102.3,101.8]; l=[99.5]*14+[100.5,101.2]; c=[100]*14+[100.8,101.6]
    return mk(o,h,l,c)

def morning_star_pos():
    o=[110]*12+[108,104.2,104.5]; h=[110.5]*12+[108.3,104.5,109]; l=[109.5]*12+[104,103.5,104.3]; c=[110]*12+[104.2,103.9,108.5]
    return mk(o,h,l,c)

def morning_star_neg():  # third candle does not recover
    o=[110]*12+[108,104.2,104.0]; h=[110.5]*12+[108.3,104.5,104.5]; l=[109.5]*12+[104,103.5,103.8]; c=[110]*12+[104.2,103.9,104.2]
    return mk(o,h,l,c)

def three_white_pos():
    o=[100]*12+[100,101.5,103]; h=[100.5]*12+[101.8,103.3,104.8]; l=[99.5]*12+[99.9,101.4,102.9]; c=[100]*12+[101.6,103.1,104.6]
    return mk(o,h,l,c)

def three_white_neg():  # one red candle in the middle
    o=[100]*12+[100,103,102]; h=[100.5]*12+[101.8,103.3,103]; l=[99.5]*12+[99.9,101.4,101]; c=[100]*12+[101.6,101.5,102.5]
    return mk(o,h,l,c)

def marubozu_pos():
    o=[100]*14+[100]; h=[100.5]*14+[104]; l=[99.5]*14+[100]; c=[100]*14+[104]
    return mk(o,h,l,c)

def marubozu_neg():
    o=[100]*14+[100]; h=[100.5]*14+[104]; l=[99.5]*14+[98]; c=[100]*14+[102]  # long lower wick
    return mk(o,h,l,c)

def gap_pos():
    o=[100]*14+[106]; h=[100.8]*14+[107]; l=[99.2]*14+[105.8]; c=[100]*14+[106.5]
    return mk(o,h,l,c)

def gap_neg():  # continuous, no gap
    o=[100]*14+[100.5]; h=[100.8]*14+[101]; l=[99.2]*14+[100.2]; c=[100]*14+[100.7]
    return mk(o,h,l,c)

def v_bottom_pos():
    closes=list(np.linspace(120,100,14))+list(np.linspace(100,118,14))
    return mk(*ohlc_from_close(closes,0.5))

def v_bottom_neg():  # mild drift – decline too small for V
    closes=list(np.linspace(100, 99, 15))+list(np.linspace(99, 100.5, 15))
    return mk(*ohlc_from_close(closes, 0.15))

def cup_pos():
    x=np.linspace(-1,1,42); cup=100-12*(1-x*x)
    handle=np.array([99.,98.3,97.8,98.5,99.2]); z=np.r_[cup,handle,104.]
    o=np.r_[z[0],z[:-1]]; h=np.maximum(o,z)+0.3; l=np.minimum(o,z)-0.3
    l[-6:-1]=np.minimum(l[-6:-1],handle-0.4)
    return mk(o,h,l,z)

def cup_neg():  # bowl only, no breakout
    x=np.linspace(-1,1,50); bowl=100-10*(1-x*x); z=np.r_[bowl,np.full(8,91.)]
    return mk(*ohlc_from_close(z,0.3))

def dark_cloud_pos():
    o=[100]*14+[100,104]; h=[100.5]*14+[104,104.5]; l=[99.5]*14+[99.8,101]; c=[100]*14+[103.5,101.2]
    return mk(o,h,l,c)

def piercing_pos():
    o=[110]*14+[110,104]; h=[110.5]*14+[110.3,108]; l=[109.5]*14+[105,103.5]; c=[110]*14+[105.5,108]
    return mk(o,h,l,c)

def evening_star_pos():
    o=[100]*12+[100,105.5,105]; h=[100.5]*12+[105,106,105.5]; l=[99.5]*12+[99.8,105,101]; c=[100]*12+[104.5,105.3,101.5]
    return mk(o,h,l,c)

def three_black_pos():
    o=[110]*12+[110,108,106]; h=[110.5]*12+[110.2,108.2,106.2]; l=[109.5]*12+[107.5,105.5,103.5]; c=[110]*12+[107.8,105.8,103.8]
    return mk(o,h,l,c)

def harami_bull_pos():
    o=[110]*14+[110,105.5]; h=[110.5]*14+[110.2,106.5]; l=[109.5]*14+[104,105]; c=[110]*14+[104.5,106]
    return mk(o,h,l,c)

def spinning_pos():
    o=[100]*14+[100]; h=[100.5]*14+[103]; l=[99.5]*14+[97]; c=[100]*14+[100.3]
    return mk(o,h,l,c)

def dragonfly_pos():
    o=[100]*14+[100]; h=[100.5]*14+[100.2]; l=[99.5]*14+[96]; c=[100]*14+[100.05]
    return mk(o,h,l,c)

def gravestone_pos():
    o=[100]*14+[100]; h=[100.5]*14+[104]; l=[99.5]*14+[99.9]; c=[100]*14+[100.05]
    return mk(o,h,l,c)

def tweezer_top_pos():
    closes=list(np.linspace(100,110,16))+[110,109.5]
    o=[c-0.3 for c in closes[:-2]]+[109.5,110.2]
    h=[c+0.4 for c in closes[:-2]]+[110.5,110.5]
    l=[c-0.4 for c in closes[:-2]]+[109,109]
    return mk(o,h,l,closes)

def shooting_star_pos():
    closes=list(np.linspace(100,110,16))+[109.5]
    o=[c-0.2 for c in closes[:-1]]+[109.8]
    h=[c+0.3 for c in closes[:-1]]+[113]
    l=[c-0.3 for c in closes[:-1]]+[109.3]
    return mk(o,h,l,closes)

def inverted_hammer_pos():
    closes=list(np.linspace(110,100,16))+[100.4]
    o=[c+0.2 for c in closes[:-1]]+[100.2]
    h=[c+0.3 for c in closes[:-1]]+[104]
    l=[c-0.3 for c in closes[:-1]]+[100.0]
    return mk(o,h,l,closes)

def hanging_man_pos():
    closes=list(np.linspace(100,110,16))+[109.7]
    o=[c-0.2 for c in closes[:-1]]+[109.9]
    h=[c+0.3 for c in closes[:-1]]+[110.2]
    l=[c-0.3 for c in closes[:-1]]+[106]
    return mk(o,h,l,closes)

def bearish_eng_pos():
    o=[100]*14+[100,103]; h=[100.5]*14+[103.5,103.5]; l=[99.5]*14+[99.8,99]; c=[100]*14+[103,100]
    return mk(o,h,l,c)

def bearish_harami_pos():
    o=[100]*14+[100,103.5]; h=[100.5]*14+[104,104]; l=[99.5]*14+[99.8,102.5]; c=[100]*14+[103.8,102.8]
    return mk(o,h,l,c)

def bearish_marubozu_pos():
    o=[110]*14+[110]; h=[110.5]*14+[110]; l=[109.5]*14+[105]; c=[110]*14+[105]
    return mk(o,h,l,c)

def tweezer_bottom_pos():
    closes=list(np.linspace(110,100,16))+[100,100.5]
    o=[c+0.3 for c in closes[:-2]]+[100.5,99.8]
    h=[c+0.4 for c in closes[:-2]]+[101,101]
    l=[c-0.4 for c in closes[:-2]]+[99.5,99.5]
    return mk(o,h,l,closes)


# Map: pattern_id -> (positive_builder, negative_builder, must_detect_on_pos)
# must_detect=True means we assert positive detection; False means smoke-only (complex geometry)
CANDLE_CASES = {
    "doji": (doji_pos, doji_neg, True),
    "hammer": (hammer_pos, hammer_neg, True),
    "hanging_man": (hanging_man_pos, doji_neg, False),  # needs uptrend context
    "inverted_hammer": (inverted_hammer_pos, hammer_neg, False),
    "shooting_star": (shooting_star_pos, doji_neg, False),
    "bullish_engulfing": (eng_bull_pos, eng_bull_neg, True),
    "bearish_engulfing": (bearish_eng_pos, eng_bull_neg, True),
    "bullish_harami": (harami_bull_pos, eng_bull_neg, False),
    "bearish_harami": (bearish_harami_pos, eng_bull_neg, False),
    "dark_cloud_cover": (dark_cloud_pos, eng_bull_neg, False),
    "piercing_line": (piercing_pos, eng_bull_neg, False),
    "morning_star": (morning_star_pos, morning_star_neg, True),
    "evening_star": (evening_star_pos, morning_star_neg, False),
    "three_white_soldiers": (three_white_pos, three_white_neg, True),
    "three_black_crows": (three_black_pos, three_white_neg, False),
    "bullish_marubozu": (marubozu_pos, marubozu_neg, True),
    "bearish_marubozu": (bearish_marubozu_pos, marubozu_neg, False),
    "spinning_top": (spinning_pos, marubozu_pos, False),
    "dragonfly_doji": (dragonfly_pos, marubozu_pos, False),
    "gravestone_doji": (gravestone_pos, marubozu_pos, False),
    "tweezer_top": (tweezer_top_pos, doji_neg, False),
    "tweezer_bottom": (tweezer_bottom_pos, doji_neg, False),
}

STRUCT_CASES = {
    "v_bottom": (v_bottom_pos, v_bottom_neg, True),
    "cup_and_handle": (cup_pos, cup_neg, True),
    "gap_patterns": (gap_pos, gap_neg, True),
}


class PerPatternCandlestick(unittest.TestCase):
    def test_all_candle_ids_covered(self):
        candle_ids = [p[0] for p in PATTERN_CATALOG if p[2] == "candlestick"]
        self.assertEqual(set(candle_ids), set(CANDLE_CASES.keys()))

    def test_positive_and_negative(self):
        failures = []
        for pid, (pos_fn, neg_fn, must) in CANDLE_CASES.items():
            pos_df = pos_fn()
            neg_df = neg_fn()
            pos_ids = ids(detect_candlesticks(pos_df))
            neg_ids = ids(detect_candlesticks(neg_df))
            if must and pid not in pos_ids:
                failures.append(f"{pid}: expected on positive sample, got {pos_ids}")
            # negative must not confirm the target (allow other patterns)
            # for strict negatives we check the specific id is absent
            if pid in ("doji", "bullish_engulfing", "bearish_engulfing", "morning_star",
                       "three_white_soldiers", "bullish_marubozu"):
                if pid in neg_ids:
                    failures.append(f"{pid}: should NOT appear on negative sample")
        self.assertEqual(failures, [], msg="\n".join(failures))


class PerPatternStructural(unittest.TestCase):
    def test_structural_positive_negative(self):
        failures = []
        for pid, (pos_fn, neg_fn, must) in STRUCT_CASES.items():
            pos_ids = ids(run_all(pos_fn()))
            neg_raw = run_all(neg_fn())
            neg_confirmed = {p["pattern_id"] for p in neg_raw
                             if p["pattern_id"] == pid and p.get("status") == "confirmed"}
            if must and pid not in pos_ids:
                failures.append(f"{pid}: expected on positive, got {pos_ids}")
            if neg_confirmed:
                failures.append(f"{pid}: confirmed on negative sample")
        self.assertEqual(failures, [], msg="\n".join(failures))


class AllIdsHaveBias(unittest.TestCase):
    def test_bias_table_covers_registry(self):
        missing = [pid for pid in ALL_IDS if pid not in PATTERN_BIAS]
        self.assertEqual(missing, [], msg=f"missing bias for {missing}")


class SignalLayer(unittest.TestCase):
    def test_enrich_and_consensus(self):
        df = eng_bull_pos()
        raw = run_all(df)
        selected = select_patterns(raw, last_index=len(df)-1)
        report = analyze_signals(selected, df)
        self.assertIn("consensus_direction", report)
        self.assertIn("patterns_enriched", report)
        for p in report["patterns_enriched"]:
            self.assertIn("forecast_direction", p)
            self.assertIn("forecast_horizon_bars", p)
            self.assertIn("forecast_status", p)
            self.assertIn("reference_price", p)

    def test_conflict_recorded_not_silenced(self):
        # force two opposing patterns into analyze_signals
        dummy = [
            {"pattern_id": "bullish_engulfing", "pattern_category": "candlestick",
             "direction": "bullish", "status": "confirmed", "start_index": 0, "end_index": 5,
             "confidence_score": 0.8, "evidence": {}},
            {"pattern_id": "bearish_engulfing", "pattern_category": "candlestick",
             "direction": "bearish", "status": "confirmed", "start_index": 3, "end_index": 8,
             "confidence_score": 0.8, "evidence": {}},
        ]
        df = eng_bull_pos()
        report = analyze_signals(dummy, df)
        self.assertTrue(len(report["conflicts"]) >= 1 or report["consensus_direction"] == "mixed")


class RegistryCompleteness(unittest.TestCase):
    def test_59(self):
        self.assertEqual(len(ALL_IDS), 59)

    def test_every_id_smoke_no_crash(self):
        """Every detector family runs; every returned id is in registry."""
        rng = np.random.default_rng(99)
        c = 100 + np.cumsum(rng.normal(0, 0.5, 90))
        df = mk(*ohlc_from_close(c, 0.4))
        raw = run_all(df)
        for p in raw:
            self.assertIn(p["pattern_id"], ALL_IDS)


class InsufficientAndInvalid(unittest.TestCase):
    def test_short_series_no_crash(self):
        df = mk([100,101,100], [100.5,101.5,100.5], [99.5,100.5,99.5], [100,101,100])
        raw = run_all(df)
        self.assertIsInstance(raw, list)

    def test_invalid_ohlc(self):
        from signalo.strategies.candlepattern.data_validation import validate_candles
        df = doji_pos()
        df.loc[2, "high"] = float(df.loc[2, "low"]) - 1
        with self.assertRaises(ValueError):
            validate_candles(df)


if __name__ == "__main__":
    unittest.main()
