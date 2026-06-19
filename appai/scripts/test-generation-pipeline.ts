/**
 * test-generation-pipeline.ts
 *
 * End-to-end integration test for POST /api/theme/generate-section.
 *
 * Prerequisites:
 *   1. Next.js dev server running (e.g. `npm run dev` / `shopify app dev`)
 *   2. Shop token in Postgres — run `npm run db:seed-shop` if push fails
 *   3. Pinecone horizon-catalog populated — run sync script if RAG returns 0 hits
 *
 * Usage:
 *   npx ts-node -r dotenv/config scripts/test-generation-pipeline.ts
 *   TEST_API_BASE_URL=http://127.0.0.1:3000 npx ts-node -r dotenv/config scripts/test-generation-pipeline.ts
 *   GENERATION_ONLY=1 npx ts-node -r dotenv/config scripts/test-generation-pipeline.ts
 *
 * Optional env:
 *   TEST_API_BASE_URL     — default http://127.0.0.1:3000
 *   SHOPIFY_THEME_ID      — skip theme auto-discovery
 *   SHOPIFY_SHOP_ID       — shop domain (default themeprov2.myshopify.com)
 *   SHOPIFY_ACCESS_TOKEN  — for theme list API (auto-discovery)
 *   GENERATION_ONLY=1     — skip themeId / Shopify push assertions
 */

import 'dotenv/config';
import { mkdirSync, writeFileSync } from 'fs';
import { join } from 'path';

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------

const FULL_CONTEXT_SCORE_THRESHOLD = 0.85;
const SHOPIFY_API_VERSION = '2026-04';
const REQUEST_TIMEOUT_MS = 120_000;

const TEST_PROMPT =
  'Create a premium minimalist product testimonial carousel with sliding animation';

/** Short slug keeps asset key under Shopify's 50-char filename limit. */
const TEST_SECTION_NAME = 'testimonial-carousel';

const DEFAULT_SHOP = 'themeprov2.myshopify.com';
const AI_PREVIEW_THEME_NAME = 'AI-Generated Draft Preview';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface RetrievedSection {
  sectionType: string;
  schemaName: string;
  category: string;
  score: number;
}

interface GenerateSectionResponse {
  key?: string;
  value?: string;
  sectionType?: string;
  retrievedSections?: RetrievedSection[];
  pushed?: boolean;
  pushError?: string;
  shopifyStatusCode?: number;
  previewUrls?: {
    storePreview?: string;
    sectionRenderApi?: string;
    iframePreview?: string;
  };
  asset?: { key?: string; theme_id?: number };
  error?: string;
}

interface CheckResult {
  name: string;
  passed: boolean;
  detail?: string;
}

interface ShopifyTheme {
  id: number;
  name?: string;
  role?: string;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function log(section: string, message: string): void {
  console.log(`[${section}] ${message}`);
}

function normalizeShop(domain: string): string {
  return domain
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/$/, '');
}

function resolveApiBaseUrl(): string {
  const raw =
    process.env.TEST_API_BASE_URL?.trim() ||
    process.env.SHOPIFY_APP_URL?.trim() ||
    'http://127.0.0.1:3000';

  // Self-signed https://localhost often breaks Node fetch — prefer plain HTTP locally.
  if (raw.startsWith('https://localhost') || raw.startsWith('https://127.0.0.1')) {
    return raw.replace('https://', 'http://');
  }

  return raw.replace(/\/$/, '');
}

function resolveShopDomain(): string {
  return normalizeShop(
    process.env.SHOPIFY_SHOP_ID?.trim() ||
      process.env.SHOPIFY_DEV_STORE?.trim() ||
      process.env.DEV_SHOP_ID?.trim() ||
      DEFAULT_SHOP,
  );
}

function resolveAccessToken(): string {
  const token =
    process.env.SHOPIFY_DEV_ACCESS_TOKEN?.trim() ||
    process.env.SHOPIFY_ACCESS_TOKEN?.trim();
  if (!token) {
    throw new Error(
      'Set SHOPIFY_DEV_ACCESS_TOKEN or SHOPIFY_ACCESS_TOKEN for theme auto-discovery.',
    );
  }
  return token;
}

