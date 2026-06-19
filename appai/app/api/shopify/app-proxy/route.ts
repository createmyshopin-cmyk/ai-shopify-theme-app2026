export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';

import { prisma } from '@/lib/prisma';
import {
  validateShopifyLayoutConfig,
  type ShopifyTemplateConfig,
} from '@/lib/shopify-layout';
import { fetchShopifyThemeAssets } from '@/lib/shopify-theme-assets';
import shopify from '@/lib/shopify';
import { normalizeShop } from '@/lib/shopify-shop-client';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { renderThemePreviewHtml } from '@/lib/theme-preview-liquid';
import {
  BOILERPLATE_THEME_SECTIONS,
  PREVIEW_THEME_LAYOUT_ASSETS,
} from '@/lib/theme-boilerplate-sections';
import { ShopifyThemeDeployError } from '@/lib/shopify-theme-deploy';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const CORE_THEME_ASSET_KEYS = [
  'layout/theme.liquid',
  'sections/header.liquid',
  'sections/footer.liquid',
  'sections/header-group.json',
  'sections/footer-group.json',
] as const;

function isDevelopment() {
  return process.env.NODE_ENV === 'development';
}

function searchParamsToQueryObject(
  searchParams: URLSearchParams,
): Record<string, string> {
  const query: Record<string, string> = {};

  for (const [key, value] of searchParams.entries()) {
    query[key] = value;
  }

  return query;
}

async function verifyAppProxyRequest(
  searchParams: URLSearchParams,
): Promise<boolean> {
  if (isDevelopment()) {
    console.warn(
      '[app-proxy] Skipping Shopify HMAC verification in development',
    );
    return true;
  }

  const signature = searchParams.get('signature');

  if (!signature) {
    console.error('[app-proxy] Missing signature query parameter');
    return false;
  }

  try {
    const query = searchParamsToQueryObject(searchParams);
    const isValid = await shopify.utils.validateHmac(query, {
      signator: 'appProxy',
    });

    if (!isValid) {
      console.error('[app-proxy] HMAC verification failed', {
        shop: searchParams.get('shop'),
        themeId: searchParams.get('themeId'),
      });
    }

    return isValid;
  } catch (error) {
    console.error('[app-proxy] HMAC verification threw an error:', error);
    return false;
  }
}

