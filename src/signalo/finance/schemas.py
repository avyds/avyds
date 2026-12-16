import math
from dataclasses import dataclass, asdict, field
from typing import Any

# Money fields that must never be negative (#20).
FINANCE_MONEY_FIELDS = (
    "budget",
    "monthly_income",
    "monthly_expenses",
    "daily_expenses",
    "annual_expenses",
    "debt",
    "monthly_debt_payment",
    "emergency_fund",
)


@dataclass
class FinanceInput:
    budget: float = 0
    currency: str = "IRR"
    monthly_income: float = 0
    monthly_expenses: float = 0
    daily_expenses: float = 0
    annual_expenses: float = 0
    debt: float = 0
    monthly_debt_payment: float = 0
    debt_interest_rate: float = 0
    emergency_fund: float = 0
    financial_goal: str = ""
    short_term_goal: str = ""
    long_term_goal: str = ""
    risk_tolerance: str = "medium"
    investment_horizon_months: int = 36
    preferred_markets: list = field(default_factory=list)
    excluded_markets: list = field(default_factory=list)
    safety_buffer_pct: float = .05
    exchange_rates: dict = field(default_factory=dict)
    market_signal: dict = field(default_factory=dict)

    def __post_init__(self):
        for field_name in FINANCE_MONEY_FIELDS:
            value = getattr(self, field_name)
            if not value >= 0:
                raise ValueError(f"{field_name} must be >= 0, got {value!r}")
        if not self.debt_interest_rate >= 0:
            raise ValueError(
                f"debt_interest_rate must be >= 0, got {self.debt_interest_rate!r}"
            )
        if not 0 <= self.safety_buffer_pct <= 1:
            raise ValueError(
                f"safety_buffer_pct must be in [0, 1], got {self.safety_buffer_pct!r}"
            )
        if not self.investment_horizon_months >= 0:
            raise ValueError(
                "investment_horizon_months must be >= 0, "
                f"got {self.investment_horizon_months!r}"
            )
        # Exchange rates supplied at this input boundary must be positive;
        # currency.convert() independently maps any invalid rate it is handed
        # (e.g. by direct callers bypassing FinanceInput) to status "unknown"
        # instead of raising (see currency.py, #20).
        for pair, raw_rate in (self.exchange_rates or {}).items():
            try:
                rate = float(raw_rate)
            except (TypeError, ValueError):
                raise ValueError(
                    f"exchange_rates[{pair!r}] must be a positive number, "
                    f"got {raw_rate!r}"
                ) from None
            if not math.isfinite(rate) or rate <= 0:
                raise ValueError(
                    f"exchange_rates[{pair!r}] must be > 0, got {raw_rate!r}"
                )

    def to_dict(self):
        return asdict(self)
