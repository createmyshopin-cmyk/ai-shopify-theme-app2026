import type { ShopifyTemplateConfig } from '@/lib/shopify-layout';

/**
 * Shopify select settings that must be strings — never raw numbers.
 * Range-type keys (icon_border_radius, image_aspect_ratio as range) stay numeric.
 */
export const SHOPIFY_STRING_SELECT_SETTING_KEYS = new Set([
  'section_border_radius',
  'aspect_ratio',
]);

const SECTION_BORDER_RADIUS_OPTIONS = [0, 4, 8, 12, 16] as const;

/** Union of aspect_ratio option values across common Horizon UGC/media sections. */
const ASPECT_RATIO_OPTIONS = [
  '1 / 1',
  '3 / 4',
  '4 / 5',
  '4 / 3',
  '9 / 16',
  '5 / 4',
  '16 / 9',
] as const;

function isSettingsRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function snapSectionBorderRadius(num: number): string {
  const clamped = Math.max(0, Math.min(16, Math.round(num)));
  let nearest: (typeof SECTION_BORDER_RADIUS_OPTIONS)[number] =
    SECTION_BORDER_RADIUS_OPTIONS[0];
  let minDiff = Math.abs(clamped - nearest);

  for (const option of SECTION_BORDER_RADIUS_OPTIONS) {
    const diff = Math.abs(clamped - option);
    if (diff < minDiff) {
      minDiff = diff;
      nearest = option;
    }
  }

  return String(nearest);
}

function parseRatioToNumber(value: string): number | null {
  const trimmed = value.trim().toLowerCase();
  if (trimmed === 'square') return 1;
  if (trimmed === 'portrait') return 3 / 4;
  if (trimmed === 'landscape') return 4 / 3;

  const slashMatch = trimmed.match(/^(\d+(?:\.\d+)?)\s*[/:]\s*(\d+(?:\.\d+)?)$/);
  if (slashMatch) {
    const denominator = Number(slashMatch[2]);
    return denominator ? Number(slashMatch[1]) / denominator : null;
  }

  const asNumber = Number(trimmed);
  return Number.isFinite(asNumber) ? asNumber : null;
}

function snapAspectRatio(
  value: unknown,
  options: readonly string[] = ASPECT_RATIO_OPTIONS,
): string {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    const exact = options.find((option) => option === trimmed);
    if (exact) {
      return exact;
    }

    const normalized = trimmed.replace(/:/g, ' / ').replace(/\s+/g, ' ');
    const normalizedExact = options.find((option) => option === normalized);
    if (normalizedExact) {
      return normalizedExact;
    }

    const numeric = parseRatioToNumber(trimmed);
    if (numeric !== null) {
      return snapAspectRatio(numeric, options);
    }

    return trimmed;
  }

  if (typeof value === 'number' && Number.isFinite(value)) {
    let best = options[0] ?? '1 / 1';
    let bestDiff = Infinity;

    for (const option of options) {
      const ratio = parseRatioToNumber(option);
      if (ratio === null) {
        continue;
      }
      const diff = Math.abs(ratio - value);
      if (diff < bestDiff) {
        bestDiff = diff;
        best = option;
      }
    }

    return best;
  }

  return options[0] ?? '1 / 1';
}

export function coerceSelectOptionValue(
  value: unknown,
  options: readonly string[],
  defaultValue?: string,
): string {
  const fallback = defaultValue ?? options[0] ?? '';

  if (options.length === 0) {
    return typeof value === 'string' ? value.trim() : fallback;
  }

  if (typeof value === 'string' && options.includes(value.trim())) {
    return value.trim();
  }

  if (typeof value === 'number' && Number.isFinite(value)) {
    const asString = String(value);
    if (options.includes(asString)) {
      return asString;
    }

    const snapped = snapAspectRatio(value, options);
    if (options.includes(snapped)) {
      return snapped;
    }

    return fallback;
  }

  if (typeof value === 'string') {
    const snapped = snapAspectRatio(value, options);
    if (options.includes(snapped)) {
      return snapped;
    }
  }

  return fallback;
}

function coerceSectionBorderRadius(value: unknown): unknown {
  if (typeof value === 'string') {
    const stripped = value.trim().replace(/px$/i, '');
    const parsed = Number(stripped);
    if (Number.isFinite(parsed)) {
      return snapSectionBorderRadius(parsed);
    }
    return value.trim();
  }

  if (typeof value === 'number' && Number.isFinite(value)) {
    return snapSectionBorderRadius(value);
  }

  return value;
}

const SETTING_COERCERS: Record<string, (value: unknown) => unknown> = {
  section_border_radius: coerceSectionBorderRadius,
  aspect_ratio: (value) => snapAspectRatio(value),
};

/**
 * Casts Shopify select settings to schema-valid strings.
 * Shopify Admin API rejects raw integers with HTTP 422.
 */
export function coerceShopifyStringSetting(key: string, value: unknown): unknown {
  const coercer = SETTING_COERCERS[key];
  if (coercer) {
    return coercer(value);
  }

  if (SHOPIFY_STRING_SELECT_SETTING_KEYS.has(key)) {
    if (typeof value === 'number' && Number.isFinite(value)) {
      return String(value);
    }
  }

  return value;
}

/** Recursively sanitizes nested settings objects (sections, blocks, presets, current). */
export function sanitizeSettingsObject(
  settings: Record<string, unknown>,
): Record<string, unknown> {
  const sanitized: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(settings)) {
    if (isSettingsRecord(value)) {
      sanitized[key] = sanitizeSettingsObject(value);
      continue;
    }

    if (Array.isArray(value)) {
      sanitized[key] = value.map((item) =>
        isSettingsRecord(item) ? sanitizeSettingsObject(item) : item,
      );
      continue;
    }

    sanitized[key] = coerceShopifyStringSetting(key, value);
  }

  return sanitized;
}

export function sanitizeThemeSettingsData(rawThemeSettings: unknown): unknown {
  if (!isSettingsRecord(rawThemeSettings)) {
    return rawThemeSettings;
  }

  const sanitized = { ...rawThemeSettings };

  if (isSettingsRecord(sanitized.current)) {
    sanitized.current = sanitizeSettingsObject(sanitized.current);
  }

  const presets = sanitized.presets;
  if (isSettingsRecord(presets)) {
    const sanitizedPresets: Record<string, unknown> = {};
    for (const [presetKey, presetValue] of Object.entries(presets)) {
      sanitizedPresets[presetKey] = isSettingsRecord(presetValue)
        ? sanitizeSettingsObject(presetValue)
        : presetValue;
    }
    sanitized.presets = sanitizedPresets;
  }

  return sanitized;
}

export function sanitizeLayoutSectionSettings(
  config: ShopifyTemplateConfig,
): ShopifyTemplateConfig {
  const sections: ShopifyTemplateConfig['sections'] = {};

  for (const [sectionId, section] of Object.entries(config.sections)) {
    const nextSection = { ...section };

    if (isSettingsRecord(nextSection.settings)) {
      nextSection.settings = sanitizeSettingsObject(nextSection.settings);
    }

    if (isSettingsRecord(nextSection.blocks)) {
      const blocks: NonNullable<typeof nextSection.blocks> = {};
      for (const [blockId, block] of Object.entries(nextSection.blocks)) {
        blocks[blockId] = {
          ...block,
          settings: isSettingsRecord(block.settings)
            ? sanitizeSettingsObject(block.settings)
            : block.settings,
        };
      }
      nextSection.blocks = blocks;
    }

    sections[sectionId] = nextSection;
  }

  return {
    ...config,
    sections,
  };
}
