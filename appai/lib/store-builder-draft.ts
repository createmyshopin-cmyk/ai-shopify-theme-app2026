export const STORE_BUILDER_DRAFT_VERSION = 1 as const;

export type StoreBuilderSessionStatus = 'draft' | 'generating' | 'completed' | 'failed';

export type WizardStep = 1 | 2 | 3 | 4 | 5 | 6;

export interface SelectedProductImage {
  url: string;
  altText?: string;
}

export interface SelectedProductVariant {
  id: string;
  title: string;
  price: string;
  sku?: string;
}

export interface SelectedProduct {
  id: string;
  title: string;
  handle: string;
  featuredImage?: SelectedProductImage;
  variants: SelectedProductVariant[];
}

export interface StoreBuilderStep1Draft {
  products: SelectedProduct[];
  primaryProductId?: string;
}

export type AiStylePreset =
  | 'ai-decides'
  | 'minimal'
  | 'vibrant'
  | 'high-conversion'
  | 'editorial';

export interface StoreBuilderStep2AiDraft {
  style?: AiStylePreset;
  prompt?: string;
  styleId?: number;
  targetTemplate?: 'index.json' | 'product.json';
}

export interface StoreBuilderStep2TemplateDraft {
  templateId: string;
  presetId?: string;
}

export type StoreBuilderMode = 'ai' | 'template';

export interface StoreBuilderStep2Draft {
  mode: StoreBuilderMode;
  ai?: StoreBuilderStep2AiDraft;
  template?: StoreBuilderStep2TemplateDraft;
}

export interface StoreBuilderStep4Draft {
  language: string;
  targetAudience: string;
  generateAiReviews: boolean;
}

export type ImageGenerationMode = 'none' | 'standard' | 'advanced';

export interface StoreBuilderStep5Draft {
  autoGenerateLogo: boolean;
  imageGenerationMode: ImageGenerationMode;
}

export interface GeneratedLayoutSection {
  type: string;
  settings: GeneratedLayoutSectionSettings;
}

/** Section settings produced by Gemini and enriched during image generation. */
export type GeneratedLayoutSectionSettings = Record<string, string> & {
  image_url?: string;
};

export interface GeneratedShopifyLayout {
  sections: GeneratedLayoutSection[];
  order: string[];
}

export interface StoreBuilderDraft {
  version: typeof STORE_BUILDER_DRAFT_VERSION;
  step1?: StoreBuilderStep1Draft;
  step2?: StoreBuilderStep2Draft;
  step4?: StoreBuilderStep4Draft;
  step5?: StoreBuilderStep5Draft;
  generatedLayout?: GeneratedShopifyLayout;
  publishedThemeId?: number;
  previewUrl?: string;
}

export const GENERATED_LAYOUT_IMAGE_SETTING_KEY = 'image_url' as const;

export const DEFAULT_PLACEHOLDER_IMAGE_URL =
  'https://cdn.shopify.com/s/files/1/0533/2089/files/placeholder-images-image_large.png';

export const DEFAULT_STEP5_VISUALS: StoreBuilderStep5Draft = {
  autoGenerateLogo: true,
  imageGenerationMode: 'standard',
};

export const IMAGE_GENERATION_OPTIONS: {
  id: ImageGenerationMode;
  title: string;
  description: string;
  credits: string;
  badge: string;
  badgeClassName: string;
}[] = [
  {
    id: 'none',
    title: 'No images',
    description: 'Skip AI images — use your own photos or add them later.',
    credits: '0 credits used',
    badge: 'Free',
    badgeClassName: 'bg-slate-100 text-slate-700',
  },
  {
    id: 'standard',
    title: 'Standard',
    description: 'AI generates one image per section. Great for most stores.',
    credits: 'From 1 credit per generated image',
    badge: 'Recommended',
    badgeClassName: 'bg-emerald-50 text-emerald-700',
  },
  {
    id: 'advanced',
    title: 'Advanced',
    description: 'High-resolution 4K images for a premium look.',
    credits: 'From 6 credits per generated image',
    badge: 'Premium',
    badgeClassName: 'bg-violet-50 text-violet-700',
  },
];

