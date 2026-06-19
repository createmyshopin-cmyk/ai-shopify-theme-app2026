/**
 * section-code-generator.ts
 *
 * RAG-powered Shopify Liquid section code generator for Horizon Pro v2.7.0.
 *
 * Pipeline:
 *  1. Query the Pinecone `horizon-catalog` namespace for sections semantically
 *     similar to the user's request (top-5).
 *  2. For each hit, attempt to load the real Horizon section file from the
 *     base theme on disk and extract its {% schema %} block. Falls back
 *     gracefully in production where the filesystem is unavailable.
 *  3. Build a structured LLM system prompt injecting the retrieved context
 *     (schema, setting IDs, block types, code patterns) so the model produces
 *     architecturally consistent Horizon Pro code.
 *  4. Call OpenRouter and return the raw asset payload ready for the Shopify
 *     Asset API.
 */

import { join, resolve } from 'path';
import { readFile } from 'fs/promises';
import type { HorizonSectionSpec } from '@/lib/horizon-catalog';
import { searchHorizonSections } from '@/lib/horizon-catalog-search';

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------

import { BASE_THEME_DIR } from '@/lib/base-theme-path';
const SCHEMA_REGEX = /\{%-?\s*schema\s*-?%\}([\s\S]*?)\{%-?\s*endschema\s*-?%\}/i;
const STYLESHEET_REGEX = /\{%-?\s*stylesheet\s*-?%\}([\s\S]*?)\{%-?\s*endstylesheet\s*-?%\}/i;

const DEFAULT_OPENROUTER_MODEL = 'openai/gpt-5.2';

/** Sections at or above this Pinecone similarity score receive full Liquid + schema. */
const FULL_CONTEXT_SCORE_THRESHOLD = 0.85;

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export interface SectionGenerationRequest {
  prompt: string;
  /** Optional explicit section name (slug). Auto-derived from prompt if omitted. */
  sectionName?: string;
}

export interface GeneratedSectionAsset {
  /** Full Shopify asset key, e.g. "sections/horizon-luxury-hero.liquid" */
  key: string;
  /** Raw liquid file content — pass directly to Shopify Asset API `value` */
  value: string;
  /** e.g. "horizon-luxury-hero" */
  sectionType: string;
  /** Which Horizon sections were retrieved from Pinecone */
  retrievedSections: Array<{
    sectionType: string;
    schemaName: string;
    category: string;
    score: number;
  }>;
}

// ---------------------------------------------------------------------------
// Filesystem helpers (server-side only; graceful fallback in production)
// ---------------------------------------------------------------------------

interface SectionFileContext {
  schemaJson: string;
  liquidPreview: string;
}

async function loadHorizonSectionContext(
  fileName: string,
  options?: { fullLiquid?: boolean },
): Promise<SectionFileContext | null> {
  const filePath = join(BASE_THEME_DIR, 'sections', fileName);
  let source: string;
  try {
    source = await readFile(filePath, 'utf-8');
  } catch {
    return null;
  }

  const schemaMatch = SCHEMA_REGEX.exec(source);
  const schemaJson = schemaMatch?.[1]?.trim() ?? '';

  const liquidBody = source
    .replace(SCHEMA_REGEX, '')
    .replace(STYLESHEET_REGEX, '')
    .trim();

  const liquidPreview = options?.fullLiquid
    ? liquidBody
    : liquidBody.split('\n').slice(0, 80).join('\n').trim();

  return { schemaJson, liquidPreview };
}

// ---------------------------------------------------------------------------
// Section file name derivation
// ---------------------------------------------------------------------------

function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 60);
}

function deriveSectionSlug(prompt: string, sectionName?: string): string {
  const base = sectionName ? slugify(sectionName) : slugify(prompt.split(' ').slice(0, 6).join(' '));
  return `horizon-${base}`;
}

// ---------------------------------------------------------------------------
// Prompt builder
// ---------------------------------------------------------------------------

