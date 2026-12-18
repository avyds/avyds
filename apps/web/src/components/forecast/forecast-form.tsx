"use client";

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";
import { useRouter } from "next/navigation";
import { FormField } from "@/components/auth/form-field";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Loading } from "@/components/ui/loading";
import {
  ArrowLeftIcon,
  CheckIcon,
  LayersIcon,
  SparkIcon,
} from "@/components/ui/icons";
import { useFocusFirstError } from "@/hooks/use-focus-first-error";
import { ApiError, apiFetch } from "@/lib/api-client";
import { revalidateField, setFieldError } from "@/lib/form-errors";
import type {
  CreateForecastRequest,
  CreateForecastResponse,
  ForecastAnalysis,
  ForecastMarket,
  ForecastMethod,
  ForecastSession,
  ForecastTimeframe,
  StrategiesResponse,
  StrategySummary,
  UsageSummary,
} from "@/lib/contracts";
import { messages } from "@/lib/messages";
import { getPlanLabel } from "@/lib/format";

const SYMBOL_PATTERN = /^[A-Za-z0-9._=/-]+$/;
const SYMBOL_MAX_LENGTH = 32;
const MIN_CANDLES = 100;
const DEFAULT_CANDLES = 500;

const MARKETS: ForecastMarket[] = ["crypto", "forex", "stock"];
const TIMEFRAMES: ForecastTimeframe[] = [
  "1m",
  "5m",
  "15m",
  "30m",
  "1h",
  "4h",
  "12h",
  "1d",
];

const SESSIONS: ForecastSession[] = [
  "utc",
  "new_york",
  "japan",
  "california",
  "england",
  "london",
];

// Matches the API default (CreateForecastDto) so an untouched form sends
// the same effective session as before this field was exposed.
const DEFAULT_SESSION: ForecastSession = "utc";

const MARKET_LABELS: Record<ForecastMarket, string> = {
  crypto: messages.forecastMarketCrypto,
  forex: messages.forecastMarketForex,
  stock: messages.forecastMarketStock,
};

const SESSION_LABELS: Record<ForecastSession, string> = {
  utc: messages.forecastSessionUtc,
  new_york: messages.forecastSessionNewYork,
  japan: messages.forecastSessionJapan,
  california: messages.forecastSessionCalifornia,
  england: messages.forecastSessionEngland,
  london: messages.forecastSessionLondon,
};

const ANALYSIS_OPTIONS: Array<{
  value: ForecastAnalysis;
  label: string;
}> = [
  { value: "technical", label: messages.forecastAnalysisTechnical },
  { value: "fundamental", label: messages.forecastAnalysisFundamental },
  { value: "candle", label: messages.forecastAnalysisCandle },
  { value: "indicator", label: messages.forecastAnalysisIndicator },
];

const METHOD_OPTIONS: Array<{
  value: ForecastMethod;
  label: string;
}> = [
  { value: "ml", label: messages.forecastMethodMl },
  { value: "dl", label: messages.forecastMethodDl },
];

interface FieldErrors {
  market?: string;
  timeframe?: string;
  session?: string;
  symbol?: string;
  analysis?: string;
  method?: string;
  candles?: string;
  strategy?: string;
}

type ForecastMode = "forecast" | "strategy";

function getDefaultCandles(maxCandles: number): number {
  return Math.min(DEFAULT_CANDLES, Math.max(MIN_CANDLES, maxCandles));
}

// Issue #155: every error slot stays mounted so inserting a message never
// moves the submit button. Two lines are reserved while the slot's container
// is narrow enough for a message to wrap; wide containers need only one.
const ERROR_SLOT_CLASSES =
  "min-h-[2.5rem] text-sm font-medium text-danger-700 @min-[32rem]:min-h-[1.25rem]";

