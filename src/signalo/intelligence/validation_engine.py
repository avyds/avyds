from .data_quality import assess_data_quality
from .target_engine import build_targets
from .walk_forward import walk_forward_splits

def validate(df): return {"data_quality":assess_data_quality(df).to_dict(),"target_columns":list(build_targets(df).columns),"walk_forward_folds":len(walk_forward_splits(len(df),max(1,len(df)//2),max(1,len(df)//10)))}
