def expense_analysis(i):
 monthly=i.monthly_expenses+i.daily_expenses*30+i.annual_expenses/12+i.monthly_debt_payment
 return {"fixed_monthly":i.monthly_expenses,"daily_monthly_equivalent":i.daily_expenses*30,"annual_monthly_equivalent":i.annual_expenses/12,"debt_payment":i.monthly_debt_payment,"total_monthly":monthly,"currency":i.currency}
