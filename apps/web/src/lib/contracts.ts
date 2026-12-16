export type UserRole = "USER" | "ADMIN";

export interface PublicUser {
  id: string;
  email: string;
  displayName: string | null;
  role: UserRole;
  emailVerifiedAt: string | null;
  createdAt: string;
}

export interface AuthSessionResponse {
  user: PublicUser;
  accessToken: string;
}

/** Register response when REQUIRE_VERIFIED_EMAIL=true: no session is issued. */
export interface EmailVerificationRequiredResponse {
  user: PublicUser;
  requiresEmailVerification: true;
}

export type RegisterResponse =
  | AuthSessionResponse
  | EmailVerificationRequiredResponse;

export interface MeResponse {
  user: PublicUser;
  subscription: SubscriptionSummary | null;
}

export type JobStatus =
  | "QUEUED"
  | "RUNNING"
  | "DONE"
  | "FAILED"
  | "EXPIRED";

export interface UsageWindow {
  used: number;
  limit: number;
}

export interface UsageSummary {
  planId: string;
  periodStart: string;
  periodEnd: string;
  daily: UsageWindow & { resetsAt: string };
  monthly: UsageWindow;
  concurrent: UsageWindow;
  maxCandles: number;
}

export interface JobListItem {
  id: string;
  status: JobStatus;
  symbol: string | null;
  timeframe: string | null;
  strategy?: string | null;
  createdAt: string;
  finishedAt: string | null;
  errorCode: string | null;
}

export interface JobListResponse {
  jobs: JobListItem[];
}

export type ForecastMarket = "crypto" | "forex" | "stock";

export type ForecastTimeframe =
  | "1m"
  | "5m"
  | "15m"
  | "30m"
  | "1h"
  | "4h"
  | "12h"
  | "1d";

export type ForecastAnalysis =
  | "technical"
  | "fundamental"
  | "candle"
  | "indicator";

export type ForecastMethod = "ml" | "dl";

export type SubscriptionStatus =
  | "ACTIVE"
  | "PENDING"
  | "CANCELED"
  | "EXPIRED";

export interface PlanSummary {
  id: string;
  name: string;
  monthlyJobQuota: number;
  dailyJobQuota: number;
  maxCandles: number;
  maxConcurrentJobs: number;
  allowedAnalyses: ForecastAnalysis[];
  allowedMethods: ForecastMethod[];
  priceToman: number;
  currency: string;
}

export type PaymentStatus =
  | "PENDING"
  | "PAID"
  | "FAILED"
  | "CANCELED"
  | "REFUNDED";

export interface CheckoutPayment {
  id: string;
  status: PaymentStatus;
  amountToman: number;
  currency: string;
  redirectUrl: string;
}

export interface CheckoutResponse {
  payment: CheckoutPayment;
}

export interface PaymentSummary {
  id: string;
  status: PaymentStatus;
  amountToman: number;
  currency: string;
  provider: string;
  refId: string | null;
  paidAt: string | null;
  createdAt: string;
  planName: string;
  subscriptionId: string | null;
  plan: PlanSummary;
}

export interface SubscriptionSummary {
  id: string;
  status: SubscriptionStatus;
  currentPeriodStart: string;
  currentPeriodEnd: string;
  planName: string;
  plan: PlanSummary;
}

export interface PlansResponse {
  plans: PlanSummary[];
}

export interface ActivateSubscriptionResponse {
  subscription: SubscriptionSummary;
}

export type ForecastSession =
  | "utc"
  | "new_york"
  | "japan"
  | "california"
  | "england"
  | "london";

export interface CreateForecastRequest {
  market: ForecastMarket;
  symbol: string;
  timeframe: ForecastTimeframe;
  analysis: ForecastAnalysis[];
  method: ForecastMethod[];
  candles: number;
  session?: ForecastSession;
  strategy?: string;
  includeLlm?: boolean;
}

export interface StrategySummary {
  id: string;
  name: string;
  family: string;
  description: string;
  timeframes: ForecastTimeframe[];
  defaultTimeframe: ForecastTimeframe;
  chartProfile: string;
  useMl: boolean;
}

export interface StrategiesResponse {
  strategies: StrategySummary[];
}

export interface CreateForecastResponse {
  jobId: string;
  status: "QUEUED";
  pollAfterMs: number;
}

