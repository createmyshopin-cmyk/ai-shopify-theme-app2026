export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';

import { prisma } from '@/lib/prisma';
import { extractThemeSettingsFromThemeData } from '@/lib/ai-theme-settings';
import {
  publishIndexTemplateToLiveTheme,
  ShopifyThemeDeployError,
} from '@/lib/shopify-theme-deploy';
import { normalizeShop } from '@/lib/shopify-shop-client';
import {
  validateShopifyLayoutConfig,
  type ShopifyTemplateConfig,
} from '@/lib/shopify-layout';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { readJsonBody } from '@/lib/read-json-body';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type PublishBody = {
  preview_id?: unknown;
  shop?: unknown;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function extractIndexConfig(themeData: Record<string, unknown>): ShopifyTemplateConfig | null {
  const indexTemplate = themeData['index.json'];
  const validation = validateShopifyLayoutConfig(indexTemplate, 'index.json');

  if (!validation.valid) {
    return null;
  }

  return validation.config;
}

export async function POST(request: NextRequest) {
  try {
    const body = await readJsonBody<PublishBody>(request);
    if (!body) {
      return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
    }

    const previewId =
      typeof body.preview_id === 'string' ? body.preview_id.trim() : '';
    const shopRaw = typeof body.shop === 'string' ? body.shop.trim() : '';

    if (!previewId) {
      return NextResponse.json(
        { error: 'preview_id is required' },
        { status: 400 },
      );
    }

    if (!UUID_REGEX.test(previewId)) {
      return NextResponse.json(
        { error: 'preview_id must be a valid UUID' },
        { status: 400 },
      );
    }

    if (!shopRaw) {
      return NextResponse.json({ error: 'shop is required' }, { status: 400 });
    }

    const shopId = normalizeShop(shopRaw);

    const { data: preview, error: previewError } = await supabaseAdmin
      .from('theme_previews')
      .select('preview_id, theme_data, prompt')
      .eq('preview_id', previewId)
      .maybeSingle();

    if (previewError) {
      console.error('[theme/publish] Failed to load preview:', previewError);
      return NextResponse.json(
        { error: 'Failed to load theme preview' },
        { status: 500 },
      );
    }

    if (!preview) {
      return NextResponse.json(
        { error: 'Theme preview not found' },
        { status: 404 },
      );
    }

    if (!isRecord(preview.theme_data)) {
      return NextResponse.json(
        { error: 'Preview does not contain valid theme_data' },
        { status: 422 },
      );
    }

    const indexConfig = extractIndexConfig(preview.theme_data);
    if (!indexConfig) {
      return NextResponse.json(
        { error: 'Preview is missing a valid index.json layout' },
        { status: 422 },
      );
    }

    const shopRecord = await prisma.shops.findUnique({
      where: { shop_id: shopId },
      select: { token: true },
    });

    if (!shopRecord?.token) {
      return NextResponse.json(
        {
          error:
            'No Shopify offline session found for this shop. Re-install or re-authenticate the app.',
        },
        { status: 401 },
      );
    }

    const themeSettings =
      extractThemeSettingsFromThemeData(
        preview.theme_data,
        typeof preview.prompt === 'string' ? preview.prompt : '',
      ) ?? undefined;

    const deployment = await publishIndexTemplateToLiveTheme({
      shopId,
      encryptedToken: shopRecord.token,
      indexConfig,
      themeSettings,
    });

    return NextResponse.json(
      {
        ok: true,
        preview_id: previewId,
        shop: shopId,
        theme_id: deployment.themeId,
        asset_key: deployment.assetKey,
      },
      { status: 200 },
    );
  } catch (error) {
    if (error instanceof ShopifyThemeDeployError) {
      console.error('[theme/publish] Shopify deployment failed:', {
        shopId: error.shopId,
        endpoint: error.endpoint,
        statusCode: error.statusCode,
        responseBody: error.responseBody,
      });

      return NextResponse.json(
        { error: error.message },
        { status: error.statusCode && error.statusCode < 500 ? error.statusCode : 502 },
      );
    }

    console.error('[theme/publish] Unhandled error:', error);
    return NextResponse.json(
      { error: 'Failed to publish theme layout' },
      { status: 500 },
    );
  }
}