const HORIZON_CODE_PATTERNS = `
=== HORIZON PRO v2.7.0 CODE PATTERNS (follow exactly) ===

## Root element structure
<div
  class="[section-slug] spacing-style color-{{ section.settings.color_scheme }}"
  style="{% render 'spacing-style', settings: section.settings %}"
>

## Section-scoped CSS variables (use {% style %} block)
{% style %}
  #shopify-section-{{ section.id }} {
    --[prefix]-text: {{ text_color }};
    --[prefix]-bg: {{ bg_color }};
  }
{% endstyle %}

## Section-scoped CSS (use {% stylesheet %} block)
{% stylesheet %}
  .[section-slug] { width: 100%; }
  .[section-slug]__container { max-width: 1200px; margin: 0 auto; padding: 0 24px; }
  @media (max-width: 749px) { ... }
{% endstylesheet %}

## Color scheme variables
{% liquid
  if section.settings.use_custom_colors
    assign text_color = section.settings.text_color
    assign bg_color = section.settings.bg_color
    assign btn_bg = section.settings.button_bg
    assign btn_text = section.settings.button_text_color
  else
    assign text_color = section.settings.color_scheme.settings.foreground
    assign bg_color = section.settings.color_scheme.settings.background
    assign btn_bg = section.settings.color_scheme.settings.primary_button_background
    assign btn_text = section.settings.color_scheme.settings.primary_button_text
  endif
%}

## Image rendering
{{
  section.settings.image
  | image_url: width: 2400
  | image_tag:
    class: '[section-slug]__image',
    loading: 'eager',
    widths: '375, 750, 1100, 1500, 1780, 2000, 2400',
    sizes: '100vw'
}}

## Block iteration
{% for block in section.blocks %}
  <div class="[section-slug]__block" {{ block.shopify_attributes }}>
    {{ block.settings.text }}
  </div>
{% endfor %}

## JavaScript (always scoped to section.id)
<script>
  (function() {
    var section = document.getElementById('shopify-section-{{ section.id }}');
    if (!section) return;
    // section-scoped JS here
  })();
</script>

## MANDATORY SCHEMA settings (include in EVERY section):
{
  "type": "color_scheme",
  "id": "color_scheme",
  "label": "Color scheme",
  "default": "scheme-1"
},
{
  "type": "select",
  "id": "section_width",
  "label": "Section width",
  "options": [
    {"value": "full-width", "label": "Full width"},
    {"value": "page-width", "label": "Page width"}
  ],
  "default": "page-width"
},
{
  "type": "range",
  "id": "padding-block-start",
  "label": "Top padding",
  "min": 0, "max": 100, "step": 4, "unit": "px", "default": 36
},
{
  "type": "range",
  "id": "padding-block-end",
  "label": "Bottom padding",
  "min": 0, "max": 100, "step": 4, "unit": "px", "default": 36
}
`;

