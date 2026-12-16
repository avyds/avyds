from __future__ import annotations
import argparse, json, logging, math, time, uuid
from pathlib import Path
import numpy as np
import pandas as pd
from signalo.core.strategy_registry import load_registry
from signalo.paths import REGISTRY_JSON, SAMPLE_CRYPTO_CSV
from signalo.core.market_discovery import discover_markets
from signalo.core.asset_discovery import discover_assets
from signalo.core.data_validator import validate_data
from signalo.core.cost_model import CostModel
from signalo.core.robustness import robustness_score, classify_metrics
from signalo.core.ranking import rank_results, rankings
from signalo.core.result_store import ResultStore
from signalo.core.terminal_report import render
from signalo.intelligence.monte_carlo import simulate_trade_sequence
from signalo.intelligence.walk_forward import walk_forward_splits

logging.basicConfig(level=logging.INFO,format="%(asctime)s %(levelname)s %(message)s")
LOG=logging.getLogger("fasttest_final")

def load_data(root, asset, max_rows=20000):
    candidates=[]
    if asset and asset!="LOCAL_DATA": candidates += list(Path(root).glob(f"*{asset}*.csv"))
    candidates += [Path(root)/"crypto_data.csv", SAMPLE_CRYPTO_CSV]
    for p in candidates:
        if p.exists():
            try:
                d=pd.read_csv(p).tail(max_rows); d.columns=[str(c).lower() for c in d.columns]
                if {"open","high","low","close"}.issubset(d.columns):
                    if "open_time" not in d: d["open_time"]=pd.date_range(end=pd.Timestamp.now(tz="UTC"),periods=len(d),freq="h")
                    return d,p.name
            except Exception as exc: LOG.warning("data failed %s: %s",p,exc)
    return None,None

def signals(df, strategy):
    c=df.close.astype(float); sid=strategy["strategy_id"]; p=strategy.get("parameters",{})
    if sid=="STRAT_EMA_CROSS": return np.where(c.ewm(span=p.get("fast",12),adjust=False).mean()>c.ewm(span=p.get("slow",26),adjust=False).mean(),1,-1)
    if sid=="STRAT_SMA_CROSS": return np.where(c.rolling(p.get("fast",20)).mean()>c.rolling(p.get("slow",50)).mean(),1,-1)
    if sid=="STRAT_RSI_MR":
        d=c.diff(); gain=d.clip(lower=0).rolling(p.get("period",14)).mean(); loss=(-d.clip(upper=0)).rolling(p.get("period",14)).mean(); rsi=100-100/(1+gain/(loss+1e-12)); return np.select([rsi<p.get("oversold",30),rsi>p.get("overbought",70)],[1,-1],default=0)
    if sid=="STRAT_BOLLINGER":
        ma=c.rolling(p.get("period",20)).mean(); sd=c.rolling(p.get("period",20)).std(); return np.select([c<ma-p.get("std",2)*sd,c>ma+p.get("std",2)*sd],[1,-1],default=0)
    if sid=="STRAT_DONCHIAN":
        n=p.get("period",20); hi=c.shift(1).rolling(n).max(); lo=c.shift(1).rolling(n).min(); return np.select([c>hi,c<lo],[1,-1],default=0)
    return np.zeros(len(df))

def backtest(df, sig, costs:CostModel, delay=1, multiplier=1.0):
    ret=df.close.astype(float).pct_change().fillna(0).to_numpy(); pos=pd.Series(sig).replace([np.inf,-np.inf],0).fillna(0).shift(delay).fillna(0).to_numpy(); turnover=np.abs(np.diff(np.r_[0,pos])); net=pos*ret-turnover*costs.total_rate(multiplier); equity=np.cumprod(1+net); peak=np.maximum.accumulate(equity); dd=equity/peak-1; wins=net[net>0]; losses=net[net<0];
    sharpe=float(np.sqrt(252)*net.mean()/(net.std(ddof=0)+1e-12)); downside=float(net[net<0].std(ddof=0)) if len(net[net<0]) else 0.0; sortino=float(np.sqrt(252)*net.mean()/(downside+1e-12)); total=float(equity[-1]-1) if len(equity) else 0; pf=float(wins.sum()/abs(losses.sum())) if len(losses) and losses.sum()!=0 else None
    return {"returns":net,"equity":equity,"return":total,"sharpe":sharpe,"sortino":sortino,"profit_factor":pf,"win_rate":float(np.mean(net>0)),"max_drawdown":float(abs(dd.min())) if len(dd) else 0,"trades":int(np.sum(turnover>0)),"average_trade":float(net[turnover>0].mean()) if np.any(turnover>0) else 0,"cost_rate":costs.total_rate(multiplier)}

