/**
 * shopify-asset-push.ts
 *
 * Pushes a generated Liquid section asset to a Shopify theme via the Admin
 * REST Asset API, then returns structured preview URLs for the React frontend.
 *
 * Three URL variants are returned:
 *  - storePreview     — full storefront with the draft theme active
 *  - sectionRenderApi — Shopify's Section Rendering API (returns JSON)
 *  - iframePreview    — our App Proxy route that converts the JSON to
 *                       embeddable HTML (no X-Frame-Options / CSP blocks)
 */

import { resolveShopAccessToken } from '@/lib/shopify-theme-deploy';

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------

const SHOPIFY_API_VERSION = '2026-04';
const ADMIN_TIMEOUT_MS = 30_000;

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export interface AssetPushParams {
  /** e.g. "my-store.myshopify.com" */
  shopDomain: string;
  /** Encrypted token from the DB — decrypted internally via resolveShopAccessToken */
  encryptedToken: string;
  /** Numeric Shopify theme ID */
  themeId: number;
  /** Shopify asset key, e.g. "sections/horizon-luxury-hero.liquid" */
  assetKey: string;
  /** Full .liquid file content */
  assetValue: string;
}

export interface PushedAsset {
  key: string;
  theme_id: number;
  checksum?: string;
  created_at?: string;
  updated_at?: string;
  size?: number;
  content_type?: string;
}

export interface SectionPreviewUrls {
  /** Full Shopify storefront with this theme as the draft preview. */
  storePreview: string;
  /**
   * Shopify Section Rendering API — returns JSON:
   * { "sections": { "section-type": "<html>...</html>" } }
   */
  sectionRenderApi: string;
  /**
   * Our internal App Proxy route that fetches the section render JSON from
   * Shopify and returns embeddable HTML (X-Frame-Options stripped).
   * Use this as the React `<iframe>` src.
   */
  iframePreview: string;
}

export interface AssetPushSuccess {
  success: true;
  asset: PushedAsset;
  previewUrls: SectionPreviewUrls;
}

export interface AssetPushFailure {
  success: false;
  /** HTTP status code returned by the Shopify Admin API */
  statusCode: number;
  /**
   * Human-readable errors parsed from the Shopify response body.
   * Common examples:
   *   - "Schema has duplicate setting id: 'heading'"
   *   - "Value is invalid JSON"
   */
  shopifyErrors: string[];
  raw: unknown;
}

export type AssetPushResult = AssetPushSuccess | AssetPushFailure;

// ---------------------------------------------------------------------------
// Shopify error parsing
// ---------------------------------------------------------------------------

/**
 * Shopify returns errors in several different shapes depending on the
 * endpoint and error type. This normalises all of them to a string[].
 */
function parseShopifyErrors(body: string): string[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return [body.trim().slice(0, 500) || 'Unknown Shopify error'];
  }

  if (!parsed || typeof parsed !== 'object') {
    return [String(parsed)];
  }

  const obj = parsed as Record<string, unknown>;

  // "errors": "simple string message"
  if (typeof obj.errors === 'string') {
    return [obj.errors];
  }

  // "errors": { "asset": ["is invalid"], "base": ["..."] }
  if (obj.errors && typeof obj.errors === 'object' && !Array.isArray(obj.errors)) {
    const messages: string[] = [];
    for (const [field, msgs] of Object.entries(obj.errors as Record<string, unknown>)) {
      if (Array.isArray(msgs)) {
        msgs.forEach((m) => messages.push(`${field}: ${m}`));
      } else if (typeof msgs === 'string') {
        messages.push(`${field}: ${msgs}`);
      }
    }
    return messages.length > 0 ? messages : ['Shopify returned an unspecified error.'];
  }

  // "error": "..."
  if (typeof obj.error === 'string') {
    return [obj.error];
  }

  return ['Shopify returned an unexpected error response.'];
}

// ---------------------------------------------------------------------------
// Admin API helper
// ---------------------------------------------------------------------------

function shopifyAdminUrl(shopDomain: string, path: string): string {
  const domain = shopDomain
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/$/, '');
  return `https://${domain}/admin/api/${SHOPIFY_API_VERSION}${path}`;
}

interface AdminRequestSuccess<T> {
  ok: true;
  data: T;
}
interface AdminRequestFailure {
  ok: false;
  statusCode: number;
  shopifyErrors: string[];
  raw: string;
}
type AdminRequestResult<T> = AdminRequestSuccess<T> | AdminRequestFailure;

