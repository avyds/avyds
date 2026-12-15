# Research findings for fasttest_final

1. **Time-series momentum / trend following:** Moskowitz, Ooi and Pedersen, *Time Series Momentum*, Journal of Financial Economics. Source: https://www.sciencedirect.com/science/article/pii/S0304405X11002613 . The paper reports time-series momentum evidence across liquid equity-index, currency, commodity and bond futures.
2. **Probability of Backtest Overfitting:** Bailey et al., *The Probability of Backtest Overfitting*. Source: https://papers.ssrn.com/sol3/papers.cfm?abstract_id=2326253 . The paper proposes a framework for estimating overfitting probability in investment simulations.
3. **Deflated Sharpe Ratio:** Bailey and López de Prado, *The Deflated Sharpe Ratio*. Source: https://papers.ssrn.com/sol3/papers.cfm?abstract_id=2460551 . The work addresses selection bias, multiple testing and non-normality in Sharpe-based evaluation.
4. **Backtesting protocol:** Bailey et al., *A Backtesting Protocol in the Era of Machine Learning*. Source: https://papers.ssrn.com/sol3/papers.cfm?abstract_id=3275654 . The paper motivates a disciplined empirical protocol to reduce backtest overfitting.
5. **Anatomy of trading strategies:** Sullivan, Timmermann and White, *Data-Snooping, Technical Trading Rule Performance, and the Bootstrap*, Review of Financial Studies. Source: https://academic.oup.com/rfs/article-abstract/11/3/489/1593812 . The source cautions against interpreting unadjusted technical-strategy results without data-snooping controls.

Implementation implication: sources are evidence/provenance only; historical backtest results must remain separate from external evidence, and no source is treated as proof of future profitability.

## Browser-verified notes

- The NYU-hosted PDF for *Time Series Momentum* identifies the article as a Journal of Financial Economics paper by Tobias J. Moskowitz, Yao Hua Ooi and Lasse H. Pedersen; its abstract describes time-series momentum across 58 liquid instruments and multiple asset classes.
- The SSRN abstract for *The Probability of Backtest Overfitting* states that ordinary hold-out methods can be unreliable for investment backtests and presents combinatorially symmetric cross-validation (CSCV) for estimating PBO.