function getSelectClasses(hasError: boolean): string {
  const borderClasses = hasError
    ? "border-danger-400 hover:border-danger-400 focus-visible:border-danger-500 focus-visible:ring-danger-500/15"
    : "border-line-strong hover:border-ink/25 focus-visible:border-mint-500 focus-visible:ring-mint-500/15";

  return `w-full cursor-pointer rounded-xl border bg-white/80 px-3.5 py-2.5 text-sm text-ink shadow-sm outline-none transition-colors duration-200 focus-visible:ring-4 ${borderClasses}`;
}

function validateSymbolValue(value: string): string | undefined {
  const trimmed = value.trim();

  if (!trimmed) {
    return messages.forecastSymbolRequired;
  }

  if (trimmed.length > SYMBOL_MAX_LENGTH) {
    return messages.forecastSymbolTooLong;
  }

  if (!SYMBOL_PATTERN.test(trimmed)) {
    return messages.forecastSymbolInvalid;
  }

  return undefined;
}

function validateCandlesValue(
  value: string,
  maxCandles: number,
): string | undefined {
  const raw = value.trim();

  if (!raw) {
    return messages.forecastCandlesRequired;
  }

  const parsed = Number(raw);

  if (!Number.isInteger(parsed)) {
    return messages.forecastCandlesInteger;
  }

  if (parsed < MIN_CANDLES) {
    return messages.forecastCandlesMin;
  }

  if (parsed > maxCandles) {
    return messages.forecastCandlesMax(maxCandles);
  }

  return undefined;
}

function validateOptionValue<T>(
  value: T,
  options: readonly T[],
): string | undefined {
  return options.includes(value) ? undefined : messages.forecastOptionInvalid;
}

function validateTimeframeValue(
  value: ForecastTimeframe,
  available: readonly ForecastTimeframe[],
  mode: ForecastMode,
): string | undefined {
  if (available.includes(value)) {
    return undefined;
  }

  return mode === "strategy"
    ? messages.forecastStrategyInvalidTimeframe
    : messages.forecastOptionInvalid;
}

function validateStrategyValue(
  mode: ForecastMode,
  strategy: StrategySummary | undefined,
): string | undefined {
  return mode === "strategy" && !strategy
    ? messages.forecastStrategyRequired
    : undefined;
}

function getCreateForecastErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (
      error.status === 0 ||
      error.code === "NETWORK_ERROR" ||
      error.code === "REQUEST_TIMEOUT"
    ) {
      return messages.forecastNetworkError;
    }

    if (error.status === 401 || error.code === "UNAUTHORIZED") {
      return messages.forecastUnauthorized;
    }

    if (error.status === 429 && error.code === "QUOTA_EXCEEDED") {
      return messages.forecastQuotaExceeded;
    }

    if (error.status === 429 && error.code === "CONCURRENCY_LIMIT") {
      return messages.forecastConcurrencyLimit;
    }

    if (error.status === 422 && error.code === "PLAN_LIMIT") {
      return messages.forecastPlanLimit;
    }

    if (error.status === 400 && error.code === "INVALID_REQUEST") {
      return messages.forecastCreateError;
    }
  }

  return messages.forecastUnexpectedError;
}