function isGenerationOnly(): boolean {
  return ['1', 'true', 'yes'].includes(
    (process.env.GENERATION_ONLY ?? '').trim().toLowerCase(),
  );
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = REQUEST_TIMEOUT_MS,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function resolveThemeId(shopDomain: string): Promise<number> {
  const explicit = process.env.SHOPIFY_THEME_ID?.trim();
  if (explicit) {
    const id = Number.parseInt(explicit, 10);
    if (!Number.isFinite(id) || id <= 0) {
      throw new Error(`Invalid SHOPIFY_THEME_ID: "${explicit}"`);
    }
    log('setup', `Using SHOPIFY_THEME_ID=${id}`);
    return id;
  }

  const accessToken = resolveAccessToken();
  const url = `https://${shopDomain}/admin/api/${SHOPIFY_API_VERSION}/themes.json`;

  log('setup', `Discovering draft theme via Admin API for ${shopDomain}...`);

  const response = await fetchWithTimeout(
    url,
    {
      method: 'GET',
      headers: {
        'X-Shopify-Access-Token': accessToken,
        Accept: 'application/json',
      },
    },
    30_000,
  );

  const bodyText = await response.text();
  if (!response.ok) {
    throw new Error(
      `Theme list failed (${response.status}): ${bodyText.slice(0, 300)}`,
    );
  }

  const payload = JSON.parse(bodyText) as { themes?: ShopifyTheme[] };
  const themes = payload.themes ?? [];

  if (themes.length === 0) {
    throw new Error('No themes returned from Shopify Admin API.');
  }

  const aiPreview = themes.find((t) => t.name?.trim() === AI_PREVIEW_THEME_NAME);
  const draft =
    themes.find((t) => t.role === 'unpublished' || t.role === 'development') ??
    themes.find((t) => t.role !== 'main');

  const chosen = aiPreview ?? draft ?? themes[0];

  log(
    'setup',
    `Selected theme id=${chosen.id} name="${chosen.name ?? 'unknown'}" role=${chosen.role ?? 'unknown'}`,
  );

  return chosen.id;
}

function extractSchemaName(liquid: string): string | null {
  const match = liquid.match(/\{%-?\s*schema\s*-?%\}([\s\S]*?)\{%-?\s*endschema\s*-?%\}/i);
  if (!match?.[1]) return null;
  try {
    const schema = JSON.parse(match[1].trim()) as { name?: string };
    return typeof schema.name === 'string' ? schema.name : null;
  } catch {
    return null;
  }
}

function runChecks(
  data: GenerateSectionResponse,
  options: { expectPush: boolean },
): CheckResult[] {
  const checks: CheckResult[] = [];
  const liquid = data.value ?? '';

  // Pinecone retrieval
  const retrieved = data.retrievedSections ?? [];
  checks.push({
    name: 'Pinecone returned catalog matches',
    passed: retrieved.length > 0,
    detail: retrieved.length
      ? `${retrieved.length} hit(s)`
      : 'retrievedSections is empty — run sync-horizon-to-pinecone?',
  });

  const fullCount = retrieved.filter((r) => r.score >= FULL_CONTEXT_SCORE_THRESHOLD).length;
  const compactCount = retrieved.length - fullCount;
  checks.push({
    name: 'Hybrid RAG score gating observable',
    passed: retrieved.length > 0,
    detail: `${fullCount} full-context (≥${FULL_CONTEXT_SCORE_THRESHOLD}), ${compactCount} compact-only`,
  });

  if (retrieved.length > 0) {
    const top = [...retrieved].sort((a, b) => b.score - a.score)[0];
    checks.push({
      name: 'Top match is testimonial-related category',
      passed: ['testimonials', 'editorial', 'hero', 'ugc'].includes(top.category),
      detail: `top=${top.sectionType} category=${top.category} score=${top.score.toFixed(4)}`,
    });
  }

  // Liquid output quality
  checks.push({
    name: 'Liquid output present',
    passed: liquid.length > 100 && !/^I cannot fulfill/i.test(liquid.trim()),
    detail:
      liquid.length <= 100
        ? `${liquid.length} chars — ${liquid.trim().slice(0, 80)}`
        : `${liquid.length} chars`,
  });

  checks.push({
    name: 'Markdown fences stripped',
    passed: !liquid.trimStart().startsWith('```'),
    detail: liquid.trimStart().slice(0, 40),
  });

  checks.push({
    name: 'Contains {% schema %} block',
    passed: liquid.includes('{% schema %}') && liquid.includes('{% endschema %}'),
  });

  const schemaName = extractSchemaName(liquid);
  checks.push({
    name: 'Schema name extracted from output',
    passed: Boolean(schemaName && schemaName.length > 0),
    detail: schemaName ?? 'parse failed',
  });

  if (schemaName && data.sectionType) {
    const slugHint = data.sectionType.replace(/^horizon-/, '').replace(/-/g, ' ');
    checks.push({
      name: 'Schema name is dynamically unique (not generic placeholder)',
      passed:
        !/reference example|editorial newsletter/i.test(schemaName) &&
        schemaName.length >= 8,
      detail: `"${schemaName}" (sectionType=${data.sectionType})`,
    });
    checks.push({
      name: 'Schema name relates to generated section slug',
      passed:
        schemaName.toLowerCase().includes('testimonial') ||
        schemaName.toLowerCase().includes('carousel') ||
        schemaName.toLowerCase().includes(slugHint.split(' ')[0] ?? ''),
      detail: `schema="${schemaName}" slugHint="${slugHint}"`,
    });
  }

  checks.push({
    name: 'Asset key follows sections/horizon-*.liquid convention',
    passed: Boolean(data.key?.match(/^sections\/horizon-.+\.liquid$/)),
    detail: data.key,
  });

  // Shopify push
  if (options.expectPush) {
    checks.push({
      name: 'Shopify auto-push succeeded',
      passed: data.pushed === true,
      detail: data.pushError ?? (data.pushed ? 'pushed=true' : 'pushed=false'),
    });

    checks.push({
      name: 'iframePreview URL returned',
      passed: Boolean(data.previewUrls?.iframePreview?.includes('/api/theme/section-preview')),
      detail: data.previewUrls?.iframePreview,
    });

    checks.push({
      name: 'storePreview URL returned',
      passed: Boolean(data.previewUrls?.storePreview?.includes('preview_theme_id=')),
      detail: data.previewUrls?.storePreview,
    });
  }

  return checks;
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  const apiBase = resolveApiBaseUrl();
  const shopDomain = resolveShopDomain();
  const generationOnly = isGenerationOnly();
  const endpoint = `${apiBase}/api/theme/generate-section`;

  console.log('\n=== Section Generation Pipeline — E2E Test ===\n');
  log('config', `API base:     ${apiBase}`);
  log('config', `Shop:         ${shopDomain}`);
  log('config', `Prompt:       ${TEST_PROMPT}`);
  log('config', `Push enabled: ${!generationOnly}`);

  // Preflight: dev server reachable
  try {
    const health = await fetchWithTimeout(`${apiBase}/`, { method: 'GET' }, 10_000);
    log('preflight', `Dev server responded HTTP ${health.status}`);
  } catch (err) {
    throw new Error(
      `Cannot reach dev server at ${apiBase}. Start Next.js first. (${err instanceof Error ? err.message : err})`,
    );
  }

  let themeId: number | undefined;
  if (!generationOnly) {
    themeId = await resolveThemeId(shopDomain);
    log('setup', 'Ensure shop token is seeded: npm run db:seed-shop');
  }

  const requestBody: Record<string, unknown> = {
    prompt: TEST_PROMPT,
    sectionName: TEST_SECTION_NAME,
    shopDomain,
  };
  if (themeId !== undefined) {
    requestBody.themeId = themeId;
  }

  log('request', `POST ${endpoint}`);
  console.log('Request body:', JSON.stringify(requestBody, null, 2));

  const startedAt = Date.now();
  let response: Response;

  try {
    response = await fetchWithTimeout(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(requestBody),
    });
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error(`Request timed out after ${REQUEST_TIMEOUT_MS}ms`);
    }
    throw err;
  }

  const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(1);
  const rawText = await response.text();

  let data: GenerateSectionResponse;
  try {
    data = JSON.parse(rawText) as GenerateSectionResponse;
  } catch {
    console.error('\n--- Raw response (non-JSON) ---\n', rawText.slice(0, 2000));
    throw new Error(`Expected JSON response, got HTTP ${response.status}`);
  }

  console.log(`\n--- Response HTTP ${response.status} (${elapsedSec}s) ---\n`);
  console.log(JSON.stringify(
    {
      ...data,
      value: data.value
        ? `[liquid omitted — ${data.value.length} chars, first 120 shown below]`
        : undefined,
    },
    null,
    2,
  ));

  if (data.value) {
    console.log('\n--- Liquid preview (first 120 chars) ---\n');
    console.log(data.value.slice(0, 120));
    console.log('...\n');

    const outDir = join(process.cwd(), 'scripts', '.test-output');
    mkdirSync(outDir, { recursive: true });
    const outFile = join(outDir, data.key?.replace(/\//g, '_') ?? 'generated-section.liquid');
    writeFileSync(outFile, data.value, 'utf-8');
    log('artifact', `Full liquid saved to ${outFile}`);
  }

  if (data.retrievedSections?.length) {
    console.log('\n--- Pinecone retrieval breakdown ---\n');
    for (const hit of data.retrievedSections) {
      const tier =
        hit.score >= FULL_CONTEXT_SCORE_THRESHOLD ? 'FULL CONTEXT' : 'COMPACT ONLY';
      console.log(
        `  • ${hit.sectionType} [${tier}] score=${hit.score.toFixed(4)} category=${hit.category}`,
      );
    }
  }

  const checks = runChecks(data, { expectPush: !generationOnly });

  console.log('\n--- Assertions ---\n');
  let failed = 0;
  for (const check of checks) {
    const icon = check.passed ? '✓' : '✗';
    console.log(`  ${icon} ${check.name}`);
    if (check.detail) console.log(`      ${check.detail}`);
    if (!check.passed) failed++;
  }

  // Optional: probe iframe preview endpoint
  if (data.previewUrls?.iframePreview) {
    const iframeUrl = data.previewUrls.iframePreview.replace(
      /^https:\/\/(localhost|127\.0\.0\.1)/,
      'http://$1',
    );
    try {
      const previewRes = await fetchWithTimeout(iframeUrl, {
        method: 'GET',
        headers: { Accept: 'text/html' },
      }, 20_000);
      log(
        'iframe',
        `GET iframePreview → HTTP ${previewRes.status} (${previewRes.headers.get('content-type')})`,
      );
    } catch (err) {
      log(
        'iframe',
        `iframePreview fetch failed: ${err instanceof Error ? err.message : err}`,
      );
    }
  }

  console.log('\n--- Summary ---\n');
  if (response.status >= 400 || data.error) {
    console.error(`FAIL — API error: ${data.error ?? response.status}`);
    process.exit(1);
  }

  if (failed > 0) {
    console.error(`FAIL — ${failed}/${checks.length} assertion(s) failed`);
    process.exit(1);
  }

  console.log(`PASS — ${checks.length}/${checks.length} assertions passed in ${elapsedSec}s`);
  if (data.previewUrls?.iframePreview) {
    console.log(`\nOpen iframe preview:\n  ${data.previewUrls.iframePreview}\n`);
  }
}

main().catch((err: unknown) => {
  console.error('\nPipeline test failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
