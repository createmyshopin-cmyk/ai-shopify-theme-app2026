export function normalizeShop(shop: string): string {
  return shop
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/$/, '');
}

function decodeHostParam(host: string): string {
  const base64 = host.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
  return atob(padded);
}

function shopFromHost(host: string): string {
  try {
    const decoded = decodeHostParam(host);
    const storeHandle = decoded.match(/store\/([^/?]+)/)?.[1];
    if (storeHandle) {
      return normalizeShop(`${storeHandle}.myshopify.com`);
    }
  } catch {
    // Invalid host encoding — fall through.
  }
  return '';
}

export function resolveShopFromUrl(searchParams: URLSearchParams): string {
  const shop = searchParams.get('shop');
  if (shop) {
    return normalizeShop(shop);
  }

  const host = searchParams.get('host');
  if (host) {
    const fromHost = shopFromHost(host);
    if (fromHost) {
      return fromHost;
    }
  }

  if (typeof window !== 'undefined') {
    const cached = window.sessionStorage.getItem('shopify_shop');
    if (cached) {
      return normalizeShop(cached);
    }
  }

  return '';
}

export function resolveShopFromAppBridge(): string {
  if (typeof window === 'undefined') {
    return '';
  }

  const shopifyGlobal = (
    window as Window & { shopify?: { config?: { shop?: string } } }
  ).shopify;

  const shop = shopifyGlobal?.config?.shop;
  return shop ? normalizeShop(shop) : '';
}

export function cacheShopId(shopId: string): void {
  if (typeof window !== 'undefined' && shopId) {
    window.sessionStorage.setItem('shopify_shop', shopId);
  }
}

export function cacheShopHost(host: string): void {
  if (typeof window !== 'undefined' && host) {
    window.sessionStorage.setItem('shopify_host', host);
  }
}
