'use client';

import { useLayoutEffect } from 'react';
import { useServerInsertedHTML } from 'next/navigation';

import {
  buildAppBridgeBootstrapScript,
  ensureAppBridgeLoaded,
} from '@/lib/shopify-app-bridge.client';

interface AppBridgeBootstrapProps {
  apiKey: string;
}

/**
 * Loads Shopify App Bridge without rendering <script> in React (React 19 safe).
 * Server HTML injects an early bootstrap; the client effect retries if needed.
 */
export function AppBridgeBootstrap({ apiKey }: AppBridgeBootstrapProps) {
  useServerInsertedHTML(() => {
    if (!apiKey) {
      return null;
    }

    return (
      <script
        dangerouslySetInnerHTML={{
          __html: buildAppBridgeBootstrapScript(apiKey),
        }}
      />
    );
  });

  useLayoutEffect(() => {
    if (!apiKey) {
      return;
    }

    void ensureAppBridgeLoaded(apiKey);
  }, [apiKey]);

  return null;
}