const HORIZON_FEW_SHOT_EXAMPLE = `
=== REFERENCE EXAMPLE: editorial-newsletter.liquid (simplified) ===
{% liquid
  if section.settings.use_custom_colors
    assign en_text_color = section.settings.text_color
    assign en_bg = section.settings.bg_color
    assign en_btn_bg = section.settings.button_bg
    assign en_btn_text = section.settings.button_text_color
  else
    assign en_text_color = section.settings.color_scheme.settings.foreground
    assign en_bg = section.settings.color_scheme.settings.background
    assign en_btn_bg = section.settings.color_scheme.settings.primary_button_background
    assign en_btn_text = section.settings.color_scheme.settings.primary_button_text
  endif
%}

{% style %}
  #shopify-section-{{ section.id }} {
    --en-text-color: {{ en_text_color }};
    --en-bg: {{ en_bg }};
    --en-btn-bg: {{ en_btn_bg }};
    --en-btn-text: {{ en_btn_text }};
  }
{% endstyle %}

<div class="editorial-newsletter spacing-style color-{{ section.settings.color_scheme }}"
  style="{% render 'spacing-style', settings: section.settings %}">
  <div class="editorial-newsletter__container">
    {% if section.settings.heading != blank %}
      <h2 class="editorial-newsletter__heading">{{ section.settings.heading }}</h2>
    {% endif %}
    {% form 'customer', class: 'editorial-newsletter__form' %}
      <input type="hidden" name="contact[tags]" value="newsletter">
      <div class="editorial-newsletter__input-group">
        <input type="email" name="contact[email]" placeholder="{{ section.settings.placeholder }}" required>
        <button type="submit">{{ section.settings.button_label }}</button>
      </div>
    {% endform %}
  </div>
</div>

{% stylesheet %}
  .editorial-newsletter { background: var(--en-bg); color: var(--en-text-color); }
  .editorial-newsletter__container { max-width: 800px; margin: 0 auto; padding: 64px 24px; text-align: center; }
  .editorial-newsletter__heading { font-size: clamp(1.5rem, 4vw, 2.5rem); font-weight: 700; }
  .editorial-newsletter__input-group { display: flex; border-bottom: 1px solid var(--en-text-color); }
  .editorial-newsletter__input-group input { flex: 1; background: transparent; border: none; color: var(--en-text-color); }
  .editorial-newsletter__input-group button { background: var(--en-btn-bg); color: var(--en-btn-text); border: none; padding: 10px 24px; cursor: pointer; }
{% endstylesheet %}

{% schema %}
{
  "name": "Editorial Newsletter",
  "tag": "section",
  "class": "section-wrapper",
  "disabled_on": { "groups": ["header", "footer"] },
  "settings": [
    { "type": "text", "id": "heading", "label": "Heading", "default": "Subscribe to our newsletter" },
    { "type": "text", "id": "placeholder", "label": "Input placeholder", "default": "Enter your email" },
    { "type": "text", "id": "button_label", "label": "Button label", "default": "Subscribe" },
    { "type": "color_scheme", "id": "color_scheme", "label": "Color scheme", "default": "scheme-1" },
    { "type": "checkbox", "id": "use_custom_colors", "label": "Use custom colors", "default": false },
    { "type": "color", "id": "text_color", "label": "Text color", "default": "#000000" },
    { "type": "color", "id": "bg_color", "label": "Background color", "default": "#ffffff" },
    { "type": "color", "id": "button_bg", "label": "Button background", "default": "#000000" },
    { "type": "color", "id": "button_text_color", "label": "Button text color", "default": "#ffffff" },
    { "type": "range", "id": "padding-block-start", "label": "Top padding", "min": 0, "max": 100, "step": 4, "unit": "px", "default": 36 },
    { "type": "range", "id": "padding-block-end", "label": "Bottom padding", "min": 0, "max": 100, "step": 4, "unit": "px", "default": 36 }
  ],
  "presets": [{ "name": "Editorial Newsletter" }]
}
{% endschema %}
`;

interface RetrievedSectionContext {
  spec: HorizonSectionSpec;
  schemaJson?: string;
  liquidPreview?: string;
}

function hasFullContext(score: number): boolean {
  return score >= FULL_CONTEXT_SCORE_THRESHOLD;
}

function formatSectionMetadata(spec: HorizonSectionSpec): string {
  const lines = [
    `Type: ${spec.sectionType}`,
    `Category: ${spec.category}`,
    `Similarity score: ${spec.score.toFixed(4)}`,
    `Settings: ${spec.settingKeys.slice(0, 25).join(', ') || 'none'}`,
    `Blocks: ${spec.blockTypes.join(', ') || 'none'}`,
  ];
  if (spec.maxBlocks >= 0) {
    lines.push(`Max blocks: ${spec.maxBlocks}`);
  }
  return lines.join('\n');
}

