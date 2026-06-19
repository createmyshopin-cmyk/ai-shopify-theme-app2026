import {
  AI_STYLE_PRESETS,
  DEFAULT_PLACEHOLDER_IMAGE_URL,
  GENERATED_LAYOUT_IMAGE_SETTING_KEY,
  type GeneratedLayoutSection,
  type GeneratedShopifyLayout,
  type ImageGenerationMode,
  type StoreBuilderDraft,
} from '@/lib/store-builder-draft';
import { isAbortError } from '@/lib/is-abort-error';
import { requireGeminiApiKey } from '@/lib/ai/gemini-client.server';
import { generateGeminiImage } from '@/lib/ai/gemini-image.server';
import {
  buildThemeBuilderImageObjectKey,
  uploadThemeBuilderImage,
} from '@/lib/ai/image-storage.server';

const IMAGE_SECTION_TYPES = new Set(['hero', 'image_with_text']);

export interface ImageGenerationRequest {
  prompt: string;
  mode: ImageGenerationMode;
  sectionType: string;
  sectionIndex: number;
}

export interface ImageGenerationResponse {
  imageUrl: string;
  provider: 'gemini' | 'placeholder';
}

export interface ImageGenerationProvider {
  generateImage(request: ImageGenerationRequest): Promise<ImageGenerationResponse>;
}

function resolveStyleLabel(draft: StoreBuilderDraft): string {
  const styleId = draft.step2?.ai?.style;
  if (!styleId) {
    return 'balanced AI-selected';
  }

  return AI_STYLE_PRESETS.find((preset) => preset.id === styleId)?.title ?? styleId;
}

function sectionContext(section: GeneratedLayoutSection): string {
  const pairs = Object.entries(section.settings)
    .filter(([key]) => key !== GENERATED_LAYOUT_IMAGE_SETTING_KEY)
    .map(([key, value]) => `${key}: ${value}`)
    .join('; ');

  return pairs || 'general storefront section';
}

function buildImagePrompt(
  section: GeneratedLayoutSection,
  draft: StoreBuilderDraft,
  mode: ImageGenerationMode,
): string {
  const audience = draft.step4?.targetAudience ?? 'International (Diverse)';
  const language = draft.step4?.language ?? 'English';
  const style = resolveStyleLabel(draft);
  const productTitles =
    draft.step1?.products?.map((product) => product.title).join(', ') ?? 'featured products';

  const qualityHint =
    mode === 'advanced'
      ? '4K ultra high-resolution, premium editorial lighting, crisp product detail'
      : 'sharp web-optimized quality, fast-loading hero imagery';

  const sceneHint =
    section.type === 'hero'
      ? 'wide cinematic hero banner background suitable for headline overlay'
      : 'lifestyle split-layout e-commerce photograph beside marketing copy';

  return [
    `Create a ${sceneHint} for a Shopify store.`,
    `Store language: ${language}.`,
    `Target audience: ${audience}.`,
    `Visual style direction: ${style}.`,
    `Featured products: ${productTitles}.`,
    `Section context: ${sectionContext(section)}.`,
    `${qualityHint}.`,
    'Mobile-first design aesthetics, high-quality, professional e-commerce photography.',
    'No text, no watermarks, no logos in the image.',
  ].join(' ');
}

function hashPrompt(prompt: string): string {
  let hash = 0;

  for (let index = 0; index < prompt.length; index += 1) {
    hash = (hash << 5) - hash + prompt.charCodeAt(index);
    hash |= 0;
  }

  return Math.abs(hash).toString(36);
}

class PlaceholderImageProvider implements ImageGenerationProvider {
  async generateImage(request: ImageGenerationRequest): Promise<ImageGenerationResponse> {
    const seed = hashPrompt(`${request.sectionType}:${request.sectionIndex}:${request.prompt}`);

    return {
      imageUrl: `https://picsum.photos/seed/forge-${seed}/${request.mode === 'advanced' ? '3840/2160' : '1600/900'}`,
      provider: 'placeholder',
    };
  }
}

class GeminiImageGenerationProvider implements ImageGenerationProvider {
  async generateImage(request: ImageGenerationRequest): Promise<ImageGenerationResponse> {
    if (request.mode === 'none') {
      return {
        imageUrl: DEFAULT_PLACEHOLDER_IMAGE_URL,
        provider: 'placeholder',
      };
    }

    try {
      const generated = await generateGeminiImage(request.prompt, request.mode);
      const objectKey = buildThemeBuilderImageObjectKey({
        sectionType: request.sectionType,
        sectionIndex: request.sectionIndex,
        mimeType: generated.mimeType,
      });
      const imageUrl = await uploadThemeBuilderImage({
        objectKey,
        base64Data: generated.data,
        mimeType: generated.mimeType,
      });

      return { imageUrl, provider: 'gemini' };
    } catch (error) {
      if (isAbortError(error)) {
        throw new Error(
          `Gemini image generation timed out for section '${request.sectionType}'.`,
        );
      }

      throw error instanceof Error
        ? error
        : new Error(`Gemini image generation failed for section '${request.sectionType}'.`);
    }
  }
}

export function isImageProviderConfigured(): boolean {
  try {
    requireGeminiApiKey();
    return true;
  } catch {
    return false;
  }
}

export function createImageGenerationProvider(): ImageGenerationProvider {
  if (isImageProviderConfigured()) {
    return new GeminiImageGenerationProvider();
  }

  return new PlaceholderImageProvider();
}

function applyPlaceholderImages(layout: GeneratedShopifyLayout): GeneratedShopifyLayout {
  return {
    ...layout,
    sections: layout.sections.map((section) => {
      if (!IMAGE_SECTION_TYPES.has(section.type)) {
        return section;
      }

      return {
        ...section,
        settings: {
          ...section.settings,
          [GENERATED_LAYOUT_IMAGE_SETTING_KEY]: DEFAULT_PLACEHOLDER_IMAGE_URL,
        },
      };
    }),
  };
}

export async function generateSectionImages(
  layout: GeneratedShopifyLayout,
  draft: StoreBuilderDraft,
): Promise<GeneratedShopifyLayout> {
  const mode = draft.step5?.imageGenerationMode ?? 'standard';

  if (mode === 'none') {
    return applyPlaceholderImages(layout);
  }

  const provider = createImageGenerationProvider();
  const updatedSections: GeneratedLayoutSection[] = [];

  for (let index = 0; index < layout.sections.length; index += 1) {
    const section = layout.sections[index];

    if (!IMAGE_SECTION_TYPES.has(section.type)) {
      updatedSections.push(section);
      continue;
    }

    const prompt = buildImagePrompt(section, draft, mode);
    const result = await provider.generateImage({
      prompt,
      mode,
      sectionType: section.type,
      sectionIndex: index,
    });

    updatedSections.push({
      ...section,
      settings: {
        ...section.settings,
        [GENERATED_LAYOUT_IMAGE_SETTING_KEY]: result.imageUrl,
      },
    });
  }

  return {
    ...layout,
    sections: updatedSections,
  };
}
