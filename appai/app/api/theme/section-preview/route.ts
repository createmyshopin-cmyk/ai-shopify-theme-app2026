/**
 * GET /api/theme/section-preview
 *
 * Proxy for the Shopify Section Rendering API. Fetches native Liquid-rendered
 * HTML from the storefront via fetchSectionRenderHtml() and returns an
 * embeddable document (Horizon baseline CSS + Shopify section chunk) for
 * <iframe> embedding.
 *
 * Query params:
 *   shopDomain  — e.g. "my-store.myshopify.com"
 *   themeId     — numeric Shopify theme ID
 *   sectionType — section slug, e.g. "horizon-testimonial-carousel"
 */

import { NextRequest, NextResponse } from 'next/server';
import {
  fetchSectionRenderHtml,
  SectionRenderUnavailableError,
} from '@/lib/shopify-asset-push';

export const runtime = 'nodejs';
export const maxDuration = 20;

const FRAME_HEADERS = {
  'X-Frame-Options': 'ALLOWALL',
  'Content-Security-Policy': 'frame-ancestors *',
  'X-Content-Type-Options': 'nosniff',
} as const;

const SUCCESS_HEADERS = {
  ...FRAME_HEADERS,
  'Content-Type': 'text/html; charset=utf-8',
  'X-Section-Source': 'shopify-section-rendering-api',
  'Cache-Control': 'public, max-age=30',
} as const;

function gatewayError(
  status: number,
  body: Record<string, unknown>,
): NextResponse {
  return NextResponse.json(body, {
    status,
    headers: {
      ...FRAME_HEADERS,
      'Content-Type': 'application/json',
    },
  });
}

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const shopDomain = sp.get('shopDomain')?.trim();
  const themeIdRaw = sp.get('themeId');
  const sectionType = sp.get('sectionType')?.trim();

  if (!shopDomain || !themeIdRaw || !sectionType) {
    return gatewayError(400, {
      error: 'Missing parameters',
      required: ['shopDomain', 'themeId', 'sectionType'],
    });
  }

  const themeId = Number.parseInt(themeIdRaw, 10);
  if (!Number.isFinite(themeId) || themeId <= 0) {
    return gatewayError(400, {
      error: 'Invalid themeId',
      themeId: themeIdRaw,
    });
  }

  try {
    const { html, fromShopify } = await fetchSectionRenderHtml({
      shopDomain,
      themeId,
      sectionType,
    });

    if (!fromShopify) {
      return gatewayError(502, {
        error: 'Native Shopify section HTML was not returned',
        shopDomain,
        themeId,
        sectionType,
      });
    }

    return new NextResponse(html, {
      status: 200,
      headers: SUCCESS_HEADERS,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[section-preview] Error:', message);

    const errorBody: Record<string, unknown> = {
      error: message,
      shopDomain,
      themeId,
      sectionType,
    };

    if (err instanceof SectionRenderUnavailableError) {
      errorBody.storefrontUrl = err.storefrontUrl;
      if (err.status !== undefined) {
        errorBody.shopifyStatus = err.status;
      }
    }

    return gatewayError(502, errorBody);
  }
}