function formatRetrievedSectionBlock({
  spec,
  schemaJson,
  liquidPreview,
}: RetrievedSectionContext): string {
  const fullContext = hasFullContext(spec.score);
  const contextLabel = fullContext ? 'FULL CONTEXT' : 'COMPACT CONTEXT ONLY';

  const lines: string[] = [
    `=== ${spec.schemaName} [${contextLabel}] ===`,
    formatSectionMetadata(spec),
  ];

  if (fullContext) {
    if (schemaJson) {
      lines.push('', 'Schema (full):', schemaJson);
    } else if (spec.schemaCompact) {
      lines.push(
        '',
        'Schema (compact fallback — full schema unavailable on disk):',
        spec.schemaCompact,
      );
    }
    if (liquidPreview) {
      lines.push('', 'Liquid code (full):', liquidPreview);
    }
  } else {
    lines.push(
      '',
      `Note: Score below ${FULL_CONTEXT_SCORE_THRESHOLD} — liquid code omitted to conserve tokens.`,
    );
    if (spec.schemaCompact) {
      lines.push('', 'Schema (compact):', spec.schemaCompact);
    } else if (schemaJson) {
      lines.push(
        '',
        'Schema (compact fallback):',
        schemaJson.replace(/\s+/g, ' ').slice(0, 600),
      );
    }
  }

  return lines.join('\n');
}

function buildRetrievedContextBlock(retrieved: RetrievedSectionContext[]): string {
  if (retrieved.length === 0) {
    return '(no matches — use patterns above)';
  }

  const fullCount = retrieved.filter((r) => hasFullContext(r.spec.score)).length;
  const compactCount = retrieved.length - fullCount;

  const summary = [
    `Retrieved ${retrieved.length} section(s): ${fullCount} with FULL CONTEXT (score ≥ ${FULL_CONTEXT_SCORE_THRESHOLD}), ${compactCount} with COMPACT CONTEXT ONLY.`,
    'Sections labeled FULL CONTEXT include complete schema and Liquid code. COMPACT sections provide structural schema patterns only.',
    '',
  ].join('\n');

  const sections = retrieved.map(formatRetrievedSectionBlock).join('\n\n');
  return `${summary}${sections}`;
}

function buildSystemPrompt(retrieved: RetrievedSectionContext[]): string {
  const retrievedBlock = buildRetrievedContextBlock(retrieved);

  return [
    '## Role',
    'You are an expert Shopify Full-Stack Developer and UI/UX Engineer specializing in Horizon Pro v2.7.0 theme development.',
    'Generate clean, high-converting, production-ready Shopify Liquid code.',
    '',
    '## ARCHITECTURAL CONSISTENCY RULES',
    HORIZON_CODE_PATTERNS,
    '',
    '## RETRIEVED CONTEXT (from Pinecone RAG)',
    'Use highly similar sections (FULL CONTEXT) as primary code/schema reference.',
    'Use loosely similar sections (COMPACT CONTEXT ONLY) for structural patterns and setting IDs only:',
    retrievedBlock,
    '',
    '## REFERENCE EXAMPLE (complete section file)',
    HORIZON_FEW_SHOT_EXAMPLE,
    '',
    '## CODE OUTPUT CONTRACT',
    '1. Return ONLY the raw .liquid file content. NO markdown fences. NO explanations. NO comments outside Liquid comments.',
    '2. Include the complete {% schema %} block with proper setting types.',
    '3. Include the 4 mandatory settings: color_scheme, section_width, padding-block-start, padding-block-end.',
    '4. Include use_custom_colors + color override settings for text_color, bg_color, button_bg, button_text_color.',
    '5. Use {% style %} for scoped CSS variables, {% stylesheet %} for component CSS.',
    '6. All JavaScript must be scoped in an IIFE using section.id to avoid conflicts.',
    '7. Mobile-first CSS. Expose mobile_height and desktop_height as range settings where relevant.',
    '8. Expose content settings: heading, subheading, button_label, button_link at minimum.',
    '9. Add a "presets" array in the schema with the section name as the single preset.',
    '10. Schema "name" and preset "name" values MUST be 25 characters or fewer (Shopify limit).',
    '11. "disabled_on": { "groups": ["header", "footer"] } on every section.',
    '12. Use BEM CSS naming: [section-slug]__[element]--[modifier].',
  ].join('\n');
}

