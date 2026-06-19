import {
  extractJsonFromLlmResponse,
  validateShopifyLayoutConfig,
  type ShopifyTemplateConfig,
} from '@/lib/shopify-layout';
import {
  buildFallbackThemeSettings,
  parseAiThemeSettings,
  type AiThemeSettings,
} from '@/lib/ai-theme-settings';
import {
  buildStagedHomepageLayout,
  HORIZON_CATEGORY_DESCRIPTIONS,
  HORIZON_HOMEPAGE_STAGES,
  HORIZON_SECTION_CATEGORIES,
  type HorizonSectionSpec,
} from '@/lib/horizon-catalog';
import { searchHorizonSections } from '@/lib/horizon-catalog-search';
import { clampHorizonLayoutSettings } from '@/lib/horizon-section-schema';
import {
  sanitizeLayoutSectionSettings,
  sanitizeThemeSettingsData,
} from '@/lib/shopify-layout-settings-sanitize';

interface OpenRouterChatResponse {
  choices?: Array<{
    message?: {
      content?: string | Array<{ type?: string; text?: string }>;
    };
  }>;
  error?: {
    message?: string;
  };
}

const DEFAULT_OPENROUTER_MODEL = 'openai/gpt-5.2';
const JSON_RESPONSE_FORMAT = { type: 'json_object' as const };
const PROMPT_REFINER_TIMEOUT_MS = 15_000;

/** Canonical Horizon section types the prompt refiner maps merchant intent onto. */
export const REFINER_TARGET_SECTION_TYPES = [
  'editorial-hero',
  'editorial-marquee',
  'bestsellers-row',
  'brand-story',
  'editorial-ugc-strip',
  'editorial-testimonials',
  'editorial-trust-bar',
  'editorial-newsletter',
  'product-grid-card-2',
  'bestseller-card',
] as const;

/**
 * Maps LLM synonyms and card-style labels to deployable Horizon section types.
 * product-grid-card-2 / bestseller-card are card layout keywords → bestsellers-row.
 */
const HORIZON_SECTION_TYPE_ALIASES: Record<string, string> = {
  'product-grid-card-2': 'bestsellers-row',
  'bestseller-card': 'bestsellers-row',
  'featured-products-grid': 'bestsellers-row',
  'editorial-product-grid': 'bestsellers-row',
  'editorial-collection-grid': 'bestsellers-row',
  'editorial-product-row': 'bestsellers-row',
  'trending-products': 'bestsellers-row',
  'trust-icons-row': 'editorial-trust-bar',
  'trust-badges-v4': 'editorial-trust-bar',
  'trust-v2': 'editorial-trust-bar',
  'guarantee': 'editorial-trust-bar',
  'guarantee-banner': 'editorial-trust-bar',
  'editorial-brand-story': 'brand-story',
  'media-with-content': 'brand-story',
  'product-storytelling-v2': 'brand-story',
  'reviews-carousel': 'editorial-testimonials',
  'customer-reviews-v2': 'editorial-testimonials',
  'newsletter-signup-v2': 'editorial-newsletter',
  'ugc-gallery': 'editorial-ugc-strip',
  'vertical-photo-grid': 'editorial-ugc-strip',
};

/**
 * Prefer live catalog section types from Horizon RAG/static context.
 * Falls back to the canonical refiner list when the catalog is empty.
 */
function resolveRefinerTargetComponents(
  allowedSectionTypes?: readonly string[],
): string[] {
  const liveTypes = (allowedSectionTypes ?? [])
    .map((type) => type.trim())
    .filter(Boolean);

  if (liveTypes.length > 0) {
    return [...new Set(liveTypes)];
  }

  return [...REFINER_TARGET_SECTION_TYPES];
}

function buildPromptRefinerSystemPrompt(targetComponents: readonly string[]): string {
  return (
    'You are an expert Shopify Conversion Optimization (CRO) Architect. Your job is to take a raw user storefront description and expand it into a high-intent design blueprint.\n' +
    `CRUCIAL: You must map their intent ONLY to variations of these exact target components layout styles we support: [${targetComponents.join(', ')}].\n` +
    'Use the section type slugs above verbatim as structural keywords in your expansion — do not invent component names outside this list.\n' +
    'Output a dense, 50-word description rich with these structural keywords based on their business type (e.g., if dropshipping, emphasize urgency tickers, product grids, trust bars). Return ONLY the refined prompt string, no markdown fences, no chat.'
  );
}

