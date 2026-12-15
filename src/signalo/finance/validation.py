def validate(i,financial,alloc):
 errors=[]
 if i.budget<0 or i.monthly_income<0 or i.monthly_expenses<0:errors.append("negative financial input")
 if not 0<=alloc["sum"]<=1.000001:errors.append("allocation does not sum to 100%")
 if financial["investable_capital"]<0:errors.append("negative investable capital corrected to zero")
 return {"passed":not errors,"errors":errors,"money_conservation":financial["money_conservation"]}