export type ForecastOperation = "long" | "short" | "stayout";

export type RiskLevel = "low" | "medium" | "high";

export type ModelDirection = "up" | "down" | "flat";

export type ModelKind =
  | "technical"
  | "fundamental"
  | "candle_pattern"
  | "indicator";

export type ForecastWarningCode =
  | "NEWS_OFFLINE"
  | "SERIES_TRUNCATED"
  | "DATA_SOURCE_UNKNOWN"
  | "MODEL_ERROR"
  | "LEVERAGE_DATASET_MISSING"
  | "LLM_UNAVAILABLE";

export interface ForecastCandle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface ForecastIndicatorPoint {
  time: number;
  value: number;
}

export interface ForecastMeta {
  engineVersion: string;
  createdAt: string;
  market: ForecastMarket;
  symbol: string;
  timeframe: ForecastTimeframe;
  session: ForecastSession;
  analysis: ForecastAnalysis[];
  methods: ForecastMethod[];
  dataSource: string;
  candlesRequested: number;
  candlesUsed: number;
  durationMs: number;
}

export interface ForecastPrice {
  current: number;
  target: number;
  changePct: number;
}

export interface ForecastSeries {
  limit: number;
  totalCandles: number;
  truncated: boolean;
  candles: ForecastCandle[];
  indicators: {
    ema12: ForecastIndicatorPoint[];
    ema26: ForecastIndicatorPoint[];
    bbUpper: ForecastIndicatorPoint[];
    bbLower: ForecastIndicatorPoint[];
    rsi14?: ForecastIndicatorPoint[];
    macd?: ForecastIndicatorPoint[];
    macdSignal?: ForecastIndicatorPoint[];
    macdHistogram?: ForecastIndicatorPoint[];
    vwap?: ForecastIndicatorPoint[];
  };
}

export interface ForecastIndicatorsLatest {
  ema12: number | null;
  ema26: number | null;
  macd: number | null;
  rsi14: number | null;
  atr14: number | null;
  bbWidth: number | null;
  channelPos: number | null;
}

export interface ForecastLevels {
  support: number[];
  resistance: number[];
  pivot: number;
}

export interface ForecastSignal {
  operation: ForecastOperation;
  confidencePct: number;
  riskReward: number;
  entry: number;
  stopLoss: number;
  takeProfits: number[];
  suggestedLeverage: number;
  appliedLeverage: number;
}

export interface ForecastRisk {
  level: RiskLevel;
  riskPerUnit: number;
  notes: string[];
}

export interface ForecastModelMetrics {
  r2: number;
  mae: number;
  rmse: number;
  directionAccuracy: number;
}

export interface ForecastModelItem {
  name: string;
  kind: ModelKind;
  method: ForecastMethod;
  prediction: number | null;
  direction: ModelDirection;
  metrics?: ForecastModelMetrics;
  passed: boolean;
  included: boolean;
  error?: string;
}

export interface ForecastModels {
  accepted: string[];
  rejected: string[];
  items: ForecastModelItem[];
}

export interface ForecastQualityGate {
  usedModels: number;
  totalModels: number;
  allPassed: boolean;
  policy: string;
}

export interface ForecastWarning {
  code: string;
  message: string;
}

export type ChartTone =
  | "bullish"
  | "bearish"
  | "neutral"
  | "entry"
  | "stop"
  | "target"
  | "support"
  | "resistance"
  | "level"
  | "warning"
  | "prediction";

export type ChartStyle = "solid" | "dashed" | "dotted";

export interface StrategyEntryOrder {
  price: number;
  riskFraction?: number | null;
  status?: string | null;
  orderType?: string | null;
}

export interface ForecastStrategyInfo {
  id: string;
  name: string;
  family: string;
  status: string;
  actionability: string;
  direction: string;
  setupState: string;
  confidencePct?: number | null;
  riskReward?: number | null;
  entryOrders?: StrategyEntryOrder[];
  reasons?: string[];
  warnings?: string[];
}

export interface ChartPriceLine {
  price: number;
  title: string;
  tone?: ChartTone;
  style?: ChartStyle;
  axisLabel?: boolean;
}

export interface ChartLevel {
  price: number;
  kind: string;
  label: string;
  touches?: number | null;
}

export interface ChartPoint {
  time: number;
  value: number;
}

