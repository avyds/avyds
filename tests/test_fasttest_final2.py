from pathlib import Path
from signalo.runners.fasttest_final2 import model_weight, normalize_focus, strategy_weight


def test_fundamental_is_disabled_below_four_hours():
    assert model_weight('fundamental', 'ml', '1h') == 0.0
    assert model_weight('fundamental', 'dl', '15m') == 0.0
    assert model_weight('fundamental', 'ml', '4h') > 0.0


def test_technical_and_candle_have_higher_prior_than_indicator():
    assert model_weight('technical', 'ml', '1h') > model_weight('indicator', 'ml', '1h')
    assert model_weight('candle_pattern', 'ml', '1h') > model_weight('indicator', 'ml', '1h')


def test_strategy_weight_is_win_rate_aware():
    assert strategy_weight(.8) > strategy_weight(.5) > strategy_weight(.2)
    assert strategy_weight(.8, passed=False) == 0.0


def test_focus_aliases():
    assert normalize_focus('technical,candle,indi') == ['technical', 'candle_pattern', 'indicator']
