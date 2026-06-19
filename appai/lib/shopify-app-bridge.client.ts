const APP_BRIDGE_CDN = 'https://cdn.shopify.com/shopifycloud/app-bridge.js';
const SHOP_STORAGE_KEY = 'shopify_shop';
const HOST_STORAGE_KEY = 'shopify_host';

export interface EmbeddedShopifyParams {
  shop: string;
  host: string;
}

function normalizeShop(shop: string): string {
  return shop
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/$/, '');
}

function encodeHostFromShop(shop: string): string {
  const normalized = normalizeShop(shop);
  const handle = normalized.replace('.myshopify.com', '');
  if (!handle) {
    return '';
  }

  const adminPath = `admin.shopify.com/store/${handle}`;
  return btoa(adminPath).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function captureEmbeddedParams(): EmbeddedShopifyParams {
  if (typeof window === 'undefined') {
    return { shop: '', host: '' };
  }

  const params = new URLSearchParams(window.location.search);
  let shop = params.get('shop') ?? '';
  let host = params.get('host') ?? '';

  if (shop) {
    shop = normalizeShop(shop);
    window.sessionStorage.setItem(SHOP_STORAGE_KEY, shop);
  } else {
    shop = window.sessionStorage.getItem(SHOP_STORAGE_KEY) ?? '';
  }

  if (host) {
    window.sessionStorage.setItem(HOST_STORAGE_KEY, host);
  } else {
    host = window.sessionStorage.getItem(HOST_STORAGE_KEY) ?? '';
  }

  if (shop && !host) {
    host = encodeHostFromShop(shop);
    if (host) {
      window.sessionStorage.setItem(HOST_STORAGE_KEY, host);
    }
  }

  return { shop, host };
}

function upsertMeta(name: string, content: string): void {
  if (!content) {
    return;
  }

  let meta = document.querySelector(`meta[name="${name}"]`);
  if (!meta) {
    meta = document.createElement('meta');
    meta.setAttribute('name', name);
    document.head.appendChild(meta);
  }

  meta.setAttribute('content', content);
}

function markScriptsAppBridgeCompatible(): void {
  document.querySelectorAll('script').forEach((script) => {
    const src = script.getAttribute('src') ?? '';
    if (!src.includes('app-bridge.js')) {
      script.dataset.appBridgeCompatible = '';
    }
  });
}

function readShopifyGlobal(): unknown {
  return (window as Window & { shopify?: unknown }).shopify;
}

function removeExistingAppBridgeScripts(): void {
  document.querySelectorAll('script[src*="app-bridge.js"]').forEach((script) => {
    script.remove();
  });
}

function loadAppBridgeScript(): Promise<void> {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = APP_BRIDGE_CDN;
    script.async = false;
    script.defer = false;

    script.addEventListener('load', () => resolve(), { once: true });
    script.addEventListener(
      'error',
      () => reject(new Error('Failed to load Shopify App Bridge')),
      { once: true },
    );

    document.head.appendChild(script);
  });
}

export function ensureAppBridgeMetaTags(apiKey: string): EmbeddedShopifyParams {
  const { shop, host } = captureEmbeddedParams();

  upsertMeta('shopify-api-key', apiKey);
  upsertMeta('shopify-shop', shop);
  upsertMeta('shopify-host', host);

  return { shop, host };
}

export async function ensureAppBridgeLoaded(apiKey: string): Promise<boolean> {
  if (typeof window === 'undefined' || !apiKey) {
    return false;
  }

  if (readShopifyGlobal()) {
    return true;
  }

  const { shop, host } = ensureAppBridgeMetaTags(apiKey);
  if (!shop || !host) {
    return false;
  }

  markScriptsAppBridgeCompatible();

  const existingBridge = readShopifyGlobal();
  if (existingBridge) {
    return true;
  }

  removeExistingAppBridgeScripts();

  try {
    await loadAppBridgeScript();
  } catch {
    return false;
  }

  return Boolean(readShopifyGlobal());
}

export function buildAppBridgeBootstrapScript(apiKey: string): string {
  return `(function(){var k=${JSON.stringify(apiKey)};if(!k)return;var p=new URLSearchParams(location.search);var shop=p.get('shop')||sessionStorage.getItem(${JSON.stringify(SHOP_STORAGE_KEY)})||'';var host=p.get('host')||sessionStorage.getItem(${JSON.stringify(HOST_STORAGE_KEY)})||'';if(shop){shop=shop.toLowerCase().replace(/^https?:\\/\\//,'').replace(/\\/$/,'');sessionStorage.setItem(${JSON.stringify(SHOP_STORAGE_KEY)},shop);}if(host){sessionStorage.setItem(${JSON.stringify(HOST_STORAGE_KEY)},host);}if(shop&&!host){var handle=shop.replace('.myshopify.com','');if(handle){host=btoa('admin.shopify.com/store/'+handle).replace(/\\+/g,'-').replace(/\\//g,'_').replace(/=+$/,'');sessionStorage.setItem(${JSON.stringify(HOST_STORAGE_KEY)},host);}}function meta(n,v){if(!v)return;var el=document.querySelector('meta[name="'+n+'"]');if(!el){el=document.createElement('meta');el.setAttribute('name',n);document.head.appendChild(el);}el.setAttribute('content',v);}meta('shopify-api-key',k);meta('shopify-shop',shop);meta('shopify-host',host);document.querySelectorAll('script').forEach(function(s){var src=s.getAttribute('src')||'';if(src.indexOf('app-bridge.js')===-1){s.dataset.appBridgeCompatible='';}});if(window.shopify)return;if(!shop||!host)return;document.querySelectorAll('script[src*="app-bridge.js"]').forEach(function(s){s.remove();});var s=document.createElement('script');s.src=${JSON.stringify(APP_BRIDGE_CDN)};s.async=false;s.defer=false;document.head.appendChild(s);})();`;
}
