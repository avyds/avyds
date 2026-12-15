"""Controlled geometric fixtures for all 59 patterns – independent of detector code."""
from __future__ import annotations

import numpy as np
import pandas as pd


def _df(o, h, l, c, freq="h"):
    n = len(c)
    return pd.DataFrame({
        "open_time": pd.date_range("2026-01-01", periods=n, freq=freq, tz="UTC"),
        "close_time": pd.date_range("2026-01-01 01:00", periods=n, freq=freq, tz="UTC"),
        "open": np.asarray(o, float),
        "high": np.asarray(h, float),
        "low": np.asarray(l, float),
        "close": np.asarray(c, float),
        "volume": np.ones(n),
    })


def from_close(closes, body=0.4, wick=0.25):
    c = np.asarray(closes, float)
    o = np.r_[c[0], c[:-1]]
    # give pad bars real bodies
    for i in range(len(o)):
        if abs(o[i] - c[i]) < 0.01:
            o[i] = c[i] - body * 0.5
    h = np.maximum(o, c) + wick
    l = np.minimum(o, c) - wick
    return _df(o, h, l, c)


# ===================== CANDLESTICK =====================

def fx_doji():
    closes = list(np.linspace(100, 103, 14)) + [102.0]
    o = [c - 0.6 for c in closes[:-1]] + [102.0]
    h = [c + 0.3 for c in closes[:-1]] + [104.0]
    l = [c - 0.9 for c in closes[:-1]] + [100.0]
    c = closes[:-1] + [102.08]
    return _df(o, h, l, c)

def fx_hammer():
    closes = list(np.linspace(115, 100, 16)) + [100.5]
    o = [c + 0.4 for c in closes[:-1]] + [100.3]
    h = [max(o[i], closes[i]) + 0.15 for i in range(len(closes))]
    l = [min(o[i], closes[i]) - 0.2 for i in range(len(closes))]
    l[-1] = 95.0
    return _df(o, h, l, closes)

def fx_hanging_man():
    closes = list(np.linspace(100, 115, 16)) + [114.5]
    o = [c - 0.3 for c in closes[:-1]] + [114.7]
    h = [max(o[i], closes[i]) + 0.2 for i in range(len(closes))]
    l = [min(o[i], closes[i]) - 0.2 for i in range(len(closes))]
    l[-1] = 110.0
    return _df(o, h, l, closes)

def fx_inverted_hammer():
    closes = list(np.linspace(115, 100, 16)) + [100.4]
    o = [c + 0.3 for c in closes[:-1]] + [100.2]
    h = [max(o[i], closes[i]) + 0.2 for i in range(len(closes))]
    l = [min(o[i], closes[i]) - 0.15 for i in range(len(closes))]
    h[-1] = 105.0
    return _df(o, h, l, closes)

def fx_shooting_star():
    closes = list(np.linspace(100, 115, 16)) + [114.2]
    o = [c - 0.3 for c in closes[:-1]] + [114.5]
    h = [max(o[i], closes[i]) + 0.2 for i in range(len(closes))]
    l = [min(o[i], closes[i]) - 0.15 for i in range(len(closes))]
    h[-1] = 119.0
    return _df(o, h, l, closes)

def fx_bullish_engulfing():
    o = [100]*14 + [102.5, 99.5]
    h = [100.6]*14 + [102.8, 103.5]
    l = [99.4]*14 + [100.8, 99.2]
    c = [100]*14 + [101.0, 103.2]
    return _df(o, h, l, c)

def fx_bearish_engulfing():
    o = [100]*14 + [100.0, 103.5]
    h = [100.6]*14 + [103.8, 103.8]
    l = [99.4]*14 + [99.8, 99.0]
    c = [100]*14 + [103.2, 99.5]
    return _df(o, h, l, c)

def fx_bullish_harami():
    o = [110]*14 + [110.0, 105.2]
    h = [110.5]*14 + [110.3, 106.5]
    l = [109.5]*14 + [104.0, 105.0]
    c = [110]*14 + [104.5, 106.0]
    return _df(o, h, l, c)

