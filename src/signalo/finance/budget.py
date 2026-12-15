def budget_analysis(i):
 daily=i.daily_expenses*30; annual=i.annual_expenses/12; essential=max(0,i.monthly_expenses+daily+annual); obligations=max(0,i.monthly_debt_payment); reserve_gap=0
 return {"total_budget":i.budget,"monthly_income":i.monthly_income,"daily_expense_equivalent":daily,"annual_expense_monthly_equivalent":annual,"essential_monthly_expenses":essential,"debt_obligations":obligations,"monthly_surplus":i.monthly_income-essential-obligations,"currency":i.currency}