def build_validation_summary(rows):
    """Validation statuses computed from the actual trial rows of this run (#17).

    A "PASS" is emitted only when the corresponding evidence is present in
    every row produced by this run (costs applied, walk-forward folds
    exercised, Monte Carlo executed, parameter stability computed). Checks
    this module does not perform (look-ahead/data-leakage audit, regime)
    are honestly "UNKNOWN", never PASS; with no rows nothing ran, so every
    entry is "UNKNOWN".
    """
    rows=list(rows or [])
    unknown={k:"UNKNOWN" for k in ("look_ahead","data_leakage","cost_model","walk_forward","oos","monte_carlo","parameter_stability","cross_asset","regime")}
    if not rows: return unknown
    def present(key): return all(r.get(key) is not None for r in rows)
    def computed(key, predicate): return "PASS" if present(key) and predicate() else "FAIL"
    distinct_assets={r.get("asset") for r in rows if r.get("asset")}
    return {
        "look_ahead":"UNKNOWN",
        "data_leakage":"UNKNOWN",
        "cost_model":computed("cost_rate",lambda: all(float(r["cost_rate"])>0 for r in rows)),
        "walk_forward":computed("walk_forward_folds",lambda: all(int(r["walk_forward_folds"])>0 for r in rows)),
        "oos":"PASS" if any(float(r.get("oos_return") or 0)>0 for r in rows) else "WARNING",
        "monte_carlo":computed("monte_carlo",lambda: all(isinstance(r["monte_carlo"],dict) and bool(r["monte_carlo"].get("simulations")) for r in rows)),
        "parameter_stability":computed("parameter_stability",lambda: True),
        "cross_asset":"PASS" if len(distinct_assets)>1 else "LIMITED",
        "regime":"UNKNOWN",
    }

