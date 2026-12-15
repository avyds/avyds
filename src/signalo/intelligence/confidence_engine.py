def confidence(components, weights):
    available={k:float(v) for k,v in components.items() if v is not None}; w={k:weights.get(k,0) for k in available}; total=sum(w.values()) or 1; return max(0,min(1,sum(available[k]*w[k] for k in available)/total))