export const DEFAULT_STEP4_CONTENT: StoreBuilderStep4Draft = {
  language: 'English',
  targetAudience: 'International (Diverse)',
  generateAiReviews: true,
};

export const STORE_LANGUAGE_OPTIONS = [
  'English',
  'Spanish',
  'French',
  'German',
] as const;

export const TARGET_AUDIENCE_OPTIONS = [
  'International (Diverse)',
  'Gen Z & Millennials',
  'Luxury Consumers',
  'Parents & Families',
] as const;

export function createEmptyDraft(): StoreBuilderDraft {
  return { version: STORE_BUILDER_DRAFT_VERSION };
}

export function isStoreBuilderDraft(value: unknown): value is StoreBuilderDraft {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }

  const record = value as Record<string, unknown>;
  return record.version === STORE_BUILDER_DRAFT_VERSION;
}

export function mergeDraft(
  existing: StoreBuilderDraft,
  incoming: Partial<StoreBuilderDraft>,
): StoreBuilderDraft {
  const step1 =
    incoming.step1 !== undefined
      ? {
          ...(existing.step1 ?? { products: [] }),
          ...incoming.step1,
          products: incoming.step1.products ?? existing.step1?.products ?? [],
        }
      : existing.step1;

  const existingStep2 = existing.step2;
  const incomingStep2 = incoming.step2;

  const step2 =
    incomingStep2 !== undefined
      ? {
          ...(existingStep2 ?? {}),
          ...incomingStep2,
          mode: incomingStep2.mode ?? existingStep2?.mode ?? 'ai',
          ai:
            incomingStep2.ai !== undefined
              ? { ...(existingStep2?.ai ?? {}), ...incomingStep2.ai }
              : existingStep2?.ai,
          template:
            incomingStep2.template !== undefined
              ? { ...(existingStep2?.template ?? {}), ...incomingStep2.template }
              : existingStep2?.template,
        }
      : existingStep2;

  const step4 =
    incoming.step4 !== undefined
      ? { ...(existing.step4 ?? DEFAULT_STEP4_CONTENT), ...incoming.step4 }
      : existing.step4;

  const step5 =
    incoming.step5 !== undefined
      ? { ...(existing.step5 ?? DEFAULT_STEP5_VISUALS), ...incoming.step5 }
      : existing.step5;

  return {
    version: STORE_BUILDER_DRAFT_VERSION,
    step1,
    step2,
    step4,
    step5,
    generatedLayout: incoming.generatedLayout ?? existing.generatedLayout,
    publishedThemeId: incoming.publishedThemeId ?? existing.publishedThemeId,
    previewUrl: incoming.previewUrl ?? existing.previewUrl,
  };
}

export const AI_STYLE_PRESETS: {
  id: AiStylePreset;
  title: string;
  description: string;
}[] = [
  {
    id: 'ai-decides',
    title: 'AI Decides',
    description: 'Let Forge analyze your products and pick the optimal visual direction.',
  },
  {
    id: 'minimal',
    title: 'Minimal',
    description: 'Clean whitespace, restrained typography, and product-first layouts.',
  },
  {
    id: 'vibrant',
    title: 'Vibrant',
    description: 'Bold color, energetic sections, and high-impact hero moments.',
  },
  {
    id: 'high-conversion',
    title: 'High Conversion',
    description: 'Trust signals, urgency cues, and CTA-focused section flow.',
  },
  {
    id: 'editorial',
    title: 'Editorial',
    description: 'Magazine-style storytelling with rich imagery and narrative rhythm.',
  },
];