function escapeHtml(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function wantsJsonResponse(request: NextRequest, searchParams: URLSearchParams) {
  if (searchParams.get('format') === 'json') {
    return true;
  }

  const accept = request.headers.get('accept') ?? '';
  return accept.includes('application/json');
}

function iframeFriendlyHtmlHeaders(): Record<string, string> {
  return {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Security-Policy':
      "frame-ancestors 'self' https://admin.shopify.com https://*.myshopify.com https://*.shopify.com",
    'Cache-Control': 'no-store',
  };
}

function buildErrorHtml(message: string) {
  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Theme Preview Error</title>
    <style>
      body {
        font-family: system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
        margin: 0;
        padding: 2rem;
        background: #f6f6f7;
        color: #202223;
      }
      main {
        max-width: 720px;
        margin: 0 auto;
        background: #fff;
        border: 1px solid #dfe3e8;
        border-radius: 12px;
        padding: 1.5rem;
      }
      .error {
        color: #d72c0d;
        font-weight: 600;
      }
    </style>
  </head>
  <body>
    <main>
      <h1>Theme Preview Proxy</h1>
      <p class="error">${escapeHtml(message)}</p>
    </main>
  </body>
</html>`;
}

function proxyResponse(
  request: NextRequest,
  searchParams: URLSearchParams,
  message: string,
  status: number,
) {
  if (wantsJsonResponse(request, searchParams)) {
    return NextResponse.json({ error: message }, { status });
  }

  return new NextResponse(buildErrorHtml(message), {
    status,
    headers: iframeFriendlyHtmlHeaders(),
  });
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return null;
}

function extractIndexConfig(
  themeData: Record<string, unknown>,
): ShopifyTemplateConfig | null {
  const validation = validateShopifyLayoutConfig(themeData['index.json'], 'index.json');
  if (!validation.valid) {
    return null;
  }
  return validation.config;
}

function collectSectionAssetKeys(indexConfig: ShopifyTemplateConfig): string[] {
  const types = new Set(
    Object.values(indexConfig.sections).map((section) => section.type),
  );
  return Array.from(types).map((type) => `sections/${type}.liquid`);
}

const BOILERPLATE_ASSETS = new Map<string, string>(
  [...PREVIEW_THEME_LAYOUT_ASSETS, ...BOILERPLATE_THEME_SECTIONS].map((asset) => [
    asset.key,
    asset.value,
  ]),
);

function resolveBoilerplateAsset(key: string): string | null {
  return BOILERPLATE_ASSETS.get(key) ?? null;
}

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;

  try {
    const shopParam = searchParams.get('shop');
    const themeIdParam = searchParams.get('themeId');
    const previewId = searchParams.get('id');

    if (!shopParam?.trim()) {
      return proxyResponse(request, searchParams, 'shop query parameter is required', 400);
    }

    if (!themeIdParam?.trim()) {
      return proxyResponse(
        request,
        searchParams,
        'themeId query parameter is required',
        400,
      );
    }

    const themeId = Number(themeIdParam);
    if (!Number.isFinite(themeId) || themeId <= 0) {
      return proxyResponse(request, searchParams, 'themeId must be a positive number', 400);
    }

    if (previewId && !UUID_REGEX.test(previewId)) {
      return proxyResponse(request, searchParams, 'id must be a valid UUID', 400);
    }

    const isValidProxyRequest = await verifyAppProxyRequest(searchParams);
    if (!isValidProxyRequest) {
      return proxyResponse(
        request,
        searchParams,
        'Invalid Shopify app proxy signature',
        401,
      );
    }

    const shopId = normalizeShop(shopParam);
    const shopDomain = shopId.includes('.') ? shopId : `${shopId}.myshopify.com`;
    const shopName = shopDomain.replace('.myshopify.com', '');

    let previewQuery = supabaseAdmin
      .from('theme_previews')
      .select('preview_id, prompt, theme_data, preview_theme_id, created_at')
      .eq('preview_theme_id', themeId);

    if (previewId) {
      previewQuery = previewQuery.eq('preview_id', previewId);
    }

    const { data: previewRow, error: previewError } = await previewQuery
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (previewError) {
      console.error('[app-proxy] Failed to fetch theme preview from Supabase:', previewError);
      return proxyResponse(
        request,
        searchParams,
        'Failed to fetch theme preview',
        500,
      );
    }

    if (!previewRow) {
      return proxyResponse(
        request,
        searchParams,
        'Theme preview not found for this shop and themeId',
        404,
      );
    }

    const themeData = asRecord(previewRow.theme_data) ?? {};
    const indexConfig = extractIndexConfig(themeData);
    if (!indexConfig) {
      return proxyResponse(
        request,
        searchParams,
        'Saved preview is missing a valid index.json layout',
        422,
      );
    }

    const shopRecord = await prisma.shops.findUnique({
      where: { shop_id: shopId },
      select: { token: true },
    });

    if (!shopRecord?.token) {
      return proxyResponse(
        request,
        searchParams,
        'No Shopify session found for this shop. Re-authenticate the app.',
        401,
      );
    }

    const sectionAssetKeys = collectSectionAssetKeys(indexConfig);
    const assetKeys = [...CORE_THEME_ASSET_KEYS, ...sectionAssetKeys];

    const themeAssets = await fetchShopifyThemeAssets({
      shopId,
      encryptedToken: shopRecord.token,
      themeId,
      assetKeys,
    });

    const layoutLiquid =
      themeAssets.get('layout/theme.liquid') ??
      resolveBoilerplateAsset('layout/theme.liquid');
    const headerLiquid =
      themeAssets.get('sections/header.liquid') ??
      resolveBoilerplateAsset('sections/header.liquid');
    const footerLiquid =
      themeAssets.get('sections/footer.liquid') ??
      resolveBoilerplateAsset('sections/footer.liquid');

    if (!layoutLiquid || !headerLiquid || !footerLiquid) {
      return proxyResponse(
        request,
        searchParams,
        'Required theme layout assets are missing from the preview theme',
        500,
      );
    }

    if (wantsJsonResponse(request, searchParams)) {
      return NextResponse.json({
        ok: true,
        preview_id: previewRow.preview_id,
        preview_theme_id: previewRow.preview_theme_id,
        prompt: previewRow.prompt,
        shop: shopDomain,
        themeId,
        theme_data_keys: Object.keys(themeData),
      });
    }

    const html = await renderThemePreviewHtml({
      shopDomain,
      themeId,
      shopName,
      layoutLiquid,
      headerLiquid,
      footerLiquid,
      themeAssets,
      indexConfig,
      headerGroupJson: themeAssets.get('sections/header-group.json') ?? null,
      footerGroupJson: themeAssets.get('sections/footer-group.json') ?? null,
    });

    return new NextResponse(html, {
      status: 200,
      headers: iframeFriendlyHtmlHeaders(),
    });
  } catch (error) {
    console.error('[app-proxy] Unhandled error:', error);
    if (error instanceof ShopifyThemeDeployError) {
      return proxyResponse(
        request,
        searchParams,
        error.message,
        error.statusCode && error.statusCode < 500 ? error.statusCode : 502,
      );
    }

    if (error instanceof Error) {
      console.error('[app-proxy] Stack trace:', error.stack);
    }

    return proxyResponse(
      request,
      searchParams,
      'App proxy request failed',
      500,
    );
  }
}
