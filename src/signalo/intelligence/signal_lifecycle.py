from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone

@dataclass
class SignalLifecycle:
    signal_id: str; created_at: datetime=field(default_factory=lambda:datetime.now(timezone.utc)); validity_minutes:int=60; status:str="ACTIVE"
    def expires_at(self): return self.created_at+timedelta(minutes=self.validity_minutes)
    def update(self, price=None, support=None, probability=None, threshold=.5):
        if self.status!="ACTIVE": return self.status
        if datetime.now(timezone.utc)>=self.expires_at(): self.status="EXPIRED"
        if support is not None and price is not None and price<support: self.status="INVALIDATED"
        if probability is not None and probability<threshold: self.status="INVALIDATED"
        return self.status