function buildUserPrompt(prompt: string, sectionSlug: string): string {
  return [
    `Create a Horizon Pro v2.7.0 Shopify Liquid section for: "${prompt}"`,
    '',
    `Section slug (use as CSS class prefix and schema name reference): ${sectionSlug}`,
    '',
    'Requirements:',
    '- Follow all architectural patterns from the system prompt exactly.',
    '- Use the retrieved Horizon sections as schema and code reference.',
    '- Generate a visually premium, high-converting layout.',
    '- Return the complete .liquid file ready for Shopify Asset API upload.',
  ].join('\n');
}

// ---------------------------------------------------------------------------
// LLM call (OpenRouter)
// ---------------------------------------------------------------------------

interface OpenRouterChatResponse {
  choices?: Array<{
    message?: {
      content?: string | Array<{ type?: string; text?: string }>;
    };
  }>;
  error?: { message?: string };
}

function extractOpenRouterContent(
  content: string | Array<{ type?: string; text?: string }> | undefined,
): string {
  if (!content) return '';
  if (typeof content === 'string') return content;
  return content
    .map((part) => (typeof part.text === 'string' ? part.text : ''))
    .join('')
    .trim();
}

function resolveOpenRouterModel(): string {
  return (
    process.env.OPENROUTER_CODE_MODEL?.trim() ||
    process.env.OPENROUTER_MODEL?.trim() ||
    DEFAULT_OPENROUTER_MODEL
  );
}

async function callLlmForSectionCode(systemPrompt: string, userPrompt: string): Promise<string> {
  const apiKey = process.env.OPENROUTER_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('Missing required environment variable: OPENROUTER_API_KEY');
  }

  const model = resolveOpenRouterModel();
  const messages = [
    { role: 'system' as const, content: systemPrompt },
    { role: 'user' as const, content: userPrompt },
  ];

  const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'HTTP-Referer': process.env.SHOPIFY_APP_URL ?? 'http://localhost:3000',
      'X-Title': 'Shopify AI Theme Builder',
    },
    body: JSON.stringify({ model, temperature: 0.3, messages }),
  });

  const payload = (await response.json()) as OpenRouterChatResponse;

  if (!response.ok) {
    const detail =
      payload.error?.message ??
      (typeof payload === 'object' ? JSON.stringify(payload).slice(0, 200) : '');
    throw new Error(`OpenRouter error ${response.status}: ${detail}`);
  }

  const content = extractOpenRouterContent(payload.choices?.[0]?.message?.content);
  if (!content) {
    throw new Error('OpenRouter returned empty content for section generation.');
  }

  return content;
}

// ---------------------------------------------------------------------------
// Clean LLM output & Shopify schema name enforcement
// ---------------------------------------------------------------------------

/** Shopify section schema `name` field max length. */
const MAX_SCHEMA_NAME_LENGTH = 25;

/**
 * Derive a human-readable label from the section slug.
 * e.g. "horizon-testimonial-carousel" → "Testimonial Carousel"
 */
