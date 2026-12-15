"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, apiFetch } from "@/lib/api-client";
import type {
  ForecastJob,
  ForecastJobResponse,
  ForecastResult,
  JobStatus,
} from "@/lib/contracts";
import { messages } from "@/lib/messages";

export const JOB_RESULT_INITIAL_DELAY_MS = 1500;
export const JOB_RESULT_BACKOFF_FACTOR = 1.5;
export const JOB_RESULT_MAX_DELAY_MS = 5000;
// Backend jobs expire after 900s by default (FORECAST_JOB_TIMEOUT_SECONDS);
// keep a 60s margin so the final poll can observe the terminal status.
export const JOB_RESULT_MAX_WAIT_MS = 960_000;
export const JOB_RESULT_MAX_CONSECUTIVE_ERRORS = 5;

function isActiveStatus(status: JobStatus): boolean {
  return status === "QUEUED" || status === "RUNNING";
}

function getNextDelay(currentDelay: number): number {
  return Math.min(
    Math.round(currentDelay * JOB_RESULT_BACKOFF_FACTOR),
    JOB_RESULT_MAX_DELAY_MS,
  );
}

function isTransientError(caught: unknown): boolean {
  if (!(caught instanceof ApiError)) {
    return false;
  }

  if (
    caught.status === 0 ||
    caught.status === 429 ||
    (caught.status >= 500 && caught.status < 600)
  ) {
    return true;
  }

  return caught.code === "NETWORK_ERROR" || caught.code === "REQUEST_TIMEOUT";
}

export interface UseJobResultResult {
  job: ForecastJob | null;
  result: ForecastResult | null;
  isLoading: boolean;
  error: string | null;
  isTimedOut: boolean;
  notFound: boolean;
  isRetrying: boolean;
  retry: () => void;
}

export function useJobResult(jobId: string): UseJobResultResult {
  const [job, setJob] = useState<ForecastJob | null>(null);
  const [result, setResult] = useState<ForecastResult | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isTimedOut, setIsTimedOut] = useState(false);
  const [notFound, setNotFound] = useState(false);
  const [isRetrying, setIsRetrying] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const retrying = useRef(false);

  const retry = useCallback(() => {
    if (retrying.current) {
      return;
    }

    retrying.current = true;
    setIsRetrying(true);
    setAttempt((current) => current + 1);
  }, []);

  useEffect(() => {
    let disposed = false;
    let inFlight = false;
    let pollTimer: ReturnType<typeof setTimeout> | undefined;
    let maxWaitTimer: ReturnType<typeof setTimeout> | undefined;
    let controller: AbortController | null = null;
    let nextDelay = JOB_RESULT_INITIAL_DELAY_MS;
    let consecutiveErrors = 0;
    let maxWaitReached = false;

    function clearPollTimer() {
      if (pollTimer !== undefined) {
        clearTimeout(pollTimer);
        pollTimer = undefined;
      }
    }

    function finishSession() {
      if (maxWaitTimer !== undefined) {
        clearTimeout(maxWaitTimer);
        maxWaitTimer = undefined;
      }

      clearPollTimer();
      retrying.current = false;
      setIsRetrying(false);
    }

    function scheduleNextPoll() {
      pollTimer = setTimeout(() => {
        pollTimer = undefined;
        void poll();
      }, nextDelay);
      nextDelay = getNextDelay(nextDelay);
    }

    function stopForTimeout() {
      setError(messages.forecastResultTimeout);
      setIsTimedOut(true);
      setIsLoading(false);
      finishSession();
    }

    maxWaitTimer = setTimeout(() => {
      if (disposed) {
        return;
      }

      maxWaitReached = true;

      if (maxWaitTimer !== undefined) {
        clearTimeout(maxWaitTimer);
        maxWaitTimer = undefined;
      }

      // The cap is a hard UI deadline. Declare the still-running/timeout state
      // immediately so a request that never settles cannot leave the page
      // waiting forever. A later successful poll can still replace it with the
      // real result.
      stopForTimeout();

      if (!inFlight) {
        clearPollTimer();
        void poll();
      }
    }, JOB_RESULT_MAX_WAIT_MS);

    async function poll() {
      if (disposed || inFlight) {
        return;
      }

      inFlight = true;
      const currentController = new AbortController();
      controller = currentController;

      try {
        const response = await apiFetch<ForecastJobResponse>(
          `/forecast/${encodeURIComponent(jobId)}`,
          { signal: currentController.signal },
        );

        if (disposed || currentController.signal.aborted) {
          return;
        }

        setJob(response.job);
        setResult(response.result);
        setError(null);
        setIsTimedOut(false);
        setNotFound(false);
        setIsLoading(false);
        consecutiveErrors = 0;

        if (isActiveStatus(response.job.status)) {
          if (maxWaitReached) {
            stopForTimeout();
          } else {
            scheduleNextPoll();
          }
        } else {
          finishSession();
        }
      } catch (caught) {
        if (disposed || currentController.signal.aborted) {
          return;
        }

        if (
          caught instanceof ApiError &&
          (caught.status === 404 || caught.code === "NOT_FOUND")
        ) {
          setNotFound(true);
          setError(null);
          setIsTimedOut(false);
          setIsLoading(false);
          finishSession();
          return;
        }

        if (isTransientError(caught)) {
          consecutiveErrors += 1;

          if (consecutiveErrors >= JOB_RESULT_MAX_CONSECUTIVE_ERRORS) {
            setError(messages.forecastResultLoadError);
            setIsTimedOut(false);
            setIsLoading(false);
            finishSession();
            return;
          }

          if (maxWaitReached) {
            stopForTimeout();
            return;
          }

          // Keep the existing loading indicator (or last job) in place while
          // a transient failure is retried.
          scheduleNextPoll();
          return;
        }

        setError(messages.forecastResultLoadError);
        setIsTimedOut(false);
        setIsLoading(false);
        finishSession();
      } finally {
        inFlight = false;

        if (controller === currentController) {
          controller = null;
        }
      }
    }

    void poll();

    return () => {
      disposed = true;
      clearPollTimer();

      if (maxWaitTimer !== undefined) {
        clearTimeout(maxWaitTimer);
      }

      controller?.abort();
    };
  }, [attempt, jobId]);

  return {
    job,
    result,
    isLoading,
    error,
    isTimedOut,
    notFound,
    isRetrying,
    retry,
  };
}
