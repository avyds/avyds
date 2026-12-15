from .config import DEFAULT_EMERGENCY_MONTHS
def emergency_analysis(i,expenses,risk):
 key=risk["label"]; months=DEFAULT_EMERGENCY_MONTHS[key]; target=expenses["total_monthly"]*months; gap=max(0,target-i.emergency_fund); return {"months_target":months,"target":target,"current":i.emergency_fund,"gap":gap,"complete":gap<=0,"priority":"complete_reserve_before_investing" if gap>0 else "maintain_reserve","currency":i.currency}
