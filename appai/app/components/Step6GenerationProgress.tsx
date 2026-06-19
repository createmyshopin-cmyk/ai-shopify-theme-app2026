'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Icon, Spinner, Text } from '@shopify/polaris';
import { AlertCircleIcon, CheckCircleIcon } from '@shopify/polaris-icons';

import { normalizeShop } from '@/lib/shopify-shop-client';
import { supabase } from '@/lib/supabase-client';
import type { StoreBuilderDraft, StoreBuilderSessionStatus } from '@/lib/store-builder-draft';

const GENERATION_PHRASES = [
  'Analyzing products...',
  'Structuring layouts...',
  'Generating AI imagery...',
  'Publishing to Shopify...',
] as const;

const POLL_MAX_DURATION_MS = 15_000;
const INITIAL_BACKOFF_MS = 400;
const MAX_BACKOFF_MS = 4_000;
const STATUS_POLL_INTERVAL_MS = 3_000;

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const PRIMARY_READ_HEADERS = {
  'Cache-Control': 'no-cache, no-store, must-revalidate',
  Pragma: 'no-cache',
} as const;

interface Step6GenerationProgressProps {
  shopId: string;
  sessionId: string;
  onFinish: () => void;
  onRetry: () => void;
}

function buildAdminThemesUrl(shopId: string): string {
  const domain = normalizeShop(shopId);
  const shopDomain = domain.includes('.') ? domain : `${domain}.myshopify.com`;
  return `https://${shopDomain}/admin/themes`;
}

function isSessionStatus(value: unknown): value is StoreBuilderSessionStatus {
  return (
    value === 'draft' ||
    value === 'generating' ||
    value === 'completed' ||
    value === 'failed'
  );
}

function parseSessionDraft(draft: unknown): Partial<StoreBuilderDraft> {
  if (!draft) {
    return {};
  }

  if (typeof draft === 'string') {
    try {
      const parsed: unknown = JSON.parse(draft);
      if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
        return parsed as Partial<StoreBuilderDraft>;
      }
    } catch {
      return {};
    }

    return {};
  }

  if (typeof draft === 'object' && !Array.isArray(draft)) {
    return draft as Partial<StoreBuilderDraft>;
  }

  return {};
}

function extractPreviewUrl(draft: unknown): string | null {
  const previewUrl = parseSessionDraft(draft).previewUrl;
  if (typeof previewUrl !== 'string') {
    return null;
  }

  const trimmed = previewUrl.trim();
  return trimmed.length > 0 ? trimmed : null;
}

interface SessionSnapshot {
  status?: unknown;
  draft?: unknown;
}

type SessionFetchResult =
  | { kind: 'found'; snapshot: SessionSnapshot; source: 'api' | 'supabase' }
  | { kind: 'not_found' }
  | { kind: 'error'; message: string }
  | { kind: 'id_mismatch'; expected: string; received: string };