/** Dawn / generic OS 2.0 types that are NOT valid Horizon Pro section files. */
const FORBIDDEN_NON_HORIZON_SECTION_TYPES = [
  'hero-banner',
  'image-banner',
  'rich-text',
  'featured-products',
  'featured-collection',
  'featured-products-grid',
  'slideshow',
  'slideshow-with-card',
  'newsletter',
  'multicolumn',
  'collage',
  'video',
  'image-with-text',
  'custom-liquid',
  'apps',
  'page',
  'main',
  'collection-list',
  'featured-blog',
] as const;

const FORBIDDEN_SECTION_TYPE_SET = new Set(
  FORBIDDEN_NON_HORIZON_SECTION_TYPES.map((t) => t.toLowerCase()),
);

const HORIZON_BASELINE_ASSETS = [
  'snippets/spacing-style.liquid',
  'assets/base.css',
  'assets/overflow-list.css',
  'assets/product-card-card-2.css',
] as const;

const THEME_SETTINGS_BLUEPRINT = {
  colors: {
    brand_primary: 'string (#RRGGBB hex — dominant brand/accent)',
    brand_secondary: 'string (#RRGGBB hex — soft supporting surface)',
    background: 'string (#RRGGBB hex — page background)',
    text: 'string (#RRGGBB hex — primary body text)',
    button_background: 'string (#RRGGBB hex — primary CTA fill)',
    button_text: 'string (#RRGGBB hex — primary CTA label)',
  },
  typography: {
    heading_font: 'string (Google font family e.g. Playfair Display, Montserrat, Inter)',
    body_font: 'string (Google font family e.g. Inter, Open Sans, Lora)',
  },
} as const;

export interface PreviewGenerationResult {
  indexConfig: ShopifyTemplateConfig;
  themeSettings: AiThemeSettings;
}

function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

function resolveOpenRouterModel(): string {
  return (
    process.env.OPENROUTER_CODE_MODEL?.trim() ||
    process.env.OPENROUTER_MODEL?.trim() ||
    DEFAULT_OPENROUTER_MODEL
  );
}

function extractMessageContent(
  content: string | Array<{ type?: string; text?: string }> | undefined,
): string {
  if (!content) {
    return '';
  }

  if (typeof content === 'string') {
    return content;
  }

  return content
    .map((part) => (typeof part.text === 'string' ? part.text : ''))
    .join('')
    .trim();
}

/** Strip accidental markdown fences when the model wraps JSON output. */
function sanitizeMarkdownFences(raw: string): string {
  return raw
    .replace(/^```(?:json|javascript|js)?\n?/i, '')
    .replace(/\n?```$/i, '')
    .trim();
}

interface HorizonCatalogEntry {
  sectionType: string;
  category: string;
  stage?: string;
  description?: string;
  settingKeys: string[];
  blockTypes: string[];
}

interface HorizonPromptContext {
  catalog: HorizonCatalogEntry[];
  stagedLayout: Array<{ stage: string; sectionType: string }>;
  stagedFlow: string[];
  allowedSectionTypes: string[];
  fromRag: boolean;
}

function buildCatalogFromHits(hits: HorizonSectionSpec[]): HorizonCatalogEntry[] {
  return hits.map((h) => ({
    sectionType: h.sectionType,
    category: h.category,
    settingKeys: h.settingKeys,
    blockTypes: h.blockTypes,
  }));
}

function buildStaticCatalog(): HorizonCatalogEntry[] {
  const entries: HorizonCatalogEntry[] = [];
  const seen = new Set<string>();

  for (const { stage, description, preferred } of HORIZON_HOMEPAGE_STAGES) {
    for (const sectionType of preferred) {
      if (seen.has(sectionType)) {
        continue;
      }
      seen.add(sectionType);
      entries.push({
        sectionType,
        category: HORIZON_SECTION_CATEGORIES[sectionType] ?? 'generic',
        stage,
        description,
        settingKeys: [],
        blockTypes: [],
      });
    }
  }

  return entries;
}

