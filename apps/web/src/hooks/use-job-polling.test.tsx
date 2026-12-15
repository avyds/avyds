import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { JobListItem } from "@/lib/contracts";
import { useJobPolling } from "./use-job-polling";

function makeJob(
  status: JobListItem["status"],
  id = "job-1",
): JobListItem {
  return {
    id,
    status,
    symbol: "BTCUSDT",
    timeframe: "4h",
    createdAt: "2026-11-14T10:00:00.000Z",
    finishedAt: null,
    errorCode: null,
  };
}

async function flushPromises() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("useJobPolling", () => {
  it("refreshes after the default 3000ms interval when a job is active", async () => {
    const refresh = vi.fn().mockResolvedValue(undefined);

    renderHook(() =>
      useJobPolling({ jobs: [makeJob("QUEUED")], refresh }),
    );

    await act(async () => {
      vi.advanceTimersByTime(2999);
    });

    expect(refresh).not.toHaveBeenCalled();

    await act(async () => {
      vi.advanceTimersByTime(1);
    });
    await flushPromises();

    expect(refresh).toHaveBeenCalledTimes(1);
    expect(refresh.mock.calls[0][0]).toBeInstanceOf(AbortSignal);
  });

  it("does not start a second refresh while the previous one is pending", async () => {
    let resolveRefresh: (() => void) | undefined;
    const refresh = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveRefresh = resolve;
        }),
    );

    renderHook(() =>
      useJobPolling({
        jobs: [makeJob("RUNNING")],
        refresh,
        intervalMs: 3000,
      }),
    );

    await act(async () => {
      vi.advanceTimersByTime(3000);
    });

    expect(refresh).toHaveBeenCalledTimes(1);

    await act(async () => {
      vi.advanceTimersByTime(3000);
    });

    expect(refresh).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveRefresh?.();
    });
    await flushPromises();

    await act(async () => {
      vi.advanceTimersByTime(3000);
    });

    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it.each(["DONE", "FAILED", "EXPIRED"] as const)(
    "does not poll for %s jobs",
    async (status) => {
      const refresh = vi.fn().mockResolvedValue(undefined);

      renderHook(() =>
        useJobPolling({ jobs: [makeJob(status)], refresh, intervalMs: 3000 }),
      );

      await act(async () => {
        vi.advanceTimersByTime(9000);
      });

      expect(refresh).not.toHaveBeenCalled();
    },
  );

  it("does not poll when the job list is empty", async () => {
    const refresh = vi.fn().mockResolvedValue(undefined);

    renderHook(() => useJobPolling({ jobs: [], refresh }));

    await act(async () => {
      vi.advanceTimersByTime(9000);
    });

    expect(refresh).not.toHaveBeenCalled();
  });

  it("clears the timer and aborts the pending request on unmount", async () => {
    let signal: AbortSignal | undefined;
    const refresh = vi.fn((nextSignal: AbortSignal) => {
      signal = nextSignal;
      return new Promise<void>(() => {});
    });

    const { unmount } = renderHook(() =>
      useJobPolling({
        jobs: [makeJob("QUEUED")],
        refresh,
        intervalMs: 3000,
      }),
    );

    await act(async () => {
      vi.advanceTimersByTime(3000);
    });

    expect(refresh).toHaveBeenCalledTimes(1);
    expect(signal?.aborted).toBe(false);

    unmount();

    expect(signal?.aborted).toBe(true);

    await act(async () => {
      vi.advanceTimersByTime(9000);
    });

    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("stops polling after a refresh error", async () => {
    const refresh = vi.fn().mockRejectedValue(new Error("refresh failed"));

    renderHook(() =>
      useJobPolling({
        jobs: [makeJob("QUEUED")],
        refresh,
        intervalMs: 3000,
      }),
    );

    await act(async () => {
      vi.advanceTimersByTime(3000);
    });
    await flushPromises();

    expect(refresh).toHaveBeenCalledTimes(1);

    await act(async () => {
      vi.advanceTimersByTime(9000);
    });
    await flushPromises();

    expect(refresh).toHaveBeenCalledTimes(1);
  });
});
