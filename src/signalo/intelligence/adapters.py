def adapt_core_result(result):
    return result if isinstance(result,dict) else {"prediction":None,"passed":False,"error":"invalid_core_result"}