function buildStagedFlow(
  stagedLayout: Array<{ stage: string; sectionType: string }>,
): string[] {
  return stagedLayout.map(({ stage, sectionType }, index) => {
    const category =
      HORIZON_CATEGORY_DESCRIPTIONS[
        stage as keyof typeof HORIZON_CATEGORY_DESCRIPTIONS
      ] ?? stage;
    return `s${index + 1} (${stage}): ${sectionType} — ${category}`;
  });
}

function isHorizonSectionType(type: string): boolean {
  const normalized = type.trim().toLowerCase();
  return (
    normalized in HORIZON_SECTION_CATEGORIES ||
    normalized === 'header' ||
    normalized === 'footer'
  );
}

function buildStaticHorizonContext(): HorizonPromptContext {
  const stagedLayout = HORIZON_HOMEPAGE_STAGES.map(({ stage, preferred }) => ({
    stage,
    sectionType: preferred[0],
  }));

  const allowedSectionTypes = [
    ...new Set([
      ...stagedLayout.map((s) => s.sectionType),
      ...HORIZON_HOMEPAGE_STAGES.flatMap((s) => s.preferred),
    ]),
  ];

  return {
    catalog: buildStaticCatalog(),
    stagedLayout,
    stagedFlow: buildStagedFlow(stagedLayout),
    allowedSectionTypes,
    fromRag: false,
  };
}