export interface ChartZone {
  startTime: number;
  endTime: number;
  low: number;
  high: number;
  label: string;
  tone?: ChartTone;
  opacity?: number;
}

export interface ChartSegment {
  startTime: number;
  startPrice: number;
  endTime: number;
  endPrice: number;
  label?: string;
  tone?: ChartTone;
  style?: ChartStyle;
}

export interface ChartMarker {
  time: number;
  position?: "aboveBar" | "belowBar" | "inBar";
  shape?: "circle" | "square" | "arrowUp" | "arrowDown";
  tone?: ChartTone;
  text?: string;
}

export interface ChartLine {
  id: string;
  label: string;
  tone?: ChartTone;
  style?: ChartStyle;
  points: ChartPoint[];
}

export interface ChartPatternKeyPoint {
  time: number;
  price: number;
  label?: string;
}

export interface ChartBoundaryLine {
  startTime: number;
  startPrice: number;
  endTime: number;
  endPrice: number;
  type?: string;
}

export interface ChartPattern {
  id: string;
  name: string;
  direction?: string;
  status?: string;
  confidence?: number | null;
  startTime: number;
  endTime: number;
  keyPoints?: ChartPatternKeyPoint[];
  boundaryLines?: ChartBoundaryLine[];
}

export interface ChartFibonacci {
  direction?: string;
  anchor: {
    startTime: number;
    endTime: number;
    startPrice: number;
    endPrice: number;
  };
  levels: Array<{ ratio: number; price: number }>;
  goldenZone?: { low: number; high: number } | null;
}

export interface ChartOrderBlock {
  startTime: number;
  endTime: number;
  low: number;
  high: number;
  label: string;
  tone?: ChartTone;
}

export interface ChartPrediction {
  time: number;
  price: number;
  direction?: string;
  label: string;
}

export interface ChartCandleHighlight {
  time: number;
  tone?: ChartTone;
  label?: string;
}

export interface ChartOverlay {
  priceLines?: ChartPriceLine[];
  levels?: ChartLevel[];
  zones?: ChartZone[];
  segments?: ChartSegment[];
  markers?: ChartMarker[];
  lines?: ChartLine[];
  patterns?: ChartPattern[];
  fibonacci?: ChartFibonacci | null;
  orderBlock?: ChartOrderBlock | null;
  channel?: ChartLine[];
  candleHighlights?: ChartCandleHighlight[];
  prediction?: ChartPrediction | null;
}

export type LlmStatus =
  | "ok"
  | "disabled"
  | "offline"
  | "insufficient_data"
  | "invalid";

export type LlmDirection = "long" | "short" | "stayout" | "unknown";

export interface ForecastLlmAnalysis {
  status: LlmStatus;
  direction: LlmDirection;
  confidencePct: number;
  summaryFa: string;
  reasons: string[];
  risks: string[];
  model: string;
  promptVersion: string;
  inputHash?: string | null;
  latencyMs: number;
}

export interface ForecastResult {
  schemaVersion: "forecast.v1";
  meta: ForecastMeta;
  price: ForecastPrice;
  series: ForecastSeries;
  indicatorsLatest: ForecastIndicatorsLatest;
  levels: ForecastLevels;
  signal: ForecastSignal;
  risk: ForecastRisk;
  models: ForecastModels;
  qualityGate: ForecastQualityGate;
  warnings: ForecastWarning[];
  strategy?: ForecastStrategyInfo | null;
  chart?: ChartOverlay | null;
  llm?: ForecastLlmAnalysis | null;
}

export interface ForecastRequestSummary {
  market: ForecastMarket;
  symbol: string;
  timeframe: ForecastTimeframe;
  analysis: ForecastAnalysis[];
  method: ForecastMethod[];
  candles: number;
  session?: ForecastSession;
  strategy?: string;
  includeLlm?: boolean;
}

export interface ForecastJobError {
  code: string;
  message: string | null;
  retryable: boolean;
}

export interface ForecastJob {
  id: string;
  status: JobStatus;
  request: ForecastRequestSummary;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  error: ForecastJobError | null;
}

export interface ForecastJobResponse {
  job: ForecastJob;
  result: ForecastResult | null;
}

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    requestId: string;
    details?: unknown;
  };
}

export type AuthStatus = "loading" | "authenticated" | "unauthenticated";
