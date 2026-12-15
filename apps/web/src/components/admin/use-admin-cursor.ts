"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { isAdminForbidden } from "@/lib/admin-api";
import type { CursorPage } from "@/lib/admin-contracts";

export interface AdminCursorPageState<T> {
  items: T[];
  nextCursor: string | null;
  page: number;
  hasPrevious: boolean;
  hasNext: boolean;
  loading: boolean;
  error: boolean;
  forbidden: boolean;
  next: () => void;
  previous: () => void;
  reset: () => void;
  reload: () => void;
}

/**
 * Cursor pagination for global admin lists. Cursors are stacked so the
 * previous page stays reachable without re-querying from the start.
 */
export function useAdminCursorPage<T>(
  loadPage: (
    cursor: string | null,
    signal: AbortSignal,
  ) => Promise<CursorPage<T>>,
  queryKey: string,
): AdminCursorPageState<T> {
  const loadRef = useRef(loadPage);

  useEffect(() => {
    loadRef.current = loadPage;
  });

  const [items, setItems] = useState<T[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [pageIndex, setPageIndex] = useState(0);
  const [cursors, setCursors] = useState<Array<string | null>>([null]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [forbidden, setForbidden] = useState(false);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    void (async () => {
      const cursor = cursors[pageIndex] ?? null;

      setLoading(true);
      setError(false);
      setForbidden(false);

      try {
        const page = await loadRef.current(cursor, controller.signal);

        if (!active) {
          return;
        }

        setItems(page.items);
        setNextCursor(page.nextCursor);
      } catch (requestError: unknown) {
        if (!active) {
          return;
        }

        if (isAdminForbidden(requestError)) {
          setForbidden(true);
        } else {
          setError(true);
        }

        setItems([]);
        setNextCursor(null);
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    })();

    return () => {
      active = false;
      controller.abort();
    };
  }, [cursors, nonce, pageIndex, queryKey]);

  const next = useCallback(() => {
    if (!nextCursor) {
      return;
    }

    const cursor = nextCursor;
    setCursors((previousCursors) => {
      const copy = [...previousCursors];
      copy[pageIndex + 1] = cursor;
      return copy;
    });
    setPageIndex((current) => current + 1);
  }, [nextCursor, pageIndex]);

  const previous = useCallback(() => {
    setPageIndex((current) => Math.max(0, current - 1));
  }, []);

  const reset = useCallback(() => {
    setPageIndex(0);
    setCursors([null]);
    setNonce((current) => current + 1);
  }, []);

  const reload = useCallback(() => {
    setNonce((current) => current + 1);
  }, []);

  return {
    items,
    nextCursor,
    page: pageIndex + 1,
    hasPrevious: pageIndex > 0,
    hasNext: nextCursor !== null,
    loading,
    error,
    forbidden,
    next,
    previous,
    reset,
    reload,
  };
}

export interface AdminCursorListState<T> {
  items: T[];
  nextCursor: string | null;
  loading: boolean;
  loadingMore: boolean;
  error: boolean;
  forbidden: boolean;
  hasMore: boolean;
  loadMore: () => void;
  reload: () => void;
}

/**
 * First page plus append-only pagination used by the user detail tabs.
 */
export function useAdminCursorList<T>(
  enabled: boolean,
  loadPage: (
    cursor: string | null,
    signal: AbortSignal,
  ) => Promise<CursorPage<T>>,
  reloadKey: string | number = 0,
): AdminCursorListState<T> {
  const loadRef = useRef(loadPage);

  useEffect(() => {
    loadRef.current = loadPage;
  });

  const [items, setItems] = useState<T[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState(false);
  const [forbidden, setForbidden] = useState(false);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    if (!enabled) {
      return;
    }

    const controller = new AbortController();
    let active = true;

    void (async () => {
      setLoading(true);
      setError(false);
      setForbidden(false);
      setItems([]);
      setNextCursor(null);

      try {
        const page = await loadRef.current(null, controller.signal);

        if (!active) {
          return;
        }

        setItems(page.items);
        setNextCursor(page.nextCursor);
      } catch (requestError: unknown) {
        if (!active) {
          return;
        }

        if (isAdminForbidden(requestError)) {
          setForbidden(true);
        } else {
          setError(true);
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    })();

    return () => {
      active = false;
      controller.abort();
    };
  }, [enabled, nonce, reloadKey]);

  const loadMore = useCallback(() => {
    if (!nextCursor || loadingMore) {
      return;
    }

    setLoadingMore(true);
    setError(false);

    loadRef
      .current(nextCursor, new AbortController().signal)
      .then((page) => {
        setItems((current) => [...current, ...page.items]);
        setNextCursor(page.nextCursor);
      })
      .catch((requestError: unknown) => {
        if (isAdminForbidden(requestError)) {
          setForbidden(true);
        } else {
          setError(true);
        }
      })
      .finally(() => {
        setLoadingMore(false);
      });
  }, [loadingMore, nextCursor]);

  const reload = useCallback(() => {
    setNonce((current) => current + 1);
  }, []);

  return {
    items,
    nextCursor,
    loading,
    loadingMore,
    error,
    forbidden,
    hasMore: nextCursor !== null,
    loadMore,
    reload,
  };
}