def fx_bearish_harami():
    o = [100]*14 + [100.0, 103.8]
    h = [100.5]*14 + [104.5, 104.2]
    l = [99.5]*14 + [99.8, 102.5]
    c = [100]*14 + [104.0, 102.8]
    return _df(o, h, l, c)

def fx_dark_cloud():
    o = [100]*14 + [100.0, 104.5]
    h = [100.5]*14 + [104.2, 105.0]
    l = [99.5]*14 + [99.8, 101.0]
    c = [100]*14 + [103.8, 101.5]
    return _df(o, h, l, c)

def fx_piercing():
    o = [110]*14 + [110.0, 104.0]
    h = [110.5]*14 + [110.3, 108.5]
    l = [109.5]*14 + [104.5, 103.5]
    c = [110]*14 + [105.0, 108.0]
    return _df(o, h, l, c)

def fx_morning_star():
    o = [110]*12 + [108.0, 104.0, 104.5]
    h = [110.5]*12 + [108.3, 104.5, 109.0]
    l = [109.5]*12 + [104.0, 103.2, 104.3]
    c = [110]*12 + [104.2, 103.8, 108.5]
    return _df(o, h, l, c)

def fx_evening_star():
    o = [100]*12 + [100.0, 105.5, 105.0]
    h = [100.5]*12 + [105.2, 106.0, 105.3]
    l = [99.5]*12 + [99.8, 105.0, 101.0]
    c = [100]*12 + [104.8, 105.4, 101.5]
    return _df(o, h, l, c)

def fx_three_white():
    o = [100]*12 + [100.0, 101.8, 103.5]
    h = [100.5]*12 + [102.0, 103.8, 105.2]
    l = [99.5]*12 + [99.9, 101.6, 103.3]
    c = [100]*12 + [101.9, 103.6, 105.0]
    return _df(o, h, l, c)

def fx_three_black():
    o = [110]*12 + [110.0, 107.8, 105.5]
    h = [110.5]*12 + [110.2, 108.0, 105.7]
    l = [109.5]*12 + [107.5, 105.2, 103.0]
    c = [110]*12 + [107.6, 105.3, 103.2]
    return _df(o, h, l, c)

def fx_bullish_marubozu():
    o = [100]*14 + [100.0]
    h = [100.5]*14 + [105.0]
    l = [99.5]*14 + [100.0]
    c = [100]*14 + [105.0]
    return _df(o, h, l, c)

def fx_bearish_marubozu():
    o = [110]*14 + [110.0]
    h = [110.5]*14 + [110.0]
    l = [109.5]*14 + [105.0]
    c = [110]*14 + [105.0]
    return _df(o, h, l, c)

def fx_spinning_top():
    o = list(np.linspace(100, 105, 14)) + [103.0]
    h = [c + 0.3 for c in o[:-1]] + [106.0]
    l = [c - 0.8 for c in o[:-1]] + [100.0]
    c = list(np.linspace(100.5, 105.5, 14)) + [103.4]
    return _df(o, h, l, c)

def fx_dragonfly():
    o = list(np.linspace(100, 105, 14)) + [104.0]
    h = [c + 0.3 for c in o[:-1]] + [104.15]
    l = [c - 0.8 for c in o[:-1]] + [99.0]
    c = list(np.linspace(100.5, 105.5, 14)) + [104.05]
    return _df(o, h, l, c)

def fx_gravestone():
    o = list(np.linspace(100, 105, 14)) + [104.0]
    h = [c + 0.3 for c in o[:-1]] + [109.0]
    l = [c - 0.8 for c in o[:-1]] + [103.9]
    c = list(np.linspace(100.5, 105.5, 14)) + [104.05]
    return _df(o, h, l, c)

def fx_tweezer_top():
    closes = list(np.linspace(100, 112, 16)) + [111.8, 111.2]
    o = [c - 0.4 for c in closes[:-2]] + [111.0, 112.0]
    h = [c + 0.5 for c in closes[:-2]] + [112.5, 112.5]
    l = [c - 0.5 for c in closes[:-2]] + [110.5, 110.5]
    return _df(o, h, l, closes)