async function adminRequest<T>(
  shopDomain: string,
  accessToken: string,
  method: 'GET' | 'PUT' | 'POST' | 'DELETE',
  path: string,
  body?: unknown,
): Promise<AdminRequestResult<T>> {
  const url = shopifyAdminUrl(shopDomain, path);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ADMIN_TIMEOUT_MS);

  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers: {
        'X-Shopify-Access-Token': accessToken,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
  } catch (err) {
    clearTimeout(timer);
    throw new Error(
      `Network error contacting Shopify Admin API: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  clearTimeout(timer);

  const raw = await response.text();

  if (!response.ok) {
    return {
      ok: false,
      statusCode: response.status,
      shopifyErrors: parseShopifyErrors(raw),
      raw,
    };
  }

  let data: T;
  try {
    data = raw ? (JSON.parse(raw) as T) : ({} as T);
  } catch {
    data = {} as T;
  }

  return { ok: true, data };
}

// ---------------------------------------------------------------------------
// Preview URL builders
// ---------------------------------------------------------------------------

function normalizeShopDomain(domain: string): string {
  return domain.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/$/, '');
}

/** Derive the section type slug from an asset key.
 *  "sections/horizon-luxury-hero.liquid" → "horizon-luxury-hero"
 */
export function sectionTypeFromAssetKey(assetKey: string): string {
  return assetKey.replace(/^sections\//, '').replace(/\.liquid$/, '');
}

/**
 * Build the same-origin proxy path used by the ThemeBuilder iframe.
 * Always prefer this over absolute SHOPIFY_APP_URL links in embedded admin.
 */
export function buildSectionPreviewProxyPath(params: {
  shopDomain: string;
  themeId: number;
  sectionType: string;
  cacheBust?: number | string;
}): string {
  const domain = normalizeShopDomain(params.shopDomain);
  const search = new URLSearchParams({
    shopDomain: domain,
    themeId: String(params.themeId),
    sectionType: params.sectionType,
  });
  if (params.cacheBust !== undefined) {
    search.set('v', String(params.cacheBust));
  }
  return `/api/theme/section-preview?${search.toString()}`;
}

/**
 * Build all three preview URL variants for a given section + theme.
 */
export function buildSectionPreviewUrls(params: {
  shopDomain: string;
  themeId: number;
  sectionType: string;
}): SectionPreviewUrls {
  const domain = normalizeShopDomain(params.shopDomain);
  const { themeId, sectionType } = params;

  const storePreview = `https://${domain}?preview_theme_id=${themeId}`;

  const sectionRenderApi =
    `https://${domain}/?sections=${encodeURIComponent(sectionType)}` +
    `&preview_theme_id=${themeId}`;

  const iframePreview = buildSectionPreviewProxyPath({
    shopDomain: domain,
    themeId,
    sectionType,
  });

  return { storePreview, sectionRenderApi, iframePreview };
}

// ---------------------------------------------------------------------------
// Core: push section asset to Shopify
// ---------------------------------------------------------------------------

interface ShopifyAssetPutResponse {
  asset?: PushedAsset;
}

/**
 * Pushes a Liquid section to a Shopify theme via the Admin REST Asset API.
 *
 * PUT /admin/api/{version}/themes/{themeId}/assets.json
 * Body: { "asset": { "key": assetKey, "value": assetValue } }
 *
 * Returns either a success result with preview URLs or a structured failure
 * with human-readable Shopify error messages.
 */
export async function pushSectionToShopify(
  params: AssetPushParams,
): Promise<AssetPushResult> {
  const { shopDomain, encryptedToken, themeId, assetKey, assetValue } = params;

  let accessToken: string;
  try {
    accessToken = resolveShopAccessToken(encryptedToken);
  } catch (err) {
    return {
      success: false,
      statusCode: 401,
      shopifyErrors: [
        `Failed to resolve Shopify access token: ${err instanceof Error ? err.message : String(err)}`,
      ],
      raw: null,
    };
  }

  const result = await adminRequest<ShopifyAssetPutResponse>(
    shopDomain,
    accessToken,
    'PUT',
    `/themes/${themeId}/assets.json`,
    { asset: { key: assetKey, value: assetValue } },
  );

  if (!result.ok) {
    return {
      success: false,
      statusCode: result.statusCode,
      shopifyErrors: result.shopifyErrors,
      raw: result.raw,
    };
  }

  const sectionType = sectionTypeFromAssetKey(assetKey);
  const previewUrls = buildSectionPreviewUrls({ shopDomain, themeId, sectionType });

  const asset = result.data.asset ?? {
    key: assetKey,
    theme_id: themeId,
  };

  return {
    success: true,
    asset,
    previewUrls,
  };
}

// ---------------------------------------------------------------------------
// Section Rendering API → embeddable HTML
// ---------------------------------------------------------------------------

/** Stylesheets referenced by Horizon Pro snippets/stylesheets.liquid */
const HORIZON_PREVIEW_STYLESHEETS = [
  'overflow-list.css',
  'base.css',
  'product-card-card-2.css',
  'bestseller-card.css',
] as const;

export class SectionRenderUnavailableError extends Error {
  readonly status?: number;
  readonly storefrontUrl: string;

  constructor(message: string, options?: { status?: number; storefrontUrl: string }) {
    super(message);
    this.name = 'SectionRenderUnavailableError';
    this.status = options?.status;
    this.storefrontUrl = options?.storefrontUrl;
  }
}

function buildThemeAssetUrl(shopDomain: string, themeId: number, assetFile: string): string {
  return `https://${normalizeShopDomain(shopDomain)}/cdn/shop/t/${themeId}/assets/${assetFile}`;
}

function buildHorizonStylesheetTags(shopDomain: string, themeId: number): string {
  return HORIZON_PREVIEW_STYLESHEETS.map(
    (file) =>
      `<link rel="stylesheet" href="${buildThemeAssetUrl(shopDomain, themeId, file)}" crossorigin="anonymous">`,
  ).join('\n  ');
}

const SECTION_PREVIEW_HTML_WRAPPER = (
  shopDomain: string,
  themeId: number,
  sectionHtml: string,
  sectionType: string,
) => `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Section Preview — ${sectionType}</title>
  <style>
    *, *::before, *::after { box-sizing: border-box; }
    body { margin: 0; background: #fff; }
  </style>
  ${buildHorizonStylesheetTags(shopDomain, themeId)}
</head>
<body>
  ${sectionHtml}
</body>
</html>`;

function extractSectionHtmlFromPayload(
  payload: Record<string, unknown>,
  sectionType: string,
): string {
  const sections = payload.sections;
  if (!sections || typeof sections !== 'object' || Array.isArray(sections)) {
    return '';
  }

  const map = sections as Record<string, unknown>;
  const direct = map[sectionType];
  if (typeof direct === 'string' && direct.trim()) {
    return direct;
  }

  const matchedKey = Object.keys(map).find(
    (key) => key === sectionType || key.toLowerCase() === sectionType.toLowerCase(),
  );
  if (matchedKey) {
    const value = map[matchedKey];
    if (typeof value === 'string' && value.trim()) {
      return value;
    }
  }

  // Single-section requests should return exactly one entry.
  const firstHtml = Object.values(map).find(
    (value): value is string => typeof value === 'string' && value.trim().length > 0,
  );
  return firstHtml ?? '';
}

/**
 * Calls the Shopify Section Rendering API to get the rendered HTML for a
 * specific section from a draft theme, then wraps it in a full HTML document.
 *
 * This calls the Shopify **storefront** (not admin). The theme must have the
 * section file uploaded first. Never returns mock/placeholder HTML — callers
 * must handle SectionRenderUnavailableError when the storefront is unreachable.
 */
export async function fetchSectionRenderHtml(params: {
  shopDomain: string;
  themeId: number;
  sectionType: string;
}): Promise<{ html: string; fromShopify: boolean }> {
  const domain = normalizeShopDomain(params.shopDomain);
  const { themeId, sectionType } = params;

  const storefrontUrl =
    `https://${domain}/?sections=${encodeURIComponent(sectionType)}` +
    `&preview_theme_id=${themeId}`;

  let response: Response;
  try {
    response = await fetch(storefrontUrl, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'ThemeAI-SectionPreview/1.0',
      },
      signal: AbortSignal.timeout(20_000),
      cache: 'no-store',
    });
  } catch (err) {
    throw new SectionRenderUnavailableError(
      `Could not reach Shopify storefront for section rendering: ${
        err instanceof Error ? err.message : String(err)
      }`,
      { storefrontUrl },
    );
  }

  const rawBody = await response.text();

  if (!response.ok) {
    throw new SectionRenderUnavailableError(
      `Shopify Section Rendering API returned HTTP ${response.status}.`,
      { status: response.status, storefrontUrl },
    );
  }

  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(rawBody) as Record<string, unknown>;
  } catch {
    throw new SectionRenderUnavailableError(
      'Shopify Section Rendering API did not return JSON.',
      { status: response.status, storefrontUrl },
    );
  }

  const sectionHtml = extractSectionHtmlFromPayload(payload, sectionType);
  if (!sectionHtml) {
    throw new SectionRenderUnavailableError(
      `Shopify JSON response did not include rendered HTML for section "${sectionType}".`,
      { status: response.status, storefrontUrl },
    );
  }

  return {
    html: SECTION_PREVIEW_HTML_WRAPPER(domain, themeId, sectionHtml, sectionType),
    fromShopify: true,
  };
}

// ---------------------------------------------------------------------------
// Convenience: generate + push in one call
// ---------------------------------------------------------------------------

/**
 * Uploads a pre-generated Liquid asset to Shopify and returns the full
 * push result including preview URLs.  Convenience wrapper for route handlers
 * that already have the liquidContent.
 */
export async function uploadAndGetPreview(params: {
  shopDomain: string;
  encryptedToken: string;
  themeId: number;
  assetKey: string;
  liquidContent: string;
}): Promise<AssetPushResult> {
  return pushSectionToShopify({
    shopDomain: params.shopDomain,
    encryptedToken: params.encryptedToken,
    themeId: params.themeId,
    assetKey: params.assetKey,
    assetValue: params.liquidContent,
  });
}
