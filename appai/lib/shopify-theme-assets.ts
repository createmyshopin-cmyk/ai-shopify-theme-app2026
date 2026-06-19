import {
  resolveShopAccessToken,
  ShopifyThemeDeployError,
} from '@/lib/shopify-theme-deploy';

const SHOPIFY_API_VERSION = '2026-04';

interface ShopifyAssetGetResponse {
  asset?: {
    key?: string;
    value?: string;
  };
}

function normalizeShopDomain(shopId: string): string {
  return shopId
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/$/, '');
}

function adminApiUrl(shopId: string, path: string): string {
  return `https://${normalizeShopDomain(shopId)}/admin/api/${SHOPIFY_API_VERSION}${path}`;
}

async function shopifyAdminGetAsset(params: {
  shopId: string;
  accessToken: string;
  themeId: number;
  assetKey: string;
}): Promise<string | null> {
  const encodedKey = encodeURIComponent(params.assetKey);
  const url = adminApiUrl(
    params.shopId,
    `/themes/${params.themeId}/assets.json?asset[key]=${encodedKey}`,
  );

  const response = await fetch(url, {
    method: 'GET',
    headers: {
      'X-Shopify-Access-Token': params.accessToken,
      Accept: 'application/json',
    },
  });

  if (response.status === 404) {
    return null;
  }

  const responseBody = await response.text();

  if (!response.ok) {
    throw new ShopifyThemeDeployError(
      `Shopify Admin API GET asset ${params.assetKey} failed with status ${response.status}.`,
      {
        statusCode: response.status,
        shopId: params.shopId,
        endpoint: `/themes/${params.themeId}/assets.json`,
        responseBody,
      },
    );
  }

  if (!responseBody) {
    return null;
  }

  const payload = JSON.parse(responseBody) as ShopifyAssetGetResponse;
  const value = payload.asset?.value;
  return typeof value === 'string' ? value : null;
}

export async function fetchShopifyThemeAsset(params: {
  shopId: string;
  encryptedToken: string;
  themeId: number;
  assetKey: string;
}): Promise<string | null> {
  const accessToken = resolveShopAccessToken(params.encryptedToken);
  return shopifyAdminGetAsset({
    shopId: params.shopId,
    accessToken,
    themeId: params.themeId,
    assetKey: params.assetKey,
  });
}

export async function fetchShopifyThemeAssets(params: {
  shopId: string;
  encryptedToken: string;
  themeId: number;
  assetKeys: string[];
}): Promise<Map<string, string | null>> {
  const results = await Promise.all(
    params.assetKeys.map(async (assetKey) => {
      const value = await fetchShopifyThemeAsset({
        shopId: params.shopId,
        encryptedToken: params.encryptedToken,
        themeId: params.themeId,
        assetKey,
      });
      return [assetKey, value] as const;
    }),
  );

  return new Map(results);
}