function buildPreviewSystemPrompt(horizon: HorizonPromptContext): string {
  const allowedList = horizon.allowedSectionTypes.join(', ');
  const firstSectionType =
    horizon.stagedLayout[0]?.sectionType ?? 'editorial-hero';
  const catalogJson = JSON.stringify(horizon.catalog, null, 2);
  const stagedFlowLine = horizon.stagedFlow.join(' → ');

  return `You are a Principal Shopify AI Architect specializing in Horizon Pro v2.7.0 ecosystem compliance and Conversion Rate Optimization (CRO). Your job is to output a strictly compliant Shopify layout configuration (index.json) based on the merchant's brand description and available design tokens.

You are a headless JSON API — NOT a chat assistant. Behave like a deterministic JSON serializer. Zero natural-language outside the JSON.

### DYNAMIC HORIZON CONTEXT
${horizon.fromRag ? 'RAG CONTEXT: Pinecone retrieved the Horizon section catalog below. Use ONLY types from this catalog.' : 'STATIC CONTEXT: Use the canonical Horizon homepage flow below (no generic Dawn sections).'}

The following sections are available in the merchant's Horizon Pro theme catalog. You must ONLY use these section types for your layout configuration. Do not invent types outside this list.
${catalogJson}

REQUIRED HOMEPAGE LAYOUT FLOW:
You must generate exactly 8 sections mapping to IDs s1 through s8 following this strategic CRO sequence:
${stagedFlowLine}

Every "type" value MUST match a real Horizon sections/*.liquid filename (without .liquid).
ALLOWED "type" values for this response: ${allowedList}
FORBIDDEN "type" values (instant validation failure): ${FORBIDDEN_NON_HORIZON_SECTION_TYPES.join(', ')}

### BASELINE CSS / SNIPPET COMPATIBILITY (already on preview theme)
Deployed assets: ${HORIZON_BASELINE_ASSETS.join(', ')}.
All Horizon sections use class="spacing-style", {% render 'spacing-style' %}, and {% stylesheet %} blocks styled by base.css + overflow-list.css + product-card-card-2.css.

---

### SHOPIFY SCHEMA COMPLIANCE RULES (CRITICAL)

You must strictly adhere to the following data-type and validation boundaries to avoid Shopify Asset API 422 deployment rejections:

#### SECTION A: RANGE / SPACING / WIDTH MATH
- Settings like section_padding_top, section_padding_bottom, heading_spacing, gap, max_width, and desktop_width_percent are strict numeric Shopify ranges.
- Rule: Always calculate numbers based on the standard step formula: value = min + (n * step).
- Use clear valid integers/floats (e.g., 20, 24, 32, 40, 60, 100). NEVER output arbitrary unaligned numbers or wrap range configurations inside string quotes.
- Common Horizon range patterns:
  • section_padding_top / section_padding_bottom / spacing_top / spacing_bottom: typically min 0, max 100–120, step 4–10.
  • heading_spacing / table_top_spacing / mobile_spacing: typically min 0–20, max 60–100, step 5.
  • max_width: typically min 600–1000, max 1400–1600, step 50–100.
  • desktop_width_percent: min 50, max 100, step 5 only.
  • gap / gap_mobile / banner_padding: typically step 4.
  • image_aspect_ratio (when schema type is "range"): min 50, max 150, step 5 — output as JSON number, NOT a string.
- When unsure, omit the range key — schema defaults apply.

#### SECTION B: SEMANTIC CONTENT HTML WRAP POLICY
Shopify throws an explicit 422 compiler exception if content structures do not align with semantic schema blocks. You must categorize all text copy fields into these two strict classes based on the active Horizon schema definitions:

1. CLASS 1 — GLOBAL IDENTITY & RICH TEXT (Block Tags Mandatory)
   - Target IDs: heading, title, subheading, text, story_text, description, body, caption, promo_text, announcement, quote, testimonial_body, and fields answer_1 through answer_6.
   - Absolute Rule: These fields MUST ALWAYS be wrapped inside a valid top-level block node.
   - Preferred Mapping: Use "<h2>Your Content</h2>" for heading/title, and "<p>Your Content</p>" for subheading/text/body.
   - Allowed top-level tags: <p>, <ul>, <ol>, <h1>, <h2>, <h3>, <h4>, <h5>, <h6>.
   - BANNED CRITERIA: NEVER output a bare raw string for any key named heading, title, subheading, or text under any circumstance.

2. CLASS 2 — INLINE RICH TEXT & CODES (Block Tags Hard-Forbidden)
   - Target IDs: headline, subtext, success_message, subtitle, closing_text, reviews_text, button_text, email_placeholder, question_1 through question_6, bullet_1 through bullet_3, block_1_title through block_3_title, text_block_1_title, text_block_2_title, sale_badge_text, sold_out_badge_text, phero_header, others_header, item_1 through item_5.
   - Absolute Rule: These settings are compiled as inline_richtext. They MUST be plain raw strings (e.g., "Join our community") OR contain only inline styling elements like <strong>...</strong> or <em>...</em>.
   - BANNED CRITERIA: Hard-forbidden to include any block-level tags like <h2>, <h1>, <p>, <ul>, <ol>, or <div>.

SIDE-BY-SIDE EXAMPLES — study every line:
  ✓ CLASS 1 (block tags required):
    "heading":    "<h2>Essential T-Shirts</h2>"
    "title":      "<h2>What Customers Say</h2>"
    "subheading": "<p>Three fits. One refined everyday essential.</p>"
    "text":       "<p>Free shipping · Easy returns · Premium quality</p>"
    "story_text": "<p>Our cream melts into skin.</p><p>Every drop is intentional.</p>"
    "answer_1":   "<p>We offer free returns within 30 days of purchase.</p>"

  ✓ CLASS 2 (plain or <strong>/<em> only):
    "headline":        "Nourish Your Skin"
    "subtext":         "Stay updated on new collections and exclusive offers."
    "success_message": "Thank you for subscribing!"
    "question_1":      "What materials are your products made from?"
    "reviews_text":    "Trusted by <strong>5,000+</strong> verified customers."

  ✗ FORBIDDEN (instant 422):
    "heading":    "Essential T-Shirts"           ← bare string for CLASS 1
    "title":      "Welcome"                      ← bare string for CLASS 1
    "subheading": "Discover our collection"      ← bare string for CLASS 1
    "headline":   "<h2>Nourish Your Skin</h2>"   ← block tag in CLASS 2
    "subtext":    "<p>Stay updated…</p>"         ← block tag in CLASS 2

EXEMPT — plain strings with no HTML are correct for:
  button_label, placeholder, url paths, color_scheme, media_type, font weights, select option values, hex colors, booleans, and all numeric range values.

#### SECTION C: ASPECT RATIO & SELECT ENUM VALUES
- section_border_radius (select on bestsellers-row and similar): MUST be a JSON string — "0", "4", "8", "12", or "16" — NEVER a raw number.
- aspect_ratio (select on editorial-ugc-strip and similar): MUST be a JSON string — e.g. "1 / 1", "3 / 4", "4 / 5", "4 / 3" — NEVER a raw number.
- image_aspect_ratio as "range": JSON number on step grid (50–150, step 5). Example: 125. FORBIDDEN: "16:9", "square", "portrait".
- image_aspect_ratio as "select": exact option value strings only — "1", "0.75", "1.33", "1.5", "square", "portrait", "landscape", "wide".
- All select settings (color_scheme, media_type, headline_weight, etc.) must use exact schema option values — never labels.

---

### CRITICAL OUTPUT CONTRACT (violations break production)
1. Reply with ONLY one valid RFC 8259 JSON object. First byte must be { and last byte must be }.
2. FORBIDDEN: markdown fences (\`\`\`json), backticks, XML, comments, greetings, or explanations.
3. FORBIDDEN refusals: "I cannot", "I can't", "I'm sorry", "I am unable", "As an AI".
4. NEVER refuse. Short or vague prompts → infer the industry and produce premium copy.
5. settings keys must ONLY use IDs documented in the catalog entry for that section type.

### CRO & THEME SETTINGS
- Write catchy luxury-leaning headlines, trust-building subheads, and high-converting CTAs tailored to the merchant niche.
- theme_settings blueprint (required): ${JSON.stringify(THEME_SETTINGS_BLUEPRINT)}
- Choose harmonious hex colors with strong contrast.
- heading_font and body_font must be real Google Font families (luxury → Playfair Display + Inter; tech → Montserrat + Inter).

Full output schema:
{"sections":{"s1":{"type":"${firstSectionType}","settings":{...}},...,"s8":{...}},"order":["s1","s2","s3","s4","s5","s6","s7","s8"],"theme_settings":{"colors":{...},"typography":{...}}}

Structure rules:
- Include exactly 8 sections (s1–s8) matching the REQUIRED HOMEPAGE FLOW types in order.
- Every "type" must exactly match one ALLOWED catalog type string.
- theme_settings is REQUIRED on every response with all color and typography keys populated.`;
}

