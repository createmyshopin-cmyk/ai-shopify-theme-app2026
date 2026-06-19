/** Primary Gemini model for structured layout / JSON generation. */
export const DEFAULT_GEMINI_MODEL = 'gemini-3.1-pro-preview';

/** Faster fallback when the primary model is unavailable or rate-limited. */
export const GEMINI_FALLBACK_MODELS = [
  'gemini-3.5-flash',
  'gemini-3-flash-preview',
  'gemini-2.5-pro',
] as const;

/** High-quality image model for advanced storefront imagery. */
export const DEFAULT_GEMINI_IMAGE_MODEL_ADVANCED = 'gemini-3-pro-image';

/** Fast image model for standard storefront imagery. */
export const DEFAULT_GEMINI_IMAGE_MODEL_STANDARD = 'gemini-3.1-flash-image';

export const GEMINI_IMAGE_FALLBACK_MODELS = [
  'gemini-2.5-flash-image',
] as const;

export function getGeminiModel(): string {
  return process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
}

export function getGeminiModelCandidates(): string[] {
  const primary = getGeminiModel();
  const fallbacks = GEMINI_FALLBACK_MODELS.filter((model) => model !== primary);
  return [primary, ...fallbacks];
}

export function getGeminiImageModel(mode: 'standard' | 'advanced'): string {
  const configured = process.env.GEMINI_IMAGE_MODEL?.trim();
  if (configured) {
    return configured;
  }

  return mode === 'advanced'
    ? DEFAULT_GEMINI_IMAGE_MODEL_ADVANCED
    : DEFAULT_GEMINI_IMAGE_MODEL_STANDARD;
}

export function getGeminiImageModelCandidates(
  mode: 'standard' | 'advanced',
): string[] {
  const primary = getGeminiImageModel(mode);
  const fallbacks = GEMINI_IMAGE_FALLBACK_MODELS.filter((model) => model !== primary);
  return [primary, ...fallbacks];
}