def fx_tweezer_bottom():
    closes = list(np.linspace(112, 100, 16)) + [100.2, 100.8]
    o = [c + 0.4 for c in closes[:-2]] + [100.8, 99.8]
    h = [c + 0.5 for c in closes[:-2]] + [101.2, 101.2]
    l = [c - 0.5 for c in closes[:-2]] + [99.5, 99.5]
    return _df(o, h, l, closes)


# ===================== REVERSAL STRUCTURAL =====================

def fx_hs_top():
    """Classic H&S with confirmed swings (left=2,right=2)."""
    # indices carefully spaced so peaks are local max with 2 bars each side
    closes = list(np.linspace(95, 105, 8))
    # LS peak region: bars around idx 10
    closes += [107, 110, 108, 106]          # peak at relative 1
    # trough
    closes += [105, 104]
    # Head
    closes += [108, 114, 118, 114, 109]     # peak middle
    # trough
    closes += [106, 105]
    # RS
    closes += [108, 111, 109, 106]
    # breakdown
    closes += [103, 100, 98, 96]
    c = np.array(closes, float)
    o = np.r_[c[0], c[:-1]]
    h = np.maximum(o, c) + 0.5
    l = np.minimum(o, c) - 0.5
    # amplify peaks
    h[9] = 111.0
    h[15] = 119.5
    h[22] = 112.0
    l[12] = 103.5
    l[18] = 104.0
    return _df(o, h, l, c)

def fx_ihs():
    """Inverse H&S with confirmed swing lows."""
    closes = list(np.linspace(125, 112, 8))
    closes += [110, 106, 108, 110]          # LS low
    closes += [109, 110]
    closes += [108, 102, 98, 102, 108]      # head low
    closes += [109, 110]
    closes += [108, 105, 107, 110]          # RS low
    closes += [112, 115, 118]               # breakout up
    c = np.array(closes, float)
    o = np.r_[c[0], c[:-1]]
    h = np.maximum(o, c) + 0.5
    l = np.minimum(o, c) - 0.5
    l[9] = 105.0
    l[15] = 97.0
    l[22] = 104.5
    h[12] = 111.0
    h[18] = 111.5
    return _df(o, h, l, c)

def fx_double_top():
    closes = list(np.linspace(100, 114, 14))
    # peak1, trough, peak2, decline – peaks at least 6 bars apart
    closes += [116, 115, 113, 111, 112, 115.5, 114, 111, 108, 105]
    closes += list(np.linspace(105, 100, 8))
    c = np.array(closes, float)
    o = np.r_[c[0], c[:-1]]
    h = np.maximum(o, c) + 0.6
    l = np.minimum(o, c) - 0.6
    h[14] = 117.0   # first top
    h[19] = 116.8   # second top (5 bars later -> span 5)
    l[16] = 110.0   # trough
    return _df(o, h, l, c)

def fx_double_bottom():
    closes = list(np.linspace(120, 106, 14))
    closes += [103, 104, 106, 108, 106, 103.5, 105, 108, 111, 114]
    closes += list(np.linspace(114, 118, 6))
    c = np.array(closes, float)
    o = np.r_[c[0], c[:-1]]
    h = np.maximum(o, c) + 0.6
    l = np.minimum(o, c) - 0.6
    l[14] = 102.0
    l[19] = 102.2
    h[16] = 109.0
    return _df(o, h, l, c)

def fx_triple_top():
    closes = list(np.linspace(100, 112, 10))
    # three peaks spaced 5+ bars
    closes += [114, 116, 114, 111]   # peak1
    closes += [110, 112, 116.2, 113, 110]  # peak2
    closes += [109, 112, 116.1, 113, 108]  # peak3
    closes += [105, 102, 100]
    c = np.array(closes, float)
    o = np.r_[c[0], c[:-1]]
    h = np.maximum(o, c) + 0.4
    l = np.minimum(o, c) - 0.4
    h[11] = 117.0
    h[16] = 117.1
    h[21] = 117.0
    l[13] = 109.0
    l[18] = 108.5
    return _df(o, h, l, c)