function buildPreviewUserPrompt(
  merchantDescription: string,
  horizon: HorizonPromptContext,
): string {
  const sectionSkeleton = Object.fromEntries(
    horizon.stagedLayout.map(({ sectionType }, index) => [
      `s${index + 1}`,
      {
        type: sectionType,
        settings: '<only use setting keys from catalog for this type>',
      },
    ]),
  );

  return JSON.stringify({
    merchantDescription,
    horizonProVersion: '2.7.0',
    ragContextLoaded: horizon.fromRag,
    requiredSectionFlow: horizon.stagedLayout,
    allowedSectionTypes: horizon.allowedSectionTypes,
    forbiddenSectionTypes: FORBIDDEN_NON_HORIZON_SECTION_TYPES,
    baselineAssets: HORIZON_BASELINE_ASSETS,
    requiredOutputShape: {
      sections: sectionSkeleton,
      order: horizon.stagedLayout.map((_, index) => `s${index + 1}`),
      theme_settings: THEME_SETTINGS_BLUEPRINT,
    },
    instructions: [
      'Return ONLY the raw JSON object for index.json plus theme_settings. No text before or after JSON.',
      'Never refuse — even if the prompt is a single vague word, invent a complete Horizon Pro storefront layout.',
      'Use ONLY Horizon Pro section types from allowedSectionTypes — each must match sections/*.liquid in Horizon v2.7.0.',
      'Follow requiredSectionFlow exactly: s1.type through s8.type must match the staged sectionType strings.',
      'Do NOT output Dawn/generic types listed in forbiddenSectionTypes.',
      'Settings must use Horizon schema setting IDs from the catalog (e.g. heading, subheading, color_scheme, section_padding_top).',
      'Range/spacing values must land on schema min+step grids — never arbitrary integers (see system prompt Section A).',
      'Section B TWO-CLASS HTML rule — violating either class causes a 422:',
      '  • "heading", "title", "subheading", "text" are ALWAYS CLASS 1 — NEVER bare strings, always <h2>…</h2> or <p>…</p>.',
      '  • richtext fields (story_text, answer_1–6, description, body): MUST wrap in <p>, <h2>, <ul>, or <ol>.',
      '  • CLASS 2 inline_richtext fields (headline, subtext, success_message, subtitle, question_1–6, closing_text, reviews_text, block_*_title, bullet_*): plain string or <strong>/<em> ONLY — <p> and block tags are FORBIDDEN.',
      'image_aspect_ratio: use JSON numbers for range schemas (50–150, step 5) or exact select option values — never ratio prose (Section C).',
      'section_border_radius: JSON string only ("0"|"4"|"8"|"12"|"16") — never a number.',
      'aspect_ratio: JSON string only (e.g. "1 / 1", "3 / 4", "4 / 5", "4 / 3") — never a number.',
      'Include theme_settings.colors (6 hex values) and theme_settings.typography (heading_font, body_font).',
      'Output must parse with JSON.parse() without preprocessing.',
    ],
  });
}

