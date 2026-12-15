export interface PlanSummary {
  id: string;
  name: string;
  monthlyJobQuota: number;
  dailyJobQuota: number;
  maxCandles: number;
  maxConcurrentJobs: number;
  allowedAnalyses: string[];
  allowedMethods: string[];
  priceToman: number;
  currency: string;
}