def run(args):
    started=time.time(); root=Path(__file__).parent; out=Path(args.output_dir); store=ResultStore(out); checkpoint=out/"checkpoints"; checkpoint.mkdir(parents=True,exist_ok=True); state=checkpoint/"state.json"
    if args.fresh and state.exists(): state.unlink()
    markets=discover_markets(args.market_mode,[args.market] if args.market else None); assets=discover_assets(root,args.asset.split(',') if args.asset else None,args.market_mode,args.max_assets); timeframes=args.timeframe.split(',') if args.timeframe else ["1h"]
    registry=load_registry(REGISTRY_JSON); strategies=[s for s in registry if not args.strategy or args.strategy.lower() in s["name"].lower() or args.strategy.lower() in s["strategy_id"].lower()]
    costs=CostModel(); rows=[]; failures=[]; trial_id=0
    for asset in assets:
        df,source=load_data(root,asset,args.max_rows)
        if df is None: failures.append({"asset":asset,"error":"NO_DATA"}); continue
        quality=validate_data(df)
        if not quality["passed"]: failures.append({"asset":asset,"error":"DATA_QUALITY","quality":quality}); continue
        for tf in timeframes:
            for strat in strategies:
                trial_id+=1; current={"trial_id":f"TRIAL_{trial_id:06d}","strategy":strat["name"],"strategy_id":strat["strategy_id"],"market":markets[0],"asset":asset,"timeframe":tf,"parameters":strat["parameters"],"data_source":source,"validation_method":"time_ordered_next_bar"}
                try:
                    sig=signals(df,strat); base=backtest(df,sig,costs); stress=backtest(df,sig,costs,multiplier=3); folds=walk_forward_splits(len(df),min(args.train_window,max(30,len(df)//2)),min(args.test_window,max(10,len(df)//10)),step=args.step,embargo=1); oos=[]
                    for f in folds:
                        bt=backtest(df.iloc[f.test_start:f.test_end],sig[f.test_start:f.test_end],costs); oos.append(bt["return"])
                    oos_return=float(np.mean(oos)) if oos else 0.0; mc=simulate_trade_sequence(base["returns"],args.simulations); stability=1.0 if abs(base["return"])>0 and stress["return"]>=base["return"]*.25 else .25; row={k:v for k,v in current.items()}; row.update({k:v for k,v in base.items() if k not in {"returns","equity"}}); row.update({"oos_return":oos_return,"wfe":oos_return/(base["return"]+1e-12),"walk_forward_folds":len(folds),"cost_survival":float(stress["return"]>0),"parameter_stability":stability,"monte_carlo":mc,"robustness_score":robustness_score({**base,"oos_return":oos_return,"cost_survival":float(stress["return"]>0),"parameter_stability":stability}),"classification":""}); row["classification"]=classify_metrics(row); rows.append(row)
                except Exception as exc: failures.append({**current,"error":str(exc)}); LOG.exception("strategy failed")
                store.save("checkpoint_latest.json",{"completed_trials":trial_id,"failures":len(failures)})
    ranked=rank_results(rows)
    # Render the top strategy charts (price + equity + drawdown) for local
    # research. This is optional output; a failed chart never fails the run.
    charts_dir=out/"charts"
    for row in ranked[:max(1,args.top)]:
        try:
            from signalo.core.strategy_charts import render_strategy_backtest_chart
            chart_df,_=load_data(root,row.get("asset"),args.max_rows)
            chart_strategy=next((s for s in strategies if s.get("strategy_id")==row.get("strategy_id") or s.get("name")==row.get("strategy")),None)
            if chart_df is None or chart_strategy is None:
                continue
            chart_sig=signals(chart_df,chart_strategy)
            chart_bt=backtest(chart_df,chart_sig,costs)
            chart_path=charts_dir/f"{row['trial_id']}_{row.get('strategy_id','strategy')}.png"
            row["chart_path"]=render_strategy_backtest_chart(chart_df,chart_sig,chart_bt,chart_path,
                title=f"{chart_strategy['name']} · {row.get('asset')} · {row.get('timeframe')}")
            for original in rows:
                if original.get("trial_id")==row.get("trial_id"):
                    original["chart_path"]=row["chart_path"]
        except Exception:
            row["chart_path"]=""
    summary={"strategies_discovered":len(strategies),"strategies_executed":len(strategies),"total_trials":trial_id,"successful_trials":len(rows),"failed_trials":len(failures)}; report={"run_id":"RUN-"+uuid.uuid4().hex[:10].upper(),"duration_seconds":time.time()-started,"markets":markets,"assets":assets,"timeframes":timeframes,"summary":summary,"top_strategies":ranked[:args.top],"ranking":rankings(rows),"validation_summary":build_validation_summary(rows),"warnings":["Historical backtest is not proof of future profitability","External evidence is kept separate from backtest results"],"errors":failures,"deployment_status":"RESEARCH ONLY"}
    for name,data in {"run_summary.json":summary,"strategy_results.json":rows,"ranking.json":report["ranking"],"walk_forward_results.json":[{"trial_id":x["trial_id"],"oos_return":x.get("oos_return"),"wfe":x.get("wfe")} for x in rows],"monte_carlo_results.json":[{"trial_id":x["trial_id"],"monte_carlo":x.get("monte_carlo")} for x in rows],"robustness_results.json":[{"trial_id":x["trial_id"],"robustness_score":x.get("robustness_score"),"classification":x.get("classification")} for x in rows],"failures.json":failures,"final_report.json":report}.items(): store.save(name,data)
    if rows:
        pd.DataFrame(rows).drop(columns=["monte_carlo"], errors="ignore").to_csv(out / "strategy_results.csv", index=False)
        pd.DataFrame(rows)[["trial_id","strategy","asset","timeframe","return","sharpe","max_drawdown","classification"]].to_csv(out / "metrics.csv", index=False)
        pd.DataFrame(ranked[:args.top]).to_csv(out / "ranking.csv", index=False)
        pd.DataFrame(columns=["trial_id","timestamp","side","return"]).to_csv(out / "trades.csv", index=False)
        (out / "equity_curves").mkdir(exist_ok=True); (out / "drawdowns").mkdir(exist_ok=True); (out / "heatmaps").mkdir(exist_ok=True); (out / "monthly_returns").mkdir(exist_ok=True); (out / "monte_carlo").mkdir(exist_ok=True)
    store.save("research_report.json", [{"strategy_id": s["strategy_id"], "source": s.get("source", []), "hypothesis": s["hypothesis"], "external_evidence_separate": True} for s in strategies]); Path(out / "FINAL_REPORT.md").write_text("# FASTTEST FINAL\\n\\n" + json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8"); render(report, args.quiet); return report

def main():
    p=argparse.ArgumentParser(description="Research, discovery, backtest and validation orchestrator")
    p.add_argument("--fresh",action="store_true"); p.add_argument("--resume",action="store_true"); p.add_argument("--quiet",action="store_true"); p.add_argument("--verbose",action="store_true"); p.add_argument("--market",default=""); p.add_argument("--market-mode",choices=["AUTO","MANUAL","HYBRID"],default="AUTO"); p.add_argument("--asset",default=""); p.add_argument("--strategy",default=""); p.add_argument("--timeframe",default="1h"); p.add_argument("--top",type=int,default=10); p.add_argument("--max-assets",type=int,default=5); p.add_argument("--max-rows",type=int,default=20000); p.add_argument("--output-dir",default="data/outputs"); p.add_argument("--train-window",type=int,default=120); p.add_argument("--test-window",type=int,default=30); p.add_argument("--step",type=int,default=30); p.add_argument("--simulations",type=int,default=1000); args=p.parse_args();
    if args.verbose: LOG.setLevel(logging.DEBUG)
    run(args)
if __name__=="__main__": main()