export function ForecastForm() {
  const router = useRouter();
  const [usage, setUsage] = useState<UsageSummary | null>(null);
  const [usageLoading, setUsageLoading] = useState(true);
  const [usageError, setUsageError] = useState<string | null>(null);
  const [mode, setMode] = useState<ForecastMode>("forecast");
  const [strategies, setStrategies] = useState<StrategySummary[]>([]);
  const [strategiesLoading, setStrategiesLoading] = useState(true);
  const [strategiesError, setStrategiesError] = useState<string | null>(null);
  const [strategyId, setStrategyId] = useState("");
  const [market, setMarket] = useState<ForecastMarket>("crypto");
  const [symbol, setSymbol] = useState("BTCUSDT");
  const [timeframe, setTimeframe] = useState<ForecastTimeframe>("4h");
  const [session, setSession] = useState<ForecastSession>(DEFAULT_SESSION);
  const [analysis, setAnalysis] = useState<ForecastAnalysis[]>([
    "technical",
    "indicator",
  ]);
  const [method, setMethod] = useState<ForecastMethod[]>(["ml"]);
  const [includeAdvisor, setIncludeAdvisor] = useState(false);
  const [candles, setCandles] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitting = useRef(false);
  const formRef = useRef<HTMLFormElement>(null);
  const focusFirstError = useFocusFirstError(formRef);
  const usageController = useRef<AbortController | null>(null);
  const strategiesController = useRef<AbortController | null>(null);
  const marketId = useId();
  const timeframeId = useId();
  const sessionId = useId();
  const marketErrorId = useId();
  const timeframeErrorId = useId();
  const sessionErrorId = useId();
  const analysisErrorId = useId();
  const methodErrorId = useId();
  const strategyIdValue = useId();
  const strategyErrorId = useId();

  const fetchUsage = useCallback(async () => {
    usageController.current?.abort();

    const controller = new AbortController();
    usageController.current = controller;

    try {
      const nextUsage = await apiFetch<UsageSummary>("/me/usage", {
        signal: controller.signal,
      });

      if (controller.signal.aborted) {
        return;
      }

      setUsage(nextUsage);
      setCandles(String(getDefaultCandles(nextUsage.maxCandles)));
    } catch {
      if (controller.signal.aborted) {
        return;
      }

      setUsageError(messages.forecastUsageLoadError);
    } finally {
      if (!controller.signal.aborted) {
        setUsageLoading(false);
      }

      if (usageController.current === controller) {
        usageController.current = null;
      }
    }
  }, []);

  useEffect(() => {
    void (async () => {
      await fetchUsage();
    })();

    return () => {
      usageController.current?.abort();
    };
  }, [fetchUsage]);

  const fetchStrategies = useCallback(async () => {
    strategiesController.current?.abort();

    const controller = new AbortController();
    strategiesController.current = controller;

    try {
      const response = await apiFetch<StrategiesResponse>("/strategies", {
        signal: controller.signal,
      });
      const list = Array.isArray(response?.strategies)
        ? response.strategies.filter(
            (item) => typeof item?.id === "string" && item.id.length > 0,
          )
        : [];

      if (controller.signal.aborted) {
        return;
      }

      setStrategies(list);
      setStrategiesError(null);
      setStrategyId((current) => current || list[0]?.id || "");
    } catch {
      if (controller.signal.aborted) {
        return;
      }

      setStrategies([]);
      setStrategiesError(messages.forecastStrategyLoadError);
    } finally {
      if (!controller.signal.aborted) {
        setStrategiesLoading(false);
      }

      if (strategiesController.current === controller) {
        strategiesController.current = null;
      }
    }
  }, []);

  useEffect(() => {
    void (async () => {
      await fetchStrategies();
    })();

    return () => {
      strategiesController.current?.abort();
    };
  }, [fetchStrategies]);

  const maxCandles = usage?.maxCandles ?? 0;
  const planLabel = usage ? getPlanLabel(usage.planId) : "";
  const selectedStrategy = strategies.find((item) => item.id === strategyId);
  const hasStrategySelect =
    !strategiesLoading && !strategiesError && strategies.length > 0;
  const strategyTimeframes = selectedStrategy?.timeframes ?? TIMEFRAMES;
  const availableTimeframes =
    mode === "strategy" ? strategyTimeframes : TIMEFRAMES;

  function clearError(field: keyof FieldErrors) {
    setErrors((current) => {
      if (!current[field]) {
        return current;
      }

      return { ...current, [field]: undefined };
    });
    setFormError(null);
  }

  function revalidateWith(
    field: keyof FieldErrors,
    validateValue: () => string | undefined,
  ) {
    setErrors((current) => revalidateField(current, field, validateValue));
    setFormError(null);
  }

  function validateWith(
    field: keyof FieldErrors,
    error: string | undefined,
  ) {
    setErrors((current) => setFieldError(current, field, error));
  }

  function handleMarketChange(event: ChangeEvent<HTMLSelectElement>) {
    const value = event.target.value as ForecastMarket;

    setMarket(value);
    revalidateWith("market", () => validateOptionValue(value, MARKETS));
  }

  function handleMarketBlur() {
    validateWith("market", validateOptionValue(market, MARKETS));
  }

  function handleTimeframeChange(event: ChangeEvent<HTMLSelectElement>) {
    const value = event.target.value as ForecastTimeframe;

    setTimeframe(value);
    revalidateWith("timeframe", () =>
      validateTimeframeValue(value, availableTimeframes, mode),
    );
  }

  function handleTimeframeBlur() {
    validateWith(
      "timeframe",
      validateTimeframeValue(timeframe, availableTimeframes, mode),
    );
  }

  function handleSessionChange(event: ChangeEvent<HTMLSelectElement>) {
    const value = event.target.value as ForecastSession;

    setSession(value);
    revalidateWith("session", () => validateOptionValue(value, SESSIONS));
  }

  function handleSessionBlur() {
    validateWith("session", validateOptionValue(session, SESSIONS));
  }

  function handleModeChange(nextMode: ForecastMode) {
    if (nextMode === "strategy" && strategiesLoading) {
      return;
    }

    setMode(nextMode);
    clearError("strategy");
    clearError("timeframe");

    if (nextMode === "strategy") {
      const next = strategies.find((item) => item.id === strategyId) ?? strategies[0];
      if (next) {
        setStrategyId(next.id);
        setTimeframe(next.defaultTimeframe);
      }
    }
  }

  function handleStrategyChange(event: ChangeEvent<HTMLSelectElement>) {
    const nextId = event.target.value;
    const next = strategies.find((item) => item.id === nextId);

    setStrategyId(nextId);
    revalidateWith("strategy", () =>
      validateStrategyValue("strategy", next),
    );

    if (next) {
      setTimeframe(next.defaultTimeframe);
      revalidateWith("timeframe", () =>
        validateTimeframeValue(
          next.defaultTimeframe,
          next.timeframes,
          "strategy",
        ),
      );
    }
  }

  function handleStrategyBlur() {
    validateWith("strategy", validateStrategyValue(mode, selectedStrategy));
  }

  function handleSymbolChange(event: ChangeEvent<HTMLInputElement>) {
    const value = event.target.value;

    setSymbol(value);
    revalidateWith("symbol", () => validateSymbolValue(value));
  }

  function handleSymbolBlur() {
    validateWith("symbol", validateSymbolValue(symbol));
  }

  function toggleAnalysis(value: ForecastAnalysis) {
    const next = analysis.includes(value)
      ? analysis.filter((item) => item !== value)
      : [...analysis, value];

    setAnalysis(next);
    revalidateWith("analysis", () =>
      next.length === 0 ? messages.forecastAnalysisRequired : undefined,
    );
  }

  function handleAnalysisBlur() {
    validateWith(
      "analysis",
      analysis.length === 0 ? messages.forecastAnalysisRequired : undefined,
    );
  }

  function toggleMethod(value: ForecastMethod) {
    const next = method.includes(value)
      ? method.filter((item) => item !== value)
      : [...method, value];

    setMethod(next);
    revalidateWith("method", () =>
      next.length === 0 ? messages.forecastMethodRequired : undefined,
    );
  }

  function handleMethodBlur() {
    validateWith(
      "method",
      method.length === 0 ? messages.forecastMethodRequired : undefined,
    );
  }

  function handleCandlesChange(event: ChangeEvent<HTMLInputElement>) {
    const value = event.target.value;

    setCandles(value);
    revalidateWith("candles", () =>
      validateCandlesValue(value, maxCandles),
    );
  }

  function handleCandlesBlur() {
    validateWith("candles", validateCandlesValue(candles, maxCandles));
  }

  function validate(): FieldErrors {
    const nextErrors: FieldErrors = {};
    const symbolError = validateSymbolValue(symbol);
    const marketError = validateOptionValue(market, MARKETS);
    const sessionError = validateOptionValue(session, SESSIONS);
    const timeframeError = validateTimeframeValue(
      timeframe,
      availableTimeframes,
      mode,
    );
    const strategyError = validateStrategyValue(mode, selectedStrategy);
    const analysisError =
      mode === "forecast" && analysis.length === 0
        ? messages.forecastAnalysisRequired
        : undefined;
    const methodError =
      mode === "forecast" && method.length === 0
        ? messages.forecastMethodRequired
        : undefined;
    const candlesError = validateCandlesValue(candles, maxCandles);

    if (symbolError) {
      nextErrors.symbol = symbolError;
    }

    if (marketError) {
      nextErrors.market = marketError;
    }

    if (sessionError) {
      nextErrors.session = sessionError;
    }

    if (timeframeError) {
      nextErrors.timeframe = timeframeError;
    }

    if (strategyError) {
      nextErrors.strategy = strategyError;
    }

    if (analysisError) {
      nextErrors.analysis = analysisError;
    }

    if (methodError) {
      nextErrors.method = methodError;
    }

    if (candlesError) {
      nextErrors.candles = candlesError;
    }

    return nextErrors;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (submitting.current || !usage || strategiesLoading) {
      return;
    }

    setFormError(null);

    const nextErrors = validate();

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      focusFirstError();
      return;
    }

    submitting.current = true;
    setIsSubmitting(true);
    setErrors({});

    const payload: CreateForecastRequest = {
      market,
      symbol: symbol.trim(),
      timeframe,
      session,
      analysis: analysis.length > 0 ? analysis : ["technical"],
      method: method.length > 0 ? method : ["ml"],
      candles: Number(candles),
      ...(mode === "strategy" && selectedStrategy
        ? { strategy: selectedStrategy.id }
        : {}),
      ...(includeAdvisor ? { includeLlm: true } : {}),
    };

    try {
      const response = await apiFetch<CreateForecastResponse>("/forecast", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      const jobId =
        typeof response?.jobId === "string" ? response.jobId.trim() : "";

      if (!jobId) {
        setFormError(messages.forecastUnexpectedError);
        return;
      }

      router.push(`/forecast/${encodeURIComponent(jobId)}`);
    } catch (error) {
      setFormError(getCreateForecastErrorMessage(error));
    } finally {
      submitting.current = false;
      setIsSubmitting(false);
    }
  }

  if (usageLoading) {
    return <Loading />;
  }

  if (usageError) {
    return (
      <Alert
        action={
          <Button
            variant="danger"
            onClick={() => {
              setUsageLoading(true);
              setUsageError(null);
              void fetchUsage();
            }}
          >
            {messages.forecastUsageRetry}
          </Button>
        }
      >
        <p className="font-medium">{usageError}</p>
      </Alert>
    );
  }

  if (!usage) {
    return null;
  }

  return (
    <form
      ref={formRef}
      noValidate
      onSubmit={handleSubmit}
      className="space-y-8 rounded-panel border border-line bg-paper p-6 shadow-card sm:p-8"
    >
      {formError ? (
        <Alert>{formError}</Alert>
      ) : null}

      <div className="grid gap-2.5 sm:grid-cols-2">
        {(
          [
            { value: "forecast", label: messages.forecastModeForecast },
            { value: "strategy", label: messages.forecastModeStrategy },
          ] as const
        ).map((option) => {
          const selected = mode === option.value;

          return (
            <button
              key={option.value}
              type="button"
              aria-pressed={selected}
              disabled={option.value === "strategy" && strategiesLoading}
              onClick={() => {
                handleModeChange(option.value);
              }}
              className={`rounded-xl border px-4 py-3 text-sm font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                selected
                  ? "border-ink bg-ink text-mint-200"
                  : "border-line bg-white/60 text-ink-soft hover:border-line-strong"
              }`}
            >
              {option.label}
            </button>
          );
        })}
      </div>

      {mode === "strategy" ? (
        <div
          aria-busy={strategiesLoading}
          className="@container space-y-2 rounded-2xl border border-line bg-canvas/40 p-4"
        >
          <label
            htmlFor={hasStrategySelect ? strategyIdValue : undefined}
            className="field-label"
          >
            {messages.forecastStrategySelect}
          </label>
          {strategiesLoading ? (
            <p className="text-sm text-muted">{messages.forecastStrategyLoading}</p>
          ) : strategiesError ? (
            <Alert
              action={
                <Button
                  variant="danger"
                  onClick={() => {
                    setStrategiesLoading(true);
                    setStrategiesError(null);
                    clearError("strategy");
                    void fetchStrategies();
                  }}
                >
                  {messages.forecastStrategyRetry}
                </Button>
              }
            >
              <p className="font-medium">{strategiesError}</p>
            </Alert>
          ) : strategies.length === 0 ? (
            <p className="text-sm text-muted">{messages.forecastStrategyEmpty}</p>
          ) : (
            <select
              id={strategyIdValue}
              name="strategy"
              value={strategyId}
              onChange={handleStrategyChange}
              onBlur={handleStrategyBlur}
              aria-invalid={errors.strategy ? true : undefined}
              aria-describedby={
                hasStrategySelect && errors.strategy
                  ? strategyErrorId
                  : undefined
              }
              className={getSelectClasses(Boolean(errors.strategy))}
            >
              {strategies.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          )}
          {selectedStrategy ? (
            <div className="space-y-1 text-xs leading-6 text-muted">
              <p>{selectedStrategy.description}</p>
              <p>{messages.forecastStrategyTimeframeHint(strategyTimeframes.join(" · "))}</p>
              <p className="text-caption text-muted">
                {messages.forecastStrategyTimeframeLocked}
              </p>
            </div>
          ) : null}
          <p
            id={strategyErrorId}
            role="alert"
            className={ERROR_SLOT_CLASSES}
          >
            {errors.strategy ?? ""}
          </p>
        </div>
      ) : null}

      <div className="space-y-5">
        <div className="flex flex-wrap items-center gap-3 border-b border-line pb-5">
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-mint-100 text-mint-800">
            <LayersIcon className="h-4 w-4" />
          </span>
          <p className="text-sm font-bold text-ink">
            {messages.forecastConfigTitle}
          </p>
          <span className="ms-auto inline-flex items-center gap-1.5 rounded-full border border-mint-200 bg-mint-50 px-3 py-1 text-2xs font-bold text-mint-800">
            <span
              aria-hidden="true"
              className="h-1.5 w-1.5 rounded-full bg-mint-500"
            />
            {messages.plan}: {planLabel}
          </span>
        </div>

        <div className="grid gap-5 sm:grid-cols-2">
          <div className="@container space-y-2">
            <label htmlFor={marketId} className="field-label">
              {messages.forecastMarket}
            </label>
            <select
              id={marketId}
              name="market"
              value={market}
              onChange={handleMarketChange}
              onBlur={handleMarketBlur}
              aria-invalid={errors.market ? true : undefined}
              aria-describedby={errors.market ? marketErrorId : undefined}
              className={getSelectClasses(Boolean(errors.market))}
            >
              {MARKETS.map((value) => (
                <option key={value} value={value}>
                  {MARKET_LABELS[value]}
                </option>
              ))}
            </select>
            <p
              id={marketErrorId}
              role="alert"
              className={ERROR_SLOT_CLASSES}
            >
              {errors.market ?? ""}
            </p>
          </div>

          <div className="@container space-y-2">
            <label htmlFor={timeframeId} className="field-label">
              {messages.forecastTimeframe}
            </label>
            <select
              id={timeframeId}
              name="timeframe"
              value={timeframe}
              onChange={handleTimeframeChange}
              onBlur={handleTimeframeBlur}
              aria-invalid={errors.timeframe ? true : undefined}
              aria-describedby={errors.timeframe ? timeframeErrorId : undefined}
              className={getSelectClasses(Boolean(errors.timeframe))}
            >
              {availableTimeframes.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
            <p
              id={timeframeErrorId}
              role="alert"
              className={ERROR_SLOT_CLASSES}
            >
              {errors.timeframe ?? ""}
            </p>
          </div>

          <div className="@container space-y-2">
            <label htmlFor={sessionId} className="field-label">
              {messages.forecastSession}
            </label>
            <select
              id={sessionId}
              name="session"
              value={session}
              onChange={handleSessionChange}
              onBlur={handleSessionBlur}
              aria-invalid={errors.session ? true : undefined}
              aria-describedby={errors.session ? sessionErrorId : undefined}
              className={getSelectClasses(Boolean(errors.session))}
            >
              {SESSIONS.map((value) => (
                <option key={value} value={value}>
                  {SESSION_LABELS[value]}
                </option>
              ))}
            </select>
            <p
              id={sessionErrorId}
              role="alert"
              className={ERROR_SLOT_CLASSES}
            >
              {errors.session ?? ""}
            </p>
          </div>
        </div>

        <FormField
          label={messages.forecastSymbol}
          name="symbol"
          type="text"
          dir="ltr"
          autoComplete="off"
          spellCheck={false}
          required
          value={symbol}
          onChange={handleSymbolChange}
          onBlur={handleSymbolBlur}
          error={errors.symbol}
        />
      </div>

      {mode === "strategy" ? (
        <div className="rounded-2xl border border-line bg-canvas/40 p-4 text-sm leading-7 text-muted">
          استراتژی انتخاب‌شده با قوانین خودش اجرا می‌شود؛ تحلیل‌ها و روش ML/DL در این حالت
          اعمال نمی‌شوند و overlayهای چارت از خروجی همان استراتژی ساخته می‌شوند.
        </div>
      ) : (
      <div className="grid gap-8 border-t border-line pt-7 sm:grid-cols-2">
        <fieldset
          aria-describedby={errors.analysis ? analysisErrorId : undefined}
          aria-invalid={errors.analysis ? true : undefined}
          className="@container space-y-3"
        >
          <legend className="field-label">{messages.forecastAnalysis}</legend>
          <div className="flex flex-wrap gap-2">
            {ANALYSIS_OPTIONS.map((option) => {
              const isSelected = analysis.includes(option.value);

              return (
                <label
                  key={option.value}
                  className={`relative inline-flex cursor-pointer select-none items-center gap-2 rounded-full border px-4 py-2.5 text-sm transition-colors duration-200 focus-within:ring-4 focus-within:ring-mint-500/15 ${
                    isSelected
                      ? "border-ink bg-mint-50/80 font-semibold text-ink"
                      : "border-line bg-white/60 text-ink-soft hover:border-line-strong hover:bg-canvas/60"
                  }`}
                >
                  <input
                    type="checkbox"
                    name="analysis"
                    value={option.value}
                    checked={isSelected}
                    onChange={() => {
                      toggleAnalysis(option.value);
                    }}
                    onBlur={handleAnalysisBlur}
                    className="absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0"
                  />
                  <span
                    aria-hidden="true"
                    className={`pointer-events-none grid h-5 w-5 shrink-0 place-items-center rounded-md border transition-colors ${
                      isSelected
                        ? "border-ink bg-ink text-mint-300"
                        : "border-line-strong bg-paper text-transparent"
                    }`}
                  >
                    <CheckIcon className="h-3.5 w-3.5" />
                  </span>
                  <span>{option.label}</span>
                </label>
              );
            })}
          </div>
          <p
            id={analysisErrorId}
            role="alert"
            className={ERROR_SLOT_CLASSES}
          >
            {errors.analysis ?? ""}
          </p>
        </fieldset>

        <fieldset
          aria-describedby={errors.method ? methodErrorId : undefined}
          aria-invalid={errors.method ? true : undefined}
          className="@container space-y-3"
        >
          <legend className="field-label">{messages.forecastMethod}</legend>
          <div className="flex flex-wrap gap-2">
            {METHOD_OPTIONS.map((option) => {
              const isSelected = method.includes(option.value);

              return (
                <label
                  key={option.value}
                  className={`relative inline-flex cursor-pointer select-none items-center gap-2 rounded-full border px-4 py-2.5 text-sm transition-colors duration-200 focus-within:ring-4 focus-within:ring-mint-500/15 ${
                    isSelected
                      ? "border-ink bg-mint-50/80 font-semibold text-ink"
                      : "border-line bg-white/60 text-ink-soft hover:border-line-strong hover:bg-canvas/60"
                  }`}
                >
                  <input
                    type="checkbox"
                    name="method"
                    value={option.value}
                    checked={isSelected}
                    onChange={() => {
                      toggleMethod(option.value);
                    }}
                    onBlur={handleMethodBlur}
                    className="absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0"
                  />
                  <span
                    aria-hidden="true"
                    className={`pointer-events-none grid h-5 w-5 shrink-0 place-items-center rounded-md border transition-colors ${
                      isSelected
                        ? "border-ink bg-ink text-mint-300"
                        : "border-line-strong bg-paper text-transparent"
                    }`}
                  >
                    <CheckIcon className="h-3.5 w-3.5" />
                  </span>
                  <span>{option.label}</span>
                </label>
              );
            })}
          </div>
          <p
            id={methodErrorId}
            role="alert"
            className={ERROR_SLOT_CLASSES}
          >
            {errors.method ?? ""}
          </p>
        </fieldset>
      </div>
      )}

      <div
        className={`flex items-start gap-3 rounded-2xl border p-4 transition-colors ${
          includeAdvisor
            ? "border-mint-200 bg-mint-50/50"
            : "border-line bg-canvas/40"
        }`}
      >
        <span
          aria-hidden="true"
          className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-paper text-mint-700 shadow-sm"
        >
          <SparkIcon className="h-4 w-4" />
        </span>
        <label className="flex cursor-pointer items-start gap-3">
          <input
            type="checkbox"
            name="includeLlm"
            checked={includeAdvisor}
            onChange={(event) => setIncludeAdvisor(event.target.checked)}
            className="mt-1 h-4 w-4 accent-mint-600"
          />
          <span className="text-sm leading-6">
            <span className="block font-bold text-ink">
              {messages.forecastIncludeAdvisor}
            </span>
            <span className="block text-xs text-muted">
              {messages.forecastIncludeAdvisorHint}
            </span>
          </span>
        </label>
      </div>

      <div className="grid items-end gap-5 border-t border-line pt-7 sm:grid-cols-[minmax(0,1fr)_auto]">
        <FormField
          label={messages.forecastCandles}
          name="candles"
          type="number"
          dir="ltr"
          inputMode="numeric"
          min={MIN_CANDLES}
          max={usage.maxCandles}
          step={1}
          required
          value={candles}
          onChange={handleCandlesChange}
          onBlur={handleCandlesBlur}
          hint={messages.forecastPlanHint(usage.maxCandles, planLabel)}
          error={errors.candles}
        />

        <button
          type="submit"
          disabled={isSubmitting || strategiesLoading}
          aria-busy={isSubmitting || strategiesLoading}
          className="btn-primary w-full py-3 sm:w-auto sm:px-8"
        >
          {isSubmitting ? messages.forecastSubmitting : messages.forecastSubmit}
          <ArrowLeftIcon className="h-4 w-4" />
        </button>
      </div>
    </form>
  );
}
