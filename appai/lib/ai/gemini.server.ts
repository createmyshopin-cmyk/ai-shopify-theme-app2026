import { GoogleGenAI, type GenerateContentResponse } from '@google/genai';

import { requireGeminiApiKey, isRetryableGeminiModelError } from '@/lib/ai/gemini-client.server';
import { loadStoreBuilderPrompts } from '@/lib/ai/prompt-template.server';
import { getGeminiModelCandidates } from '@/lib/ai/models';

import {
  AI_STYLE_PRESETS,
  FORGE_TEMPLATE_CATALOG,
  type GeneratedShopifyLayout,
  type SelectedProduct,
  type StoreBuilderDraft,
} from '@/lib/store-builder-draft';

const AVAILABLE_SECTIONS = [
  {
    type: 'hero',
    description:
      'Full-width hero with heading, subheading, and primary call-to-action. Use for the main value proposition.',
    settings: ['heading', 'subheading', 'button_label', 'button_link'],
  },
  {
    type: 'featured_products',
    description:
      'Product grid highlighting the merchant catalog. Use after the hero to showcase selected products.',
    settings: ['title', 'subtitle'],
  },
  {
    type: 'rich_text',
    description:
      'Editorial copy block for brand story, benefits, or social proof narrative.',
    settings: ['heading', 'body'],
  },
  {
    type: 'image_with_text',
    description:
      'Split layout with image on one side and persuasive copy on the other.',
    settings: ['heading', 'text', 'button_label', 'button_link', 'image_alt'],
  },
  {
    type: 'testimonials',
    description:
      'Customer quotes and star ratings to build trust before the final CTA.',
    settings: ['title', 'quote', 'author'],
  },
] as const;

const ALLOWED_SECTION_TYPES = new Set<string>(
  AVAILABLE_SECTIONS.map((section) => section.type),
);