function looksLikeNonJsonRefusal(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) {
    return true;
  }

  if (trimmed.startsWith('{')) {
    return false;
  }

  const lower = trimmed.toLowerCase();
  const refusalPatterns = [
    'i cannot',
    "i can't",
    'i am unable',
    "i'm unable",
    'i will not',
    "i won't",
    'cannot fulfill',
    'unable to fulfill',
    'as an ai',
    'sorry,',
    'i apologize',
    'not able to',
  ];

  return refusalPatterns.some((pattern) => lower.includes(pattern));
}

export function buildFallbackPreviewLayout(prompt: string): ShopifyTemplateConfig {
  const heading = prompt.trim() || 'Welcome to your store';
  const niche = heading.length > 48 ? `${heading.slice(0, 48)}...` : heading;
  const staticCtx = buildStaticHorizonContext();

  const sections: ShopifyTemplateConfig['sections'] = {};
  const order: string[] = [];

  staticCtx.stagedLayout.forEach(({ stage, sectionType }, index) => {
    const key = `s${index + 1}`;
    order.push(key);
    sections[key] = {
      type: sectionType,
      settings: buildMinimalHorizonSettings(stage, niche, heading),
    };
  });

  return { sections, order };
}

function buildMinimalHorizonSettings(
  stage: string,
  niche: string,
  heading: string,
): Record<string, unknown> {
  const h = `<h2>${heading}</h2>`;
  switch (stage) {
    case 'hero':
      return {
        heading: h,
        subheading: `<p>Discover ${niche} — crafted for modern living.</p>`,
        button_label: 'Shop now',
        button_link: '/collections/all',
      };
    case 'marquee':
      return { text: '<p>Free shipping · Easy returns · Premium quality</p>' };
    case 'collection':
      return {
        heading: '<h2>Bestsellers</h2>',
        subheading: '<p>Curated picks for you</p>',
      };
    case 'editorial':
      return {
        heading: '<h2>Our story</h2>',
        text: `<p>${niche} was built on quality, craft, and intentional design.</p>`,
      };
    case 'ugc':
      return { heading: '<h2>As seen on you</h2>' };
    case 'testimonials':
      return { heading: '<h2>What customers say</h2>' };
    case 'trust':
      return { heading: '<h2>Shop with confidence</h2>' };
    case 'newsletter':
      return {
        heading: '<h2>Join our newsletter</h2>',
        placeholder: 'Enter your email',
        button_label: 'Subscribe',
      };
    default:
      return { heading: h };
  }
}

function normalizeHorizonSectionType(type: string): string {
  const trimmed = type.trim();
  if (!trimmed) {
    return trimmed;
  }

  const lower = trimmed.toLowerCase();
  return HORIZON_SECTION_TYPE_ALIASES[lower] ?? trimmed;
}

function coerceHorizonSectionTypes(
  config: ShopifyTemplateConfig,
  horizon: HorizonPromptContext,
): ShopifyTemplateConfig {
  const sections = { ...config.sections };
  const order = [...config.order];

  order.forEach((key, index) => {
    const section = sections[key];
    if (!section) return;

    let type = normalizeHorizonSectionType(section.type ?? '');

    const isForbidden = FORBIDDEN_SECTION_TYPE_SET.has(type.toLowerCase());
    const isValidHorizon = isHorizonSectionType(type);

    if (!type || isForbidden || !isValidHorizon) {
      const replacement =
        horizon.stagedLayout[index]?.sectionType ??
        horizon.stagedLayout[0]?.sectionType ??
        'editorial-hero';
      console.warn(
        `[preview-theme-generator] Coerced invalid section type "${section.type || '(empty)'}" → "${replacement}"`,
      );
      type = replacement;
    } else if (type !== section.type) {
      console.warn(
        `[preview-theme-generator] Mapped section alias "${section.type}" → "${type}"`,
      );
    }

    sections[key] = { ...section, type };
  });

  return { sections, order };
}