def fx_triple_bottom():
    closes = list(np.linspace(120, 108, 10))
    closes += [106, 103, 105, 108]          # bottom1
    closes += [107, 104, 102.8, 105, 108]   # bottom2
    closes += [107, 104, 103, 106, 110]     # bottom3
    closes += [112, 115, 118]
    c = np.array(closes, float)
    o = np.r_[c[0], c[:-1]]
    h = np.maximum(o, c) + 0.4
    l = np.minimum(o, c) - 0.4
    l[11] = 102.5
    l[16] = 102.4
    l[21] = 102.5
    h[13] = 109.0
    h[18] = 109.5
    return _df(o, h, l, c)

def fx_rounding_bottom():
    x = np.linspace(-1.2, 1.2, 40)
    closes = 100 + 8 * (x ** 2)  # U shape centered
    # shift so min is in middle
    closes = 110 - 10 * (1 - x**2)
    return from_close(closes, 0.4, 0.3)

def fx_rounding_top():
    x = np.linspace(-1.2, 1.2, 40)
    closes = 100 + 10 * (1 - x**2)  # inverted U
    return from_close(closes, 0.4, 0.3)

def fx_broadening():
    # expanding swings
    closes = [100]
    for i in range(1, 30):
        amp = 1 + i * 0.35
        closes.append(100 + amp * (1 if i % 2 == 0 else -1))
    return from_close(closes, 0.5, 0.4)

def fx_bump_and_run():
    # mild lead-in, steep bump, breakdown
    lead = list(np.linspace(100, 108, 20))
    bump = list(np.linspace(108, 125, 10))
    fall = list(np.linspace(125, 105, 15))
    return from_close(lead + bump + fall, 0.5, 0.4)

def fx_v_bottom():
    closes = list(np.linspace(120, 100, 12)) + list(np.linspace(100, 118, 12))
    return from_close(closes, 0.5, 0.4)

def fx_v_top():
    closes = list(np.linspace(100, 120, 12)) + list(np.linspace(120, 102, 12))
    return from_close(closes, 0.5, 0.4)

def fx_inverse_cup():
    x = np.linspace(-1, 1, 40)
    cup = 100 + 10 * (1 - x**2)  # inverted U
    handle = list(np.linspace(cup[-1], cup[-1] + 1.5, 5))
    z = np.r_[cup, handle, cup[-1] - 4]
    return from_close(z, 0.4, 0.3)


# ===================== CONTINUATION =====================

def fx_bull_flag():
    pole = list(np.linspace(100, 115, 10))
    flag = list(np.linspace(115, 112, 8))
    brk = [116, 117]
    return from_close(pole + flag + brk, 0.4, 0.3)

def fx_bear_flag():
    pole = list(np.linspace(120, 105, 10))
    flag = list(np.linspace(105, 108, 8))
    brk = [104, 102]
    return from_close(pole + flag + brk, 0.4, 0.3)

def fx_bullish_pennant():
    pole = list(np.linspace(100, 118, 10))
    # converging
    pennant = []
    for i in range(8):
        pennant.append(118 - i * 0.3 + (0.8 - i * 0.1) * (1 if i % 2 == 0 else -1))
    brk = [119, 121]
    return from_close(pole + pennant + brk, 0.35, 0.25)

def fx_bearish_pennant():
    pole = list(np.linspace(120, 102, 10))
    pennant = []
    for i in range(8):
        pennant.append(102 + i * 0.3 + (0.8 - i * 0.1) * (1 if i % 2 == 0 else -1))
    brk = [101, 99]
    return from_close(pole + pennant + brk, 0.35, 0.25)

def fx_sym_triangle():
    closes = [100]
    for i in range(1, 25):
        amp = 5 - i * 0.18
        closes.append(100 + amp * (1 if i % 2 == 0 else -1))
    return from_close(closes, 0.4, 0.3)

def fx_asc_triangle():
    # flat highs, rising lows
    closes = []
    for i in range(20):
        if i % 2 == 0:
            closes.append(110)  # resistance
        else:
            closes.append(100 + i * 0.4)
    closes += [111, 113]
    return from_close(closes, 0.4, 0.3)