async function generateContentWithModelFallback(
  ai: GoogleGenAI,
  request: Omit<Parameters<GoogleGenAI['models']['generateContent']>[0], 'model'>,
): Promise<GenerateContentResponse> {
  const models = getGeminiModelCandidates();
  let lastError: unknown;

  for (const model of models) {
    try {
      return await ai.models.generateContent({ ...request, model });
    } catch (error) {
      lastError = error;
      if (!isRetryableGeminiModelError(error)) {
        throw error;
      }
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('All configured Gemini models failed.');
}

function buildSystemPrompt(): string {
  const sectionCatalog = AVAILABLE_SECTIONS.map(
    (section) =>
      `- ${section.type}: ${section.description} Settings keys: ${section.settings.join(', ')}`,
  ).join('\n');

  return `You are an expert Shopify UX Designer. Your job is to arrange available theme sections into a high-converting landing page layout based on the merchant's products, selected style, and target audience.

Available section types (use only these):
${sectionCatalog}

Rules:
- Return ONLY a strictly valid JSON object. No markdown, no code fences, no commentary.
- Use 3 to 6 sections in a logical conversion flow (hero first, social proof near the end).
- Every section must have a "type" from the allowed list and a "settings" object with string values.
- Write compelling, audience-appropriate copy in the requested store language.
- The "order" array must list section types in display order and match the sections array length.
- Prefer "featured_products" when product titles are provided.
- Tailor tone to the selected style preset (minimal, vibrant, editorial, high-conversion, or balanced if AI decides).

Target JSON schema:
{
  "sections": [
    {
      "type": "hero",
      "settings": { "heading": "...", "subheading": "...", "button_label": "...", "button_link": "..." }
    },
    {
      "type": "featured_products",
      "settings": { "title": "...", "subtitle": "..." }
    }
  ],
  "order": ["hero", "featured_products"]
}`;
}

function resolveStyleLabel(draft: StoreBuilderDraft): string {
  const styleId = draft.step2?.ai?.style;
  if (!styleId) {
    return 'AI Decides (balanced, data-driven)';
  }

  return AI_STYLE_PRESETS.find((preset) => preset.id === styleId)?.title ?? styleId;
}

function resolveTemplateLabel(draft: StoreBuilderDraft): string | null {
  const templateId = draft.step2?.template?.templateId;
  if (!templateId) {
    return null;
  }

  return (
    FORGE_TEMPLATE_CATALOG.find((template) => template.id === templateId)?.title ??
    templateId
  );
}

function formatProductsForPrompt(products: SelectedProduct[]): string {
  if (products.length === 0) {
    return 'No products provided.';
  }

  return products
    .map((product, index) => {
      const variantSummary = product.variants
        .slice(0, 3)
        .map((variant) => `${variant.title} @ ${variant.price}`)
        .join('; ');

      return [
        `${index + 1}. ${product.title} (handle: ${product.handle})`,
        variantSummary ? `   Variants: ${variantSummary}` : '',
        product.featuredImage?.url ? `   Image: ${product.featuredImage.url}` : '',
      ]
        .filter(Boolean)
        .join('\n');
    })
    .join('\n');
}

function buildUserPrompt(draft: StoreBuilderDraft, products: SelectedProduct[]): string {
  const language = draft.step4?.language ?? 'English';
  const audience = draft.step4?.targetAudience ?? 'International (Diverse)';
  const designNotes = draft.step2?.ai?.prompt?.trim();
  const styleLabel = resolveStyleLabel(draft);
  const templateLabel = resolveTemplateLabel(draft);
  const buildMode = draft.step2?.mode ?? 'ai';
  const generateReviews = draft.step4?.generateAiReviews ?? true;
  const imageMode = draft.step5?.imageGenerationMode ?? 'standard';

  return `Build a Shopify index.json landing page skeleton for this store.

Build mode: ${buildMode}
Style direction: ${styleLabel}
${templateLabel ? `Template inspiration: ${templateLabel}` : ''}
Store language: ${language}
Target audience: ${audience}
Generate AI customer reviews: ${generateReviews ? 'yes' : 'no'}
Image generation mode: ${imageMode}
${designNotes ? `Merchant design notes: ${designNotes}` : 'Merchant design notes: none'}

Products:
${formatProductsForPrompt(products)}

Primary product ID: ${draft.step1?.primaryProductId ?? products[0]?.id ?? 'none'}

Return the JSON layout object only.`;
}

const SUPER_PROMPT_PLACEHOLDER_PATTERN =
  /\[(PRODUCTS_DATA|STORE_MODE|DESIGN_LANGUAGE|SUPABASE_IMAGE_URLS)\]/;

function buildStoreModeLabel(draft: StoreBuilderDraft): string {
  const buildMode = draft.step2?.mode ?? 'ai';
  const templateLabel = resolveTemplateLabel(draft);
  const styleLabel = resolveStyleLabel(draft);

  return [
    `Mode: ${buildMode}`,
    templateLabel ? `Template: ${templateLabel}` : '',
    `Style preset: ${styleLabel}`,
  ]
    .filter(Boolean)
    .join(' | ');
}

function buildDesignLanguageLabel(draft: StoreBuilderDraft): string {
  const language = draft.step4?.language ?? 'English';
  const audience = draft.step4?.targetAudience ?? 'International (Diverse)';
  const designNotes = draft.step2?.ai?.prompt?.trim() ?? 'none';
  const styleLabel = resolveStyleLabel(draft);
  const imageMode = draft.step5?.imageGenerationMode ?? 'standard';

  return [
    `Style: ${styleLabel}`,
    `Language: ${language}`,
    `Audience: ${audience}`,
    `Image mode: ${imageMode}`,
    `Design notes: ${designNotes}`,
  ].join(' | ');
}

function formatImageUrlsForPrompt(products: SelectedProduct[]): string {
  const urls = products
    .map((product) => product.featuredImage?.url?.trim())
    .filter((url): url is string => Boolean(url));

  if (urls.length === 0) {
    return 'No product image URLs available yet.';
  }

  return urls.map((url, index) => `${index + 1}. ${url}`).join('\n');
}

function applySuperPromptPlaceholders(
  template: string,
  draft: StoreBuilderDraft,
  products: SelectedProduct[],
): string {
  return template
    .replaceAll('[PRODUCTS_DATA]', formatProductsForPrompt(products))
    .replaceAll('[STORE_MODE]', buildStoreModeLabel(draft))
    .replaceAll('[DESIGN_LANGUAGE]', buildDesignLanguageLabel(draft))
    .replaceAll('[SUPABASE_IMAGE_URLS]', formatImageUrlsForPrompt(products));
}

function resolveUserPromptContent(
  superPrompt: string,
  draft: StoreBuilderDraft,
  products: SelectedProduct[],
): string {
  if (SUPER_PROMPT_PLACEHOLDER_PATTERN.test(superPrompt)) {
    return applySuperPromptPlaceholders(superPrompt, draft, products);
  }

  return superPrompt;
}

function normalizeSettings(value: unknown): Record<string, string> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('Each section.settings must be an object.');
  }

  const settings: Record<string, string> = {};

  for (const [key, settingValue] of Object.entries(value)) {
    if (settingValue === null || settingValue === undefined) {
      continue;
    }

    settings[key] = String(settingValue);
  }

  if (Object.keys(settings).length === 0) {
    throw new Error('Each section must include at least one settings value.');
  }

  return settings;
}

