'use client';

import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';

import {
  cacheShopHost,
  cacheShopId,
  resolveShopFromAppBridge,
  resolveShopFromUrl,
} from '@/lib/shopify-shop-client';

export function useShopId(): string {
  const searchParams = useSearchParams();
  const [shopId, setShopId] = useState(() => resolveShopFromUrl(searchParams));

  useEffect(() => {
    const fromUrl = resolveShopFromUrl(searchParams);
    const host = searchParams.get('host');

    if (host) {
      cacheShopHost(host);
    }

    if (fromUrl) {
      cacheShopId(fromUrl);
      setShopId(fromUrl);
      return;
    }

    const fromBridge = resolveShopFromAppBridge();
    if (fromBridge) {
      cacheShopId(fromBridge);
      setShopId(fromBridge);
      return;
    }

    const interval = window.setInterval(() => {
      const shop = resolveShopFromAppBridge();
      if (shop) {
        cacheShopId(shop);
        setShopId(shop);
        window.clearInterval(interval);
      }
    }, 200);

    const timeout = window.setTimeout(() => window.clearInterval(interval), 5000);

    return () => {
      window.clearInterval(interval);
      window.clearTimeout(timeout);
    };
  }, [searchParams]);

  return shopId;
}
