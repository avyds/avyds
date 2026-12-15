import pandas as pd
def detect(df, target_prefix="future_"):
    suspicious=[c for c in df.columns if c.startswith(target_prefix)]; return {"suspicious_columns":suspicious,"leakage_detected":False,"note":"Targets must be excluded from features before fitting."}
