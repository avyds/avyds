from dataclasses import dataclass

@dataclass(frozen=True)
class Fold:
    train_start:int; train_end:int; test_start:int; test_end:int

def walk_forward_splits(n_samples, train_size, test_size, step=None, expanding=True, embargo=0, purge=0):
    step=step or test_size; start=0; folds=[]
    while True:
        train_start=0 if expanding else start; train_end=start+train_size; test_start=train_end+purge+embargo; test_end=test_start+test_size
        if test_end>n_samples: break
        folds.append(Fold(train_start,train_end,test_start,test_end)); start += step
    return folds

class WalkForwardValidator:
    def __init__(self, train_size, test_size, **kwargs): self.train_size=train_size; self.test_size=test_size; self.kwargs=kwargs
    def split(self, X): return walk_forward_splits(len(X), self.train_size, self.test_size, **self.kwargs)