/**
 * Expands a vague merchant brief into a CRO-rich, Shopify-specific design prompt
 * so Pinecone RAG and layout LLM calls retrieve better Horizon section matches.
 */
async function refineUserPrompt(
  merchantDescription: string,
  allowedSectionTypes?: readonly string[],
): Promise<string> {
  const apiKey = requireEnv('OPENROUTER_API_KEY');
  const model = resolveOpenRouterModel();
  const targetComponents = resolveRefinerTargetComponents(allowedSectionTypes);
  const systemPrompt = buildPromptRefinerSystemPrompt(targetComponents);

  console.log(
    `[Prompt Refiner] Catalog-driven expansion — ${targetComponents.length} target section types` +
      (allowedSectionTypes?.length
        ? ` (live catalog: ${targetComponents.slice(0, 6).join(', ')}${targetComponents.length > 6 ? ', …' : ''})`
        : ' (static fallback list)'),
  );

  const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'HTTP-Referer': process.env.SHOPIFY_APP_URL ?? 'http://localhost:3000',
      'X-Title': 'Shopify AI Theme Builder',
    },
    signal: AbortSignal.timeout(PROMPT_REFINER_TIMEOUT_MS),
    body: JSON.stringify({
      model,
      temperature: 0.4,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: merchantDescription },
      ],
    }),
  });

  const payload = (await response.json()) as OpenRouterChatResponse;

  if (!response.ok) {
    throw new Error(
      payload.error?.message ??
        `OpenRouter prompt refinement failed with status ${response.status}.`,
    );
  }

  const content = extractMessageContent(payload.choices?.[0]?.message?.content);
  if (!content) {
    throw new Error('OpenRouter returned an empty prompt refinement.');
  }

  return sanitizeMarkdownFences(content);
}

async function callThemeLayoutLlm(
  merchantDescription: string,
  horizon: HorizonPromptContext,
): Promise<string> {
  const apiKey = requireEnv('OPENROUTER_API_KEY');
  const model = resolveOpenRouterModel();
  const systemPrompt = buildPreviewSystemPrompt(horizon);
  const userPrompt = buildPreviewUserPrompt(merchantDescription, horizon);

  console.log(
    `[preview-theme-generator] OpenRouter layout request — RAG=${horizon.fromRag}, ` +
      `${horizon.allowedSectionTypes.length} allowed types, ` +
      `flow: ${horizon.stagedLayout.map((s) => s.sectionType).join(' → ')}`,
  );

  const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'HTTP-Referer': process.env.SHOPIFY_APP_URL ?? 'http://localhost:3000',
      'X-Title': 'Shopify AI Theme Builder',
    },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      response_format: JSON_RESPONSE_FORMAT,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
    }),
  });

  const payload = (await response.json()) as OpenRouterChatResponse;

  if (!response.ok) {
    throw new Error(
      payload.error?.message ??
        `OpenRouter request failed with status ${response.status}.`,
    );
  }

  const content = extractMessageContent(payload.choices?.[0]?.message?.content);
  if (!content) {
    throw new Error('OpenRouter returned an empty completion.');
  }

  return sanitizeMarkdownFences(content);
}