export const FORGE_TEMPLATE_CATALOG: {
  id: string;
  title: string;
  description: string;
  image: string;
}[] = [
  {
    id: 'single-page-single-product',
    title: 'Single Page Single Product',
    description:
      'A focused one-page funnel built around a hero product with social proof and FAQs.',
    image: '/placeholders/single-product.svg',
  },
  {
    id: 'dropshipping-gradient',
    title: 'Dropshipping Gradient',
    description:
      'Gradient-driven sections with benefit stacks and comparison blocks for fast launches.',
    image: '/placeholders/dropshipping-gradient.svg',
  },
  {
    id: 'premium-beauty',
    title: 'Premium Beauty',
    description:
      'Elegant serif headlines, ingredient storytelling, and elevated product galleries.',
    image: '/placeholders/premium-beauty.svg',
  },
];

export function isAiStylePreset(value: unknown): value is AiStylePreset {
  return AI_STYLE_PRESETS.some((preset) => preset.id === value);
}

export function isImageGenerationMode(value: unknown): value is ImageGenerationMode {
  return value === 'none' || value === 'standard' || value === 'advanced';
}

export function isStoreBuilderMode(value: unknown): value is StoreBuilderMode {
  return value === 'ai' || value === 'template';
}

export function parsePartialDraft(value: unknown): Partial<StoreBuilderDraft> {
  if (value === undefined) {
    return {};
  }

  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('draft must be an object');
  }

  const record = value as Record<string, unknown>;
  const partial: Partial<StoreBuilderDraft> = {};

  if (record.version !== undefined) {
    if (record.version !== STORE_BUILDER_DRAFT_VERSION) {
      throw new Error('Unsupported draft version');
    }
  }

  if (record.step1 !== undefined) {
    partial.step1 = record.step1 as StoreBuilderStep1Draft;
  }

  if (record.step2 !== undefined) {
    if (typeof record.step2 !== 'object' || record.step2 === null || Array.isArray(record.step2)) {
      throw new Error('step2 must be an object');
    }

    const step2Record = record.step2 as Record<string, unknown>;
    if (
      step2Record.mode !== undefined &&
      !isStoreBuilderMode(step2Record.mode)
    ) {
      throw new Error("step2.mode must be 'ai' or 'template'");
    }

    partial.step2 = record.step2 as StoreBuilderStep2Draft;
  }

  if (record.step4 !== undefined) {
    if (typeof record.step4 !== 'object' || record.step4 === null || Array.isArray(record.step4)) {
      throw new Error('step4 must be an object');
    }

    partial.step4 = record.step4 as StoreBuilderStep4Draft;
  }

  if (record.step5 !== undefined) {
    if (typeof record.step5 !== 'object' || record.step5 === null || Array.isArray(record.step5)) {
      throw new Error('step5 must be an object');
    }

    const step5Record = record.step5 as Record<string, unknown>;
    if (
      step5Record.imageGenerationMode !== undefined &&
      !isImageGenerationMode(step5Record.imageGenerationMode)
    ) {
      throw new Error("step5.imageGenerationMode must be 'none', 'standard', or 'advanced'");
    }

    partial.step5 = record.step5 as StoreBuilderStep5Draft;
  }

  if (record.generatedLayout !== undefined) {
    if (
      typeof record.generatedLayout !== 'object' ||
      record.generatedLayout === null ||
      Array.isArray(record.generatedLayout)
    ) {
      throw new Error('generatedLayout must be an object');
    }

    partial.generatedLayout = record.generatedLayout as GeneratedShopifyLayout;
  }

  if (record.publishedThemeId !== undefined) {
    if (typeof record.publishedThemeId !== 'number' || !Number.isFinite(record.publishedThemeId)) {
      throw new Error('publishedThemeId must be a finite number');
    }

    partial.publishedThemeId = record.publishedThemeId;
  }

  if (record.previewUrl !== undefined) {
    if (typeof record.previewUrl !== 'string') {
      throw new Error('previewUrl must be a string');
    }

    partial.previewUrl = record.previewUrl;
  }

  return partial;
}
