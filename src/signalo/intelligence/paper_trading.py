from dataclasses import dataclass, field
@dataclass
class PaperBroker:
    orders:list=field(default_factory=list)
    def submit(self, order):
        record=dict(order); record["status"]="PAPER_ONLY"; self.orders.append(record); return record
