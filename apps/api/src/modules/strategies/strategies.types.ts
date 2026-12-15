export interface StrategySummary {
  id: string;
  name: string;
  family: string;
  description: string;
  timeframes: string[];
  defaultTimeframe: string;
  chartProfile: string;
  useMl: boolean;
}
