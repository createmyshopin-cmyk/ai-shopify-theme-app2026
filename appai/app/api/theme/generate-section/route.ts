import { NextRequest, NextResponse } from 'next/server';
import { generateSectionCode } from '@/lib/section-code-generator';
import { uploadAndGetPreview, buildSectionPreviewUrls } from '@/lib/shopify-asset-push';
import { prisma } from '@/lib/prisma';
import { resolveShopFromUrl } from '@/lib/shopify-shop-client';

export const runtime = 'nodejs';
// LLM generation + Shopify upload can take up to 60 s total
export const maxDuration = 90;

// ---------------------------------------------------------------------------
// POST /api/theme/generate-section
// ---------------------------------------------------------------------------
// Request body:
//   {
//     prompt:      string   — required — e.g. "Luxury hero with video background"
//     sectionName?: string  — optional slug override
//     themeId?:    number   — if provided, auto-pushes asset to that Shopify theme
//     shopDomain?: string   — required when themeId is provided
//   }
//
// Response 200:
//   {
//     key:              string   — "sections/horizon-luxury-hero.liquid"
//     value:            string   — full .liquid file content
//     sectionType:      string   — "horizon-luxury-hero"
//     retrievedSections: [...]
//     pushed?:          boolean  — true if uploaded to Shopify
//     previewUrls?: {
//       storePreview:     string
//       sectionRenderApi: string
//       iframePreview:    string
//     }
//     pushError?:       string   — present when push failed (non-fatal)
//   }
//
// Response 422 / 500:
//   { error: string }

export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }

  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ error: 'Request body must be a JSON object.' }, { status: 400 });
  }

  const raw = body as Record<string, unknown>;
  const { prompt, sectionName } = raw;
  const themeId = typeof raw.themeId === 'number' ? raw.themeId : undefined;
  const shopDomainParam =
    typeof raw.shopDomain === 'string' ? raw.shopDomain.trim() : undefined;

  if (typeof prompt !== 'string' || !prompt.trim()) {
    return NextResponse.json(
      { error: '`prompt` is required and must be a non-empty string.' },
      { status: 422 },
    );
  }

  if (themeId !== undefined && !shopDomainParam) {
    // Try to resolve shop from request URL params as fallback
    const shopFromUrl = resolveShopFromUrl(req.nextUrl.searchParams);
    if (!shopFromUrl) {
      return NextResponse.json(
        { error: '`shopDomain` is required when `themeId` is provided.' },
        { status: 422 },
      );
    }
  }

  // 1. Generate the Liquid section via RAG + LLM ─────────────────────────────
  let generated: Awaited<ReturnType<typeof generateSectionCode>>;
  try {
    generated = await generateSectionCode({
      prompt: (prompt as string).trim(),
      sectionName: typeof sectionName === 'string' ? sectionName.trim() || undefined : undefined,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[generate-section] Generation error:', message);
    return NextResponse.json({ error: message }, { status: 500 });
  }

  // 2. If themeId is provided, push the asset to Shopify ────────────────────
  if (themeId === undefined) {
    // Generation only — no push
    return NextResponse.json(
      { ...generated, pushed: false },
      { status: 200 },
    );
  }

  // Resolve shopDomain: prefer explicit param, fall back to URL param or DB
  let shopDomain = shopDomainParam ?? resolveShopFromUrl(req.nextUrl.searchParams);

  // If we still don't have the shop, try the DB (any installed shop)
  if (!shopDomain) {
    try {
      const shop = await prisma.shops.findFirst({ select: { shop_id: true } });
      shopDomain = shop?.shop_id ?? '';
    } catch {
      shopDomain = '';
    }
  }

  if (!shopDomain) {
    return NextResponse.json(
      { ...generated, pushed: false, pushError: 'Could not resolve shopDomain.' },
      { status: 200 },
    );
  }

  // Retrieve the encrypted access token from the DB
  let encryptedToken: string | null = null;
  try {
    const shop = await prisma.shops.findUnique({
      where: { shop_id: shopDomain },
      select: { token: true },
    });
    encryptedToken = shop?.token ?? null;
  } catch (err) {
    console.error('[generate-section] DB token lookup failed:', err);
  }

  if (!encryptedToken) {
    return NextResponse.json(
      {
        ...generated,
        pushed: false,
        pushError: `No access token found for shop "${shopDomain}". Install the app first.`,
      },
      { status: 200 },
    );
  }

  const pushResult = await uploadAndGetPreview({
    shopDomain,
    encryptedToken,
    themeId,
    assetKey: generated.key,
    liquidContent: generated.value,
  });

  if (!pushResult.success) {
    return NextResponse.json(
      {
        ...generated,
        pushed: false,
        pushError: pushResult.shopifyErrors.join('; '),
        shopifyStatusCode: pushResult.statusCode,
        // Still return previewUrls so the frontend can link to the store
        previewUrls: buildSectionPreviewUrls({
          shopDomain,
          themeId,
          sectionType: generated.sectionType,
        }),
      },
      { status: 200 },
    );
  }

  return NextResponse.json(
    {
      ...generated,
      pushed: true,
      asset: pushResult.asset,
      previewUrls: pushResult.previewUrls,
    },
    { status: 200 },
  );
}