def fx_desc_triangle():
    closes = []
    for i in range(20):
        if i % 2 == 0:
            closes.append(100)  # support
        else:
            closes.append(112 - i * 0.4)
    closes += [99, 97]
    return from_close(closes, 0.4, 0.3)

def fx_rectangle():
    closes = []
    for i in range(24):
        closes.append(100 if i % 2 == 0 else 108)
    return from_close(closes, 0.4, 0.3)

def fx_asc_channel():
    closes = [100 + i * 0.5 + (1.5 if i % 2 == 0 else -1.5) for i in range(30)]
    return from_close(closes, 0.4, 0.3)

def fx_desc_channel():
    closes = [120 - i * 0.5 + (1.5 if i % 2 == 0 else -1.5) for i in range(30)]
    return from_close(closes, 0.4, 0.3)

def fx_horiz_channel():
    closes = [100 + (2 if i % 2 == 0 else -2) for i in range(30)]
    return from_close(closes, 0.4, 0.3)

def fx_rising_wedge():
    # both rising, converging
    closes = []
    for i in range(25):
        mid = 100 + i * 0.4
        amp = 4 - i * 0.12
        closes.append(mid + amp * (1 if i % 2 == 0 else -1))
    closes += [108, 106]
    return from_close(closes, 0.35, 0.25)

def fx_falling_wedge():
    closes = []
    for i in range(25):
        mid = 120 - i * 0.4
        amp = 4 - i * 0.12
        closes.append(mid + amp * (1 if i % 2 == 0 else -1))
    closes += [110, 112]
    return from_close(closes, 0.35, 0.25)

def fx_broadening_wedge():
    closes = []
    for i in range(25):
        mid = 100
        amp = 2 + i * 0.25
        closes.append(mid + amp * (1 if i % 2 == 0 else -1))
    return from_close(closes, 0.4, 0.3)

def fx_cup_handle():
    x = np.linspace(-1, 1, 42)
    cup = 100 - 12 * (1 - x * x)
    handle = np.array([99.0, 98.2, 97.5, 98.4, 99.1])
    z = np.r_[cup, handle, 104.5]
    o = np.r_[z[0], z[:-1]]
    h = np.maximum(o, z) + 0.3
    l = np.minimum(o, z) - 0.3
    l[-6:-1] = np.minimum(l[-6:-1], handle - 0.5)
    return _df(o, h, l, z)

def fx_measured_move():
    # leg1 up, correction, leg2 up
    leg1 = list(np.linspace(100, 115, 12))
    corr = list(np.linspace(115, 108, 6))
    leg2 = list(np.linspace(108, 122, 12))
    return from_close(leg1 + corr + leg2, 0.4, 0.3)


# ===================== BREAKOUT =====================

def fx_breakout_up():
    # resistance at 110, then break
    closes = []
    for i in range(20):
        closes.append(110 if i % 3 == 0 else 105 + (i % 3))
    closes += [111, 113, 115]
    c = np.array(closes, float)
    o = np.r_[c[0], c[:-1]]
    h = np.maximum(o, c) + 0.5
    l = np.minimum(o, c) - 0.5
    for i in range(0, 20, 3):
        h[i] = 110.5
    return _df(o, h, l, c)

def fx_breakout_retest():
    closes = []
    for i in range(18):
        closes.append(110 if i % 3 == 0 else 106)
    closes += [112, 111, 110.5, 110.2, 113]  # break then retest
    c = np.array(closes, float)
    o = np.r_[c[0], c[:-1]]
    h = np.maximum(o, c) + 0.5
    l = np.minimum(o, c) - 0.5
    return _df(o, h, l, c)

def fx_false_breakout():
    closes = []
    for i in range(18):
        closes.append(110 if i % 3 == 0 else 106)
    closes += [112, 111, 108, 106]  # break then fail
    c = np.array(closes, float)
    o = np.r_[c[0], c[:-1]]
    h = np.maximum(o, c) + 0.5
    l = np.minimum(o, c) - 0.5
    return _df(o, h, l, c)