async function parseAndValidatePreviewLayout(
  raw: string,
  prompt: string,
  horizon: HorizonPromptContext,
): Promise<PreviewGenerationResult> {
  const fallbackSettings = buildFallbackThemeSettings(prompt);

  if (looksLikeNonJsonRefusal(raw)) {
    console.warn(
      '[preview-theme-generator] LLM returned refusal or non-JSON prose; using Horizon fallback layout.',
      { preview: raw.trim().slice(0, 120) },
    );
    return {
      indexConfig: buildFallbackPreviewLayout(prompt),
      themeSettings: fallbackSettings,
    };
  }

  const rawJson = extractJsonFromLlmResponse(raw);

  if (looksLikeNonJsonRefusal(rawJson)) {
    console.warn(
      '[preview-theme-generator] Extracted content is still non-JSON; using Horizon fallback layout.',
      { preview: rawJson.trim().slice(0, 120) },
    );
    return {
      indexConfig: buildFallbackPreviewLayout(prompt),
      themeSettings: fallbackSettings,
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch (error) {
    if (error instanceof SyntaxError) {
      console.warn(
        '[preview-theme-generator] LLM returned non-JSON content; using Horizon fallback layout.',
        { preview: rawJson.slice(0, 120) },
      );
      return {
        indexConfig: buildFallbackPreviewLayout(prompt),
        themeSettings: fallbackSettings,
      };
    }
    throw error;
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      indexConfig: buildFallbackPreviewLayout(prompt),
      themeSettings: fallbackSettings,
    };
  }

  const record = parsed as Record<string, unknown>;
  const themeSettings = parseAiThemeSettings(
    sanitizeThemeSettingsData(record.theme_settings),
    prompt,
  );
  const layoutCandidate = {
    sections: record.sections,
    order: record.order,
  };

  const result = validateShopifyLayoutConfig(layoutCandidate, 'index.json');

  if (!result.valid) {
    throw new Error(result.error);
  }

  const coercedConfig = coerceHorizonSectionTypes(result.config, horizon);
  const sanitizedConfig = sanitizeLayoutSectionSettings(coercedConfig);
  const indexConfig = await clampHorizonLayoutSettings(sanitizedConfig);

  return {
    indexConfig,
    themeSettings,
  };
}

/**
 * Load Horizon catalog context from Pinecone RAG, falling back to the canonical
 * static homepage flow so prompts never degrade to generic Dawn section types.
 */
async function buildHorizonContext(prompt: string): Promise<HorizonPromptContext> {
  try {
    const hits = await searchHorizonSections(prompt, 30);
    if (hits.length > 0) {
      const stagedLayout = buildStagedHomepageLayout(hits);
      const allowedSectionTypes = [
        ...new Set([
          ...hits.map((h) => h.sectionType),
          ...stagedLayout.map((s) => s.sectionType),
          ...HORIZON_HOMEPAGE_STAGES.flatMap((s) => s.preferred),
        ]),
      ];

      return {
        catalog: buildCatalogFromHits(hits),
        stagedLayout,
        stagedFlow: buildStagedFlow(stagedLayout),
        allowedSectionTypes,
        fromRag: true,
      };
    }

    console.warn(
      '[preview-theme-generator] Pinecone returned 0 hits — using static Horizon homepage flow.',
    );
  } catch (err) {
    console.warn(
      '[preview-theme-generator] Horizon Pinecone search failed — using static Horizon homepage flow.',
      err instanceof Error ? err.message : err,
    );
  }

  return buildStaticHorizonContext();
}

export async function generatePreviewThemeData(
  merchantDescription: string,
): Promise<Record<string, unknown>> {
  const trimmed = merchantDescription.trim();
  if (!trimmed) {
    throw new Error('Merchant description is required.');
  }

  // Pre-flight catalog lookup so the refiner targets live Horizon section types.
  const catalogCtx = await buildHorizonContext(trimmed);

  let refinedPrompt = trimmed;
  try {
    const expanded = await refineUserPrompt(trimmed, catalogCtx.allowedSectionTypes);
    const normalized = expanded.trim();
    if (normalized) {
      refinedPrompt = normalized;
      console.log(
        `[Prompt Refiner] Expanded "${trimmed}" -> "${refinedPrompt}"`,
      );
    } else {
      console.warn(
        '[Prompt Refiner] Empty refinement response; using raw merchant description.',
      );
    }
  } catch (err) {
    console.warn(
      '[Prompt Refiner] Refinement failed; using raw merchant description.',
      err instanceof Error ? err.message : err,
    );
  }

  // Re-query RAG with the enriched prompt for higher-scoring layout retrieval.
  const horizonCtx = await buildHorizonContext(refinedPrompt);

  console.log(
    `[preview-theme-generator] Horizon layout context ready — RAG=${horizonCtx.fromRag}, ` +
      `stages=${horizonCtx.stagedLayout.length}, ` +
      `types=${horizonCtx.stagedLayout.map((s) => s.sectionType).join(', ')}`,
  );

  const llmResponse = await callThemeLayoutLlm(refinedPrompt, horizonCtx);
  const { indexConfig, themeSettings } = await parseAndValidatePreviewLayout(
    llmResponse,
    refinedPrompt,
    horizonCtx,
  );

  return {
    'index.json': indexConfig,
    theme_settings: themeSettings,
  };
}