function humanReadableNameFromSectionSlug(sectionSlug: string): string {
  const base = sectionSlug.replace(/^horizon-/, '').replace(/-/g, ' ').trim();
  if (!base) return 'AI Section';

  return base
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

/**
 * Truncate to Shopify's 25-character schema name limit.
 * Prefers breaking on a word boundary when possible.
 */
function truncateSchemaName(name: string, maxLength = MAX_SCHEMA_NAME_LENGTH): string {
  const trimmed = name.trim();
  if (trimmed.length <= maxLength) return trimmed;

  const slice = trimmed.slice(0, maxLength);
  const lastSpace = slice.lastIndexOf(' ');
  if (lastSpace > 0) {
    const wordBoundary = slice.slice(0, lastSpace).trim();
    if (wordBoundary.length > 0) return wordBoundary;
  }

  return slice.trim();
}

interface SchemaPreset {
  name?: string;
  [key: string]: unknown;
}

/**
 * Parse the {% schema %} block, enforce `name` (and preset names), and
 * write the updated JSON back into the liquid file.
 */
function applySchemaNameToLiquid(liquid: string, schemaName: string): string {
  const match = SCHEMA_REGEX.exec(liquid);
  if (!match?.[1]) return liquid;

  try {
    const schemaObj = JSON.parse(match[1].trim()) as {
      name?: string;
      presets?: SchemaPreset[];
      [key: string]: unknown;
    };

    schemaObj.name = schemaName;

    if (Array.isArray(schemaObj.presets) && schemaObj.presets.length > 0) {
      schemaObj.presets = schemaObj.presets.map((preset, index) => {
        if (!preset || typeof preset !== 'object') return preset;
        const presetName =
          index === 0
            ? schemaName
            : truncateSchemaName(
                typeof preset.name === 'string' ? preset.name : schemaName,
              );
        return { ...preset, name: presetName };
      });
    } else {
      schemaObj.presets = [{ name: schemaName }];
    }

    const updatedJson = JSON.stringify(schemaObj, null, 2);
    return liquid.replace(SCHEMA_REGEX, `{% schema %}\n${updatedJson}\n{% endschema %}`);
  } catch {
    console.warn('[section-code-generator] Could not parse schema JSON for name enforcement.');
    return liquid;
  }
}

function sanitizeLiquidOutput(raw: string, sectionSlug: string): string {
  const stripped = raw
    .replace(/^```(?:liquid|html|shopify)?\n?/i, '')
    .replace(/\n?```$/i, '')
    .trim();

  const schemaName = truncateSchemaName(humanReadableNameFromSectionSlug(sectionSlug));
  return applySchemaNameToLiquid(stripped, schemaName);
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Main entry point.
 * Queries Pinecone for matching Horizon sections, builds a RAG-enriched
 * prompt, calls the LLM, and returns a ready-to-upload Shopify asset.
 */
export async function generateSectionCode(
  request: SectionGenerationRequest,
): Promise<GeneratedSectionAsset> {
  const { prompt, sectionName } = request;
  const sectionSlug = deriveSectionSlug(prompt, sectionName);

  // 1. Retrieve similar Horizon sections from Pinecone
  let hits: HorizonSectionSpec[] = [];
  try {
    hits = await searchHorizonSections(prompt, 5);
  } catch (err) {
    console.warn('[section-code-generator] Pinecone search failed:', err);
  }

  // 2. Load full schema + Liquid only for high-similarity hits; compact schema from Pinecone otherwise
  const retrieved: RetrievedSectionContext[] = await Promise.all(
    hits.map(async (spec) => {
      if (!hasFullContext(spec.score)) {
        return { spec };
      }
      const ctx = await loadHorizonSectionContext(spec.sectionType + '.liquid', {
        fullLiquid: true,
      });
      return { spec, schemaJson: ctx?.schemaJson, liquidPreview: ctx?.liquidPreview };
    }),
  );

  console.log(
    `[section-code-generator] Retrieved ${retrieved.length} sections from Pinecone for "${prompt}"`,
  );

  // 3. Build prompts
  const systemPrompt = buildSystemPrompt(retrieved);
  const userPrompt = buildUserPrompt(prompt, sectionSlug);

  // 4. Call LLM
  const rawOutput = await callLlmForSectionCode(systemPrompt, userPrompt);
  const liquidContent = sanitizeLiquidOutput(rawOutput, sectionSlug);

  if (!liquidContent.includes('{% schema %}')) {
    console.warn('[section-code-generator] Generated output may be missing schema block.');
  }

  const assetKey = `sections/${sectionSlug}.liquid`;

  return {
    key: assetKey,
    value: liquidContent,
    sectionType: sectionSlug,
    retrievedSections: hits.map((h) => ({
      sectionType: h.sectionType,
      schemaName: h.schemaName,
      category: h.category,
      score: h.score,
    })),
  };
}
