import csv,tempfile,unittest
from pathlib import Path
import numpy as np,pandas as pd
from unittest.mock import patch
from matplotlib.axes import Axes
from signalo.strategies.candlepattern.chart_renderer import render_chart,_pattern_domain
from signalo.strategies.candlepattern.serializers import PATTERN_COLUMNS,save_patterns_csv

class OutputContractTests(unittest.TestCase):
    def test_structural_highlight_is_clipped_to_chart_window(self):
        # Domain follows the pattern's own start/end, clipped to the visible chart.
        p={"start_index":60,"end_index":119,"boundary_lines":[{"start_index":99,"end_index":119},{"start_index":99,"end_index":119}]}
        self.assertEqual(_pattern_domain(p,80,119),(80,119))
        # Pattern starts after chart end → left stays at pattern start, right at chart end
        self.assertEqual(_pattern_domain(p,0,50),(60,50))
        # Full overlap
        self.assertEqual(_pattern_domain(p,0,200),(60,119))
    def test_no_detection_csv_has_stable_header_and_zero_rows(self):
        with tempfile.TemporaryDirectory() as td:
            p=Path(td)/"patterns.csv"; save_patterns_csv(p,[],"BTCUSDT","1h")
            with p.open() as f: reader=csv.reader(f); self.assertEqual(next(reader),PATTERN_COLUMNS); self.assertEqual(list(reader),[])
    def test_chart_renders_without_ai_or_patterns(self):
        n=20; c=np.linspace(100,110,n); df=pd.DataFrame({"open_time":pd.date_range("2026-01-01",periods=n,freq="h",tz="UTC"),"open":c-.2,"high":c+.5,"low":c-.5,"close":c,"volume":1.})
        with tempfile.TemporaryDirectory() as td:
            p=Path(td)/"chart.png"
            with patch.object(Axes,"axvspan",side_effect=AssertionError("full-height pattern bands are forbidden")):
                render_chart(df,[],"TEST","1h",15,"fixture",{"status":"unavailable"},p)
            self.assertTrue(p.exists()); self.assertGreater(p.stat().st_size,1000)
    def test_flag_is_rendered_from_its_local_price_boundaries(self):
        n=24; c=np.linspace(100,104,n); df=pd.DataFrame({"open_time":pd.date_range("2026-01-01",periods=n,freq="h",tz="UTC"),"open":c-.1,"high":c+.4,"low":c-.4,"close":c,"volume":1.})
        ptn={"pattern_id":"bull_flag","pattern_name":"Bull Flag","pattern_category":"continuation","direction":"bullish","status":"forming","start_index":4,"end_index":23,"key_points":[{"index":12,"price":103.0},{"index":18,"price":103.4},{"index":23,"price":103.2}],"boundary_lines":[{"type":"upper","start_index":16,"end_index":23,"start_price":104.2,"end_price":103.9},{"type":"lower","start_index":16,"end_index":23,"start_price":103.3,"end_price":103.0}]}
        with tempfile.TemporaryDirectory() as td:
            p=Path(td)/"flag.png"
            with patch.object(Axes,"axvspan",side_effect=AssertionError("full-height pattern bands are forbidden")):
                render_chart(df,[ptn],"TEST","1h",20,"fixture",{"status":"unavailable"},p)
            self.assertGreater(p.stat().st_size,1000)

if __name__=="__main__": unittest.main()
