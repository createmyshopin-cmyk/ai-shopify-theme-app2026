'use client';

import { useEffect, useState } from 'react';
import type { ShopifyGlobal } from '@shopify/app-bridge-types';

import { captureEmbeddedParams, ensureAppBridgeLoaded } from '@/lib/shopify-app-bridge.client';

const POLL_INTERVAL_MS = 100;
const POLL_TIMEOUT_MS = 15_000;

function readApiKeyFromMeta(): string {
  if (typeof document === 'undefined') {
    return '';
  }

  return document.querySelector('meta[name="shopify-api-key"]')?.getAttribute('content') ?? '';
}

function readShopifyGlobal(): ShopifyGlobal | null {
  if (typeof window === 'undefined') {
    return null;
  }

  return (window as Window & { shopify?: ShopifyGlobal }).shopify ?? null;
}

export function useAppBridgeReady(): {
  shopify: ShopifyGlobal | null;
  ready: boolean;
  timedOut: boolean;
  missingEmbeddedContext: boolean;
} {
  const [shopify, setShopify] = useState<ShopifyGlobal | null>(() => readShopifyGlobal());
  const [timedOut, setTimedOut] = useState(false);
  const [missingEmbeddedContext, setMissingEmbeddedContext] = useState(false);

  useEffect(() => {
    const apiKey = readApiKeyFromMeta();
    const { shop, host } = captureEmbeddedParams();
    const embeddedParamsMissing = !shop || !host;

    setMissingEmbeddedContext(embeddedParamsMissing);

    const existing = readShopifyGlobal();
    if (existing) {
      setShopify(existing);
      setTimedOut(false);
      return;
    }

    if (embeddedParamsMissing) {
      setTimedOut(true);
      return;
    }

    let cancelled = false;

    if (apiKey) {
      void ensureAppBridgeLoaded(apiKey).then((loaded) => {
        if (cancelled) {
          return;
        }

        const bridge = readShopifyGlobal();
        if (bridge) {
          setShopify(bridge);
          setTimedOut(false);
        } else if (!loaded) {
          setTimedOut(true);
        }
      });
    }

    const interval = window.setInterval(() => {
      const bridge = readShopifyGlobal();
      if (bridge && !cancelled) {
        setShopify(bridge);
        setTimedOut(false);
        window.clearInterval(interval);
      }
    }, POLL_INTERVAL_MS);

    const timeout = window.setTimeout(() => {
      window.clearInterval(interval);
      if (!cancelled && !readShopifyGlobal()) {
        setTimedOut(true);
      }
    }, POLL_TIMEOUT_MS);

    return () => {
      cancelled = true;
      window.clearInterval(interval);
      window.clearTimeout(timeout);
    };
  }, []);

  return {
    shopify,
    ready: shopify !== null,
    timedOut,
    missingEmbeddedContext,
  };
}
