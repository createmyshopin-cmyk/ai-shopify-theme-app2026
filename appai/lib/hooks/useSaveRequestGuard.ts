'use client';

import { useCallback, useEffect, useRef } from 'react';

export interface SaveRequestHandle {
  signal: AbortSignal;
  isStale: () => boolean;
}

/**
 * Invalidates in-flight save handlers when the component unmounts or a new save starts.
 * Prevents stale API responses from advancing the wizard after rapid Back navigation.
 */
export function useSaveRequestGuard(): () => SaveRequestHandle {
  const requestIdRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      requestIdRef.current += 1;
      abortControllerRef.current?.abort();
    };
  }, []);

  const beginSave = useCallback((): SaveRequestHandle => {
    abortControllerRef.current?.abort();

    const controller = new AbortController();
    abortControllerRef.current = controller;
    const requestId = ++requestIdRef.current;

    return {
      signal: controller.signal,
      isStale: () => requestId !== requestIdRef.current,
    };
  }, []);

  return beginSave;
}