export function parseGeneratedLayoutJson(raw: string): GeneratedShopifyLayout {
  let parsed: unknown;

  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('Gemini returned malformed JSON for the Shopify layout.');
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('Gemini layout JSON must be an object.');
  }

  const record = parsed as Record<string, unknown>;
  const sections = record.sections;
  const order = record.order;

  if (!Array.isArray(sections) || sections.length === 0) {
    throw new Error('Gemini layout JSON must include a non-empty sections array.');
  }

  if (!Array.isArray(order) || order.length === 0) {
    throw new Error('Gemini layout JSON must include a non-empty order array.');
  }

  const normalizedSections = sections.map((section, index) => {
    if (typeof section !== 'object' || section === null || Array.isArray(section)) {
      throw new Error(`Section at index ${index} must be an object.`);
    }

    const sectionRecord = section as Record<string, unknown>;
    const type = sectionRecord.type;

    if (typeof type !== 'string' || !ALLOWED_SECTION_TYPES.has(type)) {
      throw new Error(`Section at index ${index} has an invalid type: ${String(type)}`);
    }

    return {
      type,
      settings: normalizeSettings(sectionRecord.settings),
    };
  });

  const normalizedOrder = order.map((entry, index) => {
    if (typeof entry !== 'string' || !entry.trim()) {
      throw new Error(`order[${index}] must be a non-empty string.`);
    }

    return entry.trim();
  });

  if (normalizedOrder.length !== normalizedSections.length) {
    throw new Error('order length must match sections length.');
  }

  for (let index = 0; index < normalizedSections.length; index += 1) {
    if (normalizedOrder[index] !== normalizedSections[index].type) {
      throw new Error(
        `order[${index}] (${normalizedOrder[index]}) must match sections[${index}].type (${normalizedSections[index].type}).`,
      );
    }
  }

  return {
    sections: normalizedSections,
    order: normalizedOrder,
  };
}

export async function generateShopifyLayout(
  draft: StoreBuilderDraft,
  products: SelectedProduct[],
): Promise<GeneratedShopifyLayout> {
  const fallbackSystemPrompt = buildSystemPrompt();
  const fallbackSuperPrompt = buildUserPrompt(draft, products);

  const prompts = await loadStoreBuilderPrompts({
    systemPrompt: fallbackSystemPrompt,
    superPrompt: fallbackSuperPrompt,
  });

  const systemInstruction = prompts.systemPrompt;
  const userContent = resolveUserPromptContent(prompts.superPrompt, draft, products);

  const ai = new GoogleGenAI({ apiKey: requireGeminiApiKey() });

  const response = await generateContentWithModelFallback(ai, {
    contents: userContent,
    config: {
      systemInstruction,
      responseMimeType: 'application/json',
      temperature: 0.35,
    },
  });

  const rawText = response.text?.trim();

  if (!rawText) {
    throw new Error('Gemini returned an empty layout response.');
  }

  return parseGeneratedLayoutJson(rawText);
}
