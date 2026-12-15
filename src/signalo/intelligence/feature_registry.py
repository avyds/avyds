class FeatureRegistry:
    def __init__(self): self._features={}
    def register(self,name,version="1",description=""): self._features[name]={"version":version,"description":description}
    def list(self): return dict(self._features)