def fx_bull_trap():
    return fx_false_breakout()

def fx_bear_trap():
    closes = []
    for i in range(18):
        closes.append(100 if i % 3 == 0 else 104)
    closes += [98, 99, 102, 104]  # break down then recover
    c = np.array(closes, float)
    o = np.r_[c[0], c[:-1]]
    h = np.maximum(o, c) + 0.5
    l = np.minimum(o, c) - 0.5
    return _df(o, h, l, c)

def fx_gap():
    o = [100]*14 + [106.0]
    h = [100.8]*14 + [107.0]
    l = [99.2]*14 + [105.8]
    c = [100]*14 + [106.5]
    return _df(o, h, l, c)

def fx_island():
    # gap up into island, gap down out
    closes = list(np.linspace(100, 105, 10))
    # gap up
    closes += [112, 113, 112.5]  # island
    # gap down
    closes += [106, 104, 103]
    c = np.array(closes, float)
    o = np.r_[c[0], c[:-1]]
    h = np.maximum(o, c) + 0.4
    l = np.minimum(o, c) - 0.4
    # force gaps
    l[10] = 111.5  # island low above prev high
    h[9] = 106.0
    h[13] = 107.0  # after island
    l[13] = 105.5
    return _df(o, h, l, c)


# Registry of all fixtures
FIXTURES = {
    "doji": fx_doji, "hammer": fx_hammer, "hanging_man": fx_hanging_man,
    "inverted_hammer": fx_inverted_hammer, "shooting_star": fx_shooting_star,
    "bullish_engulfing": fx_bullish_engulfing, "bearish_engulfing": fx_bearish_engulfing,
    "bullish_harami": fx_bullish_harami, "bearish_harami": fx_bearish_harami,
    "dark_cloud_cover": fx_dark_cloud, "piercing_line": fx_piercing,
    "morning_star": fx_morning_star, "evening_star": fx_evening_star,
    "three_white_soldiers": fx_three_white, "three_black_crows": fx_three_black,
    "bullish_marubozu": fx_bullish_marubozu, "bearish_marubozu": fx_bearish_marubozu,
    "spinning_top": fx_spinning_top, "dragonfly_doji": fx_dragonfly,
    "gravestone_doji": fx_gravestone, "tweezer_top": fx_tweezer_top,
    "tweezer_bottom": fx_tweezer_bottom,
    "head_and_shoulders_top": fx_hs_top, "inverse_head_and_shoulders": fx_ihs,
    "double_top": fx_double_top, "double_bottom": fx_double_bottom,
    "triple_top": fx_triple_top, "triple_bottom": fx_triple_bottom,
    "rounding_bottom": fx_rounding_bottom, "rounding_top": fx_rounding_top,
    "broadening_formation": fx_broadening, "broadening_top": fx_broadening,
    "bump_and_run_reversal": fx_bump_and_run, "v_bottom": fx_v_bottom, "v_top": fx_v_top,
    "inverse_cup_and_handle": fx_inverse_cup,
    "bull_flag": fx_bull_flag, "bear_flag": fx_bear_flag,
    "bullish_pennant": fx_bullish_pennant, "bearish_pennant": fx_bearish_pennant,
    "symmetrical_triangle": fx_sym_triangle, "ascending_triangle": fx_asc_triangle,
    "descending_triangle": fx_desc_triangle, "rectangle": fx_rectangle,
    "ascending_channel": fx_asc_channel, "descending_channel": fx_desc_channel,
    "horizontal_channel": fx_horiz_channel, "rising_wedge": fx_rising_wedge,
    "falling_wedge": fx_falling_wedge, "broadening_wedge": fx_broadening_wedge,
    "cup_and_handle": fx_cup_handle, "measured_move": fx_measured_move,
    "breakout": fx_breakout_up, "breakout_and_retest": fx_breakout_retest,
    "false_breakout": fx_false_breakout, "bull_trap": fx_bull_trap,
    "bear_trap": fx_bear_trap, "gap_patterns": fx_gap, "island_reversal": fx_island,
}

assert len(FIXTURES) == 59, len(FIXTURES)