function isNotFoundSupabaseError(error: { code?: string; message?: string }): boolean {
  return (
    error.code === 'PGRST116' ||
    error.code === '404' ||
    /not found/i.test(error.message ?? '')
  );
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

function nextBackoffMs(attempt: number): number {
  return Math.min(INITIAL_BACKOFF_MS * 2 ** attempt, MAX_BACKOFF_MS);
}

function mapApiSessionRow(
  data: {
    sessionId?: string;
    status?: unknown;
    draft?: unknown;
  } | null,
  sessionId: string,
): SessionFetchResult {
  console.log('Current session status in DB:', data?.status ?? null);

  if (!data) {
    return { kind: 'not_found' };
  }

  const rowSessionId = String(data.sessionId ?? '').trim();
  if (rowSessionId !== sessionId) {
    return {
      kind: 'id_mismatch',
      expected: sessionId,
      received: rowSessionId || '(empty)',
    };
  }

  return {
    kind: 'found',
    source: 'api',
    snapshot: {
      status: data.status,
      draft: data.draft,
    },
  };
}

function mapSupabaseSessionRow(
  data: {
    session_id?: string;
    status?: unknown;
    draft?: unknown;
  } | null,
  sessionId: string,
): SessionFetchResult {
  console.log('Current session status in DB:', data?.status ?? null);

  if (!data) {
    return { kind: 'not_found' };
  }

  const rowSessionId = String(data.session_id ?? '').trim();
  if (rowSessionId !== sessionId) {
    return {
      kind: 'id_mismatch',
      expected: sessionId,
      received: rowSessionId || '(empty)',
    };
  }

  return {
    kind: 'found',
    source: 'supabase',
    snapshot: {
      status: data.status,
      draft: data.draft,
    },
  };
}

async function fetchBuilderSessionFromApi(
  sessionId: string,
  shopId: string,
): Promise<SessionFetchResult | null> {
  const params = new URLSearchParams({
    sessionId,
    shopId,
    shop: shopId,
    _ts: String(Date.now()),
  });

  try {
    const response = await fetch(`/api/builder/sessions?${params.toString()}`, {
      method: 'GET',
      cache: 'no-store',
      headers: PRIMARY_READ_HEADERS,
    });

    if (response.status === 404) {
      console.log('Current session status in DB:', null);
      return { kind: 'not_found' };
    }

    if (!response.ok) {
      return null;
    }

    const data = (await response.json()) as {
      sessionId?: string;
      status?: unknown;
      draft?: unknown;
    };

    return mapApiSessionRow(data, sessionId);
  } catch {
    return null;
  }
}

async function fetchBuilderSessionFromSupabase(
  sessionId: string,
): Promise<SessionFetchResult> {
  const { data, error } = await supabase
    .from('StoreBuilderSessions')
    .select('session_id, status, draft')
    .eq('session_id', sessionId)
    .maybeSingle();

  if (error) {
    if (isNotFoundSupabaseError(error)) {
      console.log('Current session status in DB:', null);
      return { kind: 'not_found' };
    }

    return {
      kind: 'error',
      message: error.message || 'Failed to load builder session status.',
    };
  }

  return mapSupabaseSessionRow(data, sessionId);
}

async function fetchBuilderSession(
  sessionId: string,
  shopId: string,
): Promise<SessionFetchResult> {
  const apiResult = await fetchBuilderSessionFromApi(sessionId, shopId);
  if (apiResult) {
    return apiResult;
  }

  return fetchBuilderSessionFromSupabase(sessionId);
}

export function Step6GenerationProgress({
  shopId,
  sessionId,
  onFinish,
  onRetry,
}: Step6GenerationProgressProps) {
  const normalizedSessionId = useMemo(() => sessionId.trim(), [sessionId]);
  const normalizedShopId = useMemo(() => shopId.trim(), [shopId]);

  const [status, setStatus] = useState<StoreBuilderSessionStatus | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [phraseIndex, setPhraseIndex] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isConnectingSession, setIsConnectingSession] = useState(true);
  const [hasSessionRecord, setHasSessionRecord] = useState(false);

  const adminThemesUrl = useMemo(() => buildAdminThemesUrl(shopId), [shopId]);
  const livePreviewUrl = previewUrl ?? adminThemesUrl;

  const applySessionSnapshot = useCallback((snapshot: SessionSnapshot) => {
    setHasSessionRecord(true);
    setIsConnectingSession(false);
    setLoadError(null);

    if (isSessionStatus(snapshot.status)) {
      setStatus(snapshot.status);
    }

    if (snapshot.draft !== undefined) {
      setPreviewUrl(extractPreviewUrl(snapshot.draft));
    }
  }, []);

  const applySessionSnapshotRef = useRef(applySessionSnapshot);
  applySessionSnapshotRef.current = applySessionSnapshot;

  const statusRef = useRef(status);
  statusRef.current = status;

  const shouldPollStatus = status !== 'completed' && status !== 'failed';

  useEffect(() => {
    const lifecycle = { cancelled: false };
    const channelName = `store-builder-session-${normalizedSessionId}`;
    const startedAt = Date.now();

    async function fetchSessionOnce(): Promise<SessionFetchResult> {
      if (lifecycle.cancelled) {
        return { kind: 'not_found' };
      }

      return fetchBuilderSession(normalizedSessionId, normalizedShopId);
    }

    async function pollForSession(): Promise<boolean> {
      if (!UUID_REGEX.test(normalizedSessionId)) {
        setIsConnectingSession(false);
        setLoadError(
          `Invalid builder session id "${sessionId}". Expected a UUID matching the server session.`,
        );
        return false;
      }

      setIsConnectingSession(true);
      setLoadError(null);

      let attempt = 0;
      let lastFetchError: string | null = null;

      while (!lifecycle.cancelled && Date.now() - startedAt < POLL_MAX_DURATION_MS) {
        const result = await fetchSessionOnce();

        if (lifecycle.cancelled) {
          return false;
        }

        if (result.kind === 'found') {
          applySessionSnapshotRef.current(result.snapshot);
          return true;
        }

        if (result.kind === 'id_mismatch') {
          setIsConnectingSession(false);
          setLoadError(
            `Builder session id mismatch. Querying "${result.expected}" but database returned "${result.received}".`,
          );
          return false;
        }

        if (result.kind === 'error') {
          lastFetchError = result.message;
        }

        const backoffMs = nextBackoffMs(attempt);
        attempt += 1;

        const elapsed = Date.now() - startedAt;
        const remaining = POLL_MAX_DURATION_MS - elapsed;
        if (remaining <= 0) {
          break;
        }

        await delay(Math.min(backoffMs, remaining));
      }

      if (!lifecycle.cancelled) {
        const finalResult = await fetchSessionOnce();
        if (!lifecycle.cancelled && finalResult.kind === 'found') {
          applySessionSnapshotRef.current(finalResult.snapshot);
          return true;
        }

        setIsConnectingSession(false);

        if (finalResult.kind !== 'found') {
          setLoadError(
            lastFetchError ??
              `Builder session not found for id "${normalizedSessionId}" after ${POLL_MAX_DURATION_MS / 1000}s of retries.`,
          );
        }
      }

      return false;
    }

    void pollForSession();

    const channel = supabase
      .channel(channelName)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'StoreBuilderSessions',
          filter: `session_id=eq.${normalizedSessionId}`,
        },
        (payload) => {
          if (lifecycle.cancelled) return;

          console.log('Realtime event received:', payload);

          const row = payload.new as SessionSnapshot & { session_id?: string };
          const rowSessionId = String(row.session_id ?? '').trim();

          console.log('Current session status in DB:', row.status ?? null);

          if (rowSessionId && rowSessionId !== normalizedSessionId) {
            setIsConnectingSession(false);
            setLoadError(
              `Builder session id mismatch on realtime update. Expected "${normalizedSessionId}", received "${rowSessionId}".`,
            );
            return;
          }

          applySessionSnapshotRef.current({
            status: row.status,
            draft: row.draft,
          });
        },
      )
      .subscribe((subscriptionStatus) => {
        console.log('[Step6] Realtime subscription status:', subscriptionStatus, {
          sessionId: normalizedSessionId,
          channelName,
        });
      });

    return () => {
      lifecycle.cancelled = true;
      void channel.unsubscribe();
      void supabase.removeChannel(channel);
    };
  }, [normalizedSessionId, normalizedShopId, sessionId]);

  useEffect(() => {
    if (!shouldPollStatus) {
      return;
    }

    let cancelled = false;

    async function pollSessionStatus() {
      const result = await fetchBuilderSession(normalizedSessionId, normalizedShopId);
      if (cancelled) {
        return;
      }

      if (result.kind === 'found') {
        applySessionSnapshotRef.current(result.snapshot);
        return;
      }

      const currentStatus = statusRef.current;
      if (
        result.kind === 'not_found' &&
        (currentStatus === 'generating' || hasSessionRecord)
      ) {
        console.log(
          '[Step6] Session row temporarily missing during generation; keeping progress UI visible.',
        );
        return;
      }
    }

    void pollSessionStatus();

    const interval = window.setInterval(() => {
      void pollSessionStatus();
    }, STATUS_POLL_INTERVAL_MS);

    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [hasSessionRecord, normalizedSessionId, normalizedShopId, shouldPollStatus]);

  useEffect(() => {
    if (status !== 'generating') {
      return;
    }

    const interval = window.setInterval(() => {
      setPhraseIndex((current) => (current + 1) % GENERATION_PHRASES.length);
    }, 2800);

    return () => window.clearInterval(interval);
  }, [status]);

  const isGenerating =
    status === 'generating' ||
    (hasSessionRecord && status !== 'completed' && status !== 'failed') ||
    (isConnectingSession && !loadError);
  const isCompleted = status === 'completed';
  const isFailed = status === 'failed';
  const showNotFoundError =
    Boolean(loadError) &&
    !isConnectingSession &&
    status !== 'generating' &&
    !hasSessionRecord;

  return (
    <div className="flex min-h-[420px] flex-col items-center justify-center rounded-2xl border border-slate-200 bg-gradient-to-b from-white to-slate-50 px-6 py-12 text-center shadow-sm">
      {showNotFoundError && (
        <div className="max-w-md">
          <div className="mb-4 inline-flex h-14 w-14 items-center justify-center rounded-full bg-red-50 text-red-600">
            <Icon source={AlertCircleIcon} tone="critical" />
          </div>
          <Text as="p" variant="bodyMd" tone="critical">
            {loadError}
          </Text>
          <button
            type="button"
            onClick={onRetry}
            className="mt-6 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-700"
          >
            Retry
          </button>
        </div>
      )}

      {isConnectingSession && (
        <div className="w-full max-w-lg">
          <div className="mb-6 flex justify-center">
            <div className="relative flex h-20 w-20 items-center justify-center">
              <span className="absolute inset-0 animate-ping rounded-full bg-slate-200 opacity-40" />
              <div className="relative flex h-12 w-12 items-center justify-center rounded-full bg-slate-700 text-white shadow-lg shadow-slate-200">
                <Spinner size="small" />
              </div>
            </div>
          </div>

          <h2 className="mb-2 text-xl font-semibold tracking-tight text-slate-900">
            Connecting to builder session...
          </h2>
          <p className="text-sm text-slate-600">
            Session <span className="font-mono text-xs">{normalizedSessionId}</span>
          </p>
        </div>
      )}

      {isGenerating && !isConnectingSession && !showNotFoundError && (
        <div className="w-full max-w-lg">
          <div className="mb-6 flex justify-center">
            <div className="relative flex h-20 w-20 items-center justify-center">
              <span className="absolute inset-0 animate-ping rounded-full bg-blue-200 opacity-40" />
              <span className="absolute inset-2 animate-pulse rounded-full bg-blue-100" />
              <div className="relative flex h-12 w-12 items-center justify-center rounded-full bg-blue-600 text-white shadow-lg shadow-blue-200">
                <Spinner size="small" />
              </div>
            </div>
          </div>

          <h2 className="mb-2 text-xl font-semibold tracking-tight text-slate-900">
            Building your store
          </h2>
          <p className="mb-8 text-sm text-slate-600">
            Forge is working in the background. You can stay on this page — we&apos;ll update
            automatically.
          </p>

          <div className="mb-4 h-2 overflow-hidden rounded-full bg-slate-200">
            <div className="h-full w-2/3 animate-pulse rounded-full bg-blue-600" />
          </div>

          <p className="text-sm font-medium text-blue-700 transition-opacity duration-500">
            {GENERATION_PHRASES[phraseIndex]}
          </p>
        </div>
      )}

      {isCompleted && (
        <div className="w-full max-w-lg">
          <div className="relative mb-6 flex justify-center">
            <span className="absolute h-24 w-24 rounded-full bg-emerald-100/80 blur-xl" />
            <div className="relative inline-flex h-20 w-20 items-center justify-center rounded-full bg-gradient-to-br from-emerald-50 to-emerald-100 text-emerald-600 ring-4 ring-emerald-50 shadow-lg shadow-emerald-100/80">
              <Icon source={CheckCircleIcon} tone="success" />
            </div>
          </div>

          <h2 className="mb-2 text-2xl font-semibold tracking-tight text-slate-900">
            Your store is ready
          </h2>
          <p className="mx-auto mb-8 max-w-md text-sm leading-relaxed text-slate-600">
            {previewUrl
              ? 'Your AI-generated storefront is live in preview mode. Take a look at the real store experience, then publish when you are ready.'
              : 'Your theme has been published to a draft in Shopify. Open the themes page to preview and publish when you are ready.'}
          </p>

          <div className="mx-auto flex w-full max-w-sm flex-col gap-3">
            <a
              href={livePreviewUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={onFinish}
              className="inline-flex w-full items-center justify-center rounded-xl bg-blue-600 px-6 py-3 text-sm font-semibold text-white shadow-lg shadow-blue-200/70 transition hover:bg-blue-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
            >
              Preview Live Store
            </a>
            <a
              href={adminThemesUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex w-full items-center justify-center rounded-xl border border-slate-300 bg-white px-6 py-3 text-sm font-semibold text-slate-700 transition hover:border-slate-400 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-400"
            >
              Manage Theme in Admin
            </a>
          </div>
        </div>
      )}

      {isFailed && (
        <div className="max-w-md">
          <div className="mb-4 inline-flex h-16 w-16 items-center justify-center rounded-full bg-red-50 text-red-600">
            <Icon source={AlertCircleIcon} tone="critical" />
          </div>
          <h2 className="mb-2 text-xl font-semibold text-slate-900">Generation failed</h2>
          <p className="mb-8 text-sm text-slate-600">
            Something went wrong during generation. Please try again.
          </p>
          <button
            type="button"
            onClick={onRetry}
            className="rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-700"
          >
            Retry
          </button>
        </div>
      )}
    </div>
  );
}
