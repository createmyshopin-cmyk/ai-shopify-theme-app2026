export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';

import { prisma } from '@/lib/prisma';
import { extractThemeSettingsFromThemeData } from '@/lib/ai-theme-settings';
import { generatePreviewThemeData } from '@/lib/preview-theme-generator';
import {
  deployIndexLayoutToAiPreviewTheme,
  ShopifyThemeDeployError,
} from '@/lib/shopify-theme-deploy';
import { normalizeShop } from '@/lib/shopify-shop-client';
import {
  validateShopifyLayoutConfig,
  type ShopifyTemplateConfig,
} from '@/lib/shopify-layout';
import type { AiThemeSettings } from '@/lib/ai-theme-settings';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { readJsonBody } from '@/lib/read-json-body';

type SavePreviewBody = {
  prompt?: unknown;
  shop?: unknown;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function extractIndexConfig(
  themeData: Record<string, unknown>,
): ShopifyTemplateConfig | null {
  const indexTemplate = themeData['index.json'];
  const validation = validateShopifyLayoutConfig(indexTemplate, 'index.json');

  if (!validation.valid) {
    return null;
  }

  return validation.config;
}

export async function POST(request: NextRequest) {
  try {
    const body = await readJsonBody<SavePreviewBody>(request);
    if (!body) {
      return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
    }

    const { prompt, shop: shopRaw } = body;

    if (typeof prompt !== 'string' || !prompt.trim()) {
      return NextResponse.json(
        { error: 'prompt is required and must be a non-empty string' },
        { status: 400 },
      );
    }

    if (typeof shopRaw !== 'string' || !shopRaw.trim()) {
      return NextResponse.json(
        { error: 'shop is required' },
        { status: 400 },
      );
    }

    const trimmedPrompt = prompt.trim();
    const shopId = normalizeShop(shopRaw);

    let themeData: Record<string, unknown>;
    try {
      themeData = await generatePreviewThemeData(trimmedPrompt);
    } catch (error) {
      console.error('AI theme preview generation failed:', error);
      return NextResponse.json(
        {
          error:
            error instanceof Error
              ? error.message
              : 'Failed to generate theme preview with AI',
        },
        { status: 502 },
      );
    }

    const indexConfig = extractIndexConfig(themeData);
    if (!indexConfig) {
      return NextResponse.json(
        { error: 'Generated theme data is missing a valid index.json layout' },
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

    const themeSettings: AiThemeSettings | null =
      extractThemeSettingsFromThemeData(themeData, trimmedPrompt) ?? null;

    let previewThemeId: number;
    try {
      const deployment = await deployIndexLayoutToAiPreviewTheme({
        shopId,
        encryptedToken: shopRecord.token,
        indexConfig,
        themeSettings: themeSettings ?? undefined,
      });
      previewThemeId = deployment.themeId;
    } catch (error) {
      if (error instanceof ShopifyThemeDeployError) {
        console.error('[save-preview] Shopify preview theme deploy failed:', {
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

      console.error('[save-preview] Shopify preview theme deploy failed:', error);
      return NextResponse.json(
        { error: 'Failed to deploy preview theme to Shopify' },
        { status: 502 },
      );
    }

    const { data, error } = await supabaseAdmin
      .from('theme_previews')
      .insert({
        prompt: trimmedPrompt,
        theme_data: themeData,
        preview_theme_id: previewThemeId,
      })
      .select('preview_id, preview_theme_id')
      .single();

    if (error) {
      console.error('Failed to save theme preview:', error);
      return NextResponse.json(
        { error: 'Failed to save theme preview' },
        { status: 500 },
      );
    }

    return NextResponse.json(
      {
        preview_id: data.preview_id,
        preview_theme_id: data.preview_theme_id,
        layout_config: indexConfig,
        theme_settings: themeSettings,
      },
      { status: 201 },
    );
  } catch (error) {
    console.error('Failed to save theme preview:', error);
    return NextResponse.json(
      { error: 'Failed to save theme preview' },
      { status: 500 },
    );
  }
}
