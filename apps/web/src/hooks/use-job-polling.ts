"use client";

import { useEffect, useRef } from "react";
import type { JobListItem } from "@/lib/contracts";

const DEFAULT_INTERVAL_MS = 3000;

interface UseJobPollingOptions {
  jobs: JobListItem[];
  refresh: (signal: AbortSignal) => Promise<void>;
  intervalMs?: number;
}

function hasActiveJobs(jobs: JobListItem[]): boolean {
  return jobs.some(
    (job) => job.status === "QUEUED" || job.status === "RUNNING",
  );
}

export function useJobPolling({
  jobs,
  refresh,
  intervalMs = DEFAULT_INTERVAL_MS,
}: UseJobPollingOptions): void {
  const refreshRef = useRef(refresh);
  const active = hasActiveJobs(jobs);

  useEffect(() => {
    refreshRef.current = refresh;
  }, [refresh]);

  useEffect(() => {
    if (!active) {
      return;
    }

    let disposed = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let controller: AbortController | undefined;
    let inFlight = false;

    function schedule() {
      if (disposed) {
        return;
      }

      timer = setTimeout(() => {
        void poll();
      }, intervalMs);
    }

    async function poll() {
      if (disposed || inFlight) {
        return;
      }

      inFlight = true;
      controller = new AbortController();
      const currentController = controller;

      try {
        await refreshRef.current(currentController.signal);
      } catch {
        return;
      } finally {
        inFlight = false;
      }

      if (!disposed) {
        schedule();
      }
    }

    schedule();

    return () => {
      disposed = true;

      if (timer !== undefined) {
        clearTimeout(timer);
      }

      controller?.abort();
    };
  }, [active, intervalMs, jobs]);
}
