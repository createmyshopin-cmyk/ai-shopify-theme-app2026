/**
 * Parses Horizon section liquid schemas and clamps range settings to valid
 * min/max/step bounds so Shopify's Asset API does not reject templates/index.json.
 */

import type { ShopifySectionConfig, ShopifyTemplateConfig } from '@/lib/shopify-layout';
import { coerceSelectOptionValue } from '@/lib/shopify-layout-settings-sanitize';
import { loadHorizonSectionLiquidFromDisk } from '@/lib/horizon-preview-baseline';

const SCHEMA_REGEX =
  /\{%-?\s*schema\s*-?%\}([\s\S]*?)\{%-?\s*endschema\s*-?%\}/i;

export interface RangeConstraint {
  min?: number;
  max?: number;
  step?: number;
}

export interface SelectConstraint {
  options: string[];
  defaultValue?: string;
}

export interface SchemaConstraints {
  sectionRanges: Record<string, RangeConstraint>;
  sectionSelects: Record<string, SelectConstraint>;
  blocks: Record<string, Record<string, RangeConstraint>>;
  blockSelects: Record<string, Record<string, SelectConstraint>>;
}

interface SchemaSettingItem {
  id?: string;
  type?: string;
  min?: number;
  max?: number;
  step?: number;
  default?: unknown;
  options?: Array<{ value?: string }>;
}

interface HorizonSectionSchema {
  settings?: SchemaSettingItem[];
  blocks?: Array<{
    type?: string;
    settings?: SchemaSettingItem[];
  }>;
}

function toRangeConstraint(setting: SchemaSettingItem): RangeConstraint {
  return {
    min: typeof setting.min === 'number' ? setting.min : undefined,
    max: typeof setting.max === 'number' ? setting.max : undefined,
    step: typeof setting.step === 'number' ? setting.step : undefined,
  };
}

function collectRangeConstraints(
  settings: SchemaSettingItem[] | undefined,
  target: Record<string, RangeConstraint>,
): void {
  for (const setting of settings ?? []) {
    if (setting.type !== 'range' || typeof setting.id !== 'string') {
      continue;
    }
    target[setting.id] = toRangeConstraint(setting);
  }
}

function collectSelectConstraints(
  settings: SchemaSettingItem[] | undefined,
  target: Record<string, SelectConstraint>,
): void {
  for (const setting of settings ?? []) {
    if (setting.type !== 'select' || typeof setting.id !== 'string') {
      continue;
    }

    const options = (setting.options ?? [])
      .map((option) => option.value)
      .filter((value): value is string => typeof value === 'string' && value.length > 0);

    if (options.length === 0) {
      continue;
    }

    target[setting.id] = {
      options,
      defaultValue:
        typeof setting.default === 'string' ? setting.default : options[0],
    };
  }
}

export function extractSchemaConstraintsFromLiquid(
  liquid: string,
): SchemaConstraints {
  const match = SCHEMA_REGEX.exec(liquid);
  if (!match?.[1]) {
    return {
      sectionRanges: {},
      sectionSelects: {},
      blocks: {},
      blockSelects: {},
    };
  }

  try {
    const schema = JSON.parse(match[1].trim()) as HorizonSectionSchema;
    const sectionRanges: Record<string, RangeConstraint> = {};
    const sectionSelects: Record<string, SelectConstraint> = {};
    collectRangeConstraints(schema.settings, sectionRanges);
    collectSelectConstraints(schema.settings, sectionSelects);

    const blocks: Record<string, Record<string, RangeConstraint>> = {};
    const blockSelects: Record<string, Record<string, SelectConstraint>> = {};
    for (const block of schema.blocks ?? []) {
      if (typeof block.type !== 'string' || !block.type) {
        continue;
      }
      if (!blocks[block.type]) {
        blocks[block.type] = {};
      }
      if (!blockSelects[block.type]) {
        blockSelects[block.type] = {};
      }
      collectRangeConstraints(block.settings, blocks[block.type]);
      collectSelectConstraints(block.settings, blockSelects[block.type]);
    }

    return { sectionRanges, sectionSelects, blocks, blockSelects };
  } catch {
    return {
      sectionRanges: {},
      sectionSelects: {},
      blocks: {},
      blockSelects: {},
    };
  }
}

function clampNumericToConstraint(
  value: unknown,
  constraint: RangeConstraint,
): unknown {
  const num =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && value.trim()
        ? Number(value)
        : NaN;

  if (!Number.isFinite(num)) {
    return value;
  }

  let clamped = num;
  const { min, max, step } = constraint;

  if (min !== undefined) {
    clamped = Math.max(clamped, min);
  }
  if (max !== undefined) {
    clamped = Math.min(clamped, max);
  }

  if (step !== undefined && step > 0 && min !== undefined) {
    const steps = Math.round((clamped - min) / step);
    clamped = min + steps * step;
    if (max !== undefined) {
      clamped = Math.min(clamped, max);
    }
    if (min !== undefined) {
      clamped = Math.max(clamped, min);
    }
  }

  return clamped === num ? value : clamped;
}

function normalizeSettingsRecord(
  settings: Record<string, unknown>,
  rangeConstraints: Record<string, RangeConstraint>,
  selectConstraints: Record<string, SelectConstraint>,
): Record<string, unknown> {
  const next: Record<string, unknown> = { ...settings };

  for (const [key, value] of Object.entries(settings)) {
    const rangeConstraint = rangeConstraints[key];
    if (rangeConstraint) {
      next[key] = clampNumericToConstraint(value, rangeConstraint);
      continue;
    }

    const selectConstraint = selectConstraints[key];
    if (selectConstraint) {
      next[key] = coerceSelectOptionValue(
        value,
        selectConstraint.options,
        selectConstraint.defaultValue,
      );
    }
  }

  return next;
}

function clampSectionSettings(
  section: ShopifySectionConfig,
  constraints: SchemaConstraints,
): ShopifySectionConfig {
  const next: ShopifySectionConfig = { ...section };

  if (section.settings && typeof section.settings === 'object') {
    next.settings = normalizeSettingsRecord(
      section.settings as Record<string, unknown>,
      constraints.sectionRanges,
      constraints.sectionSelects,
    );
  }

  if (
    section.blocks &&
    typeof section.blocks === 'object' &&
    !Array.isArray(section.blocks)
  ) {
    const blocks: NonNullable<ShopifySectionConfig['blocks']> = {};

    for (const [blockId, block] of Object.entries(section.blocks)) {
      const blockRangeConstraints =
        typeof block.type === 'string' ? constraints.blocks[block.type] ?? {} : {};
      const blockSelectConstraints =
        typeof block.type === 'string' ? constraints.blockSelects[block.type] ?? {} : {};

      blocks[blockId] = {
        ...block,
        settings:
          block.settings && typeof block.settings === 'object'
            ? normalizeSettingsRecord(
                block.settings as Record<string, unknown>,
                blockRangeConstraints,
                blockSelectConstraints,
              )
            : block.settings,
      };
    }

    next.blocks = blocks;
  }

  return next;
}

const constraintsCache = new Map<string, SchemaConstraints>();

async function loadSectionConstraints(
  sectionType: string,
): Promise<SchemaConstraints> {
  const normalized = sectionType.trim().toLowerCase();
  const cached = constraintsCache.get(normalized);
  if (cached) {
    return cached;
  }

  const liquid = await loadHorizonSectionLiquidFromDisk(normalized);
  const constraints = liquid
    ? extractSchemaConstraintsFromLiquid(liquid)
    : {
        sectionRanges: {},
        sectionSelects: {},
        blocks: {},
        blockSelects: {},
      };

  constraintsCache.set(normalized, constraints);
  return constraints;
}

/**
 * Clamps all range settings in a Horizon index.json layout to each section's
 * liquid schema min/max/step bounds.
 */
export async function clampHorizonLayoutSettings(
  config: ShopifyTemplateConfig,
): Promise<ShopifyTemplateConfig> {
  const sectionTypes = [
    ...new Set(
      Object.values(config.sections)
        .map((section) => section.type?.trim().toLowerCase() ?? '')
        .filter(Boolean),
    ),
  ];

  const constraintsByType = new Map<string, SchemaConstraints>();
  await Promise.all(
    sectionTypes.map(async (sectionType) => {
      constraintsByType.set(
        sectionType,
        await loadSectionConstraints(sectionType),
      );
    }),
  );

  const sections: ShopifyTemplateConfig['sections'] = {};

  for (const [sectionId, section] of Object.entries(config.sections)) {
    const sectionType = section.type?.trim().toLowerCase() ?? '';
    const constraints = constraintsByType.get(sectionType) ?? {
      sectionRanges: {},
      sectionSelects: {},
      blocks: {},
      blockSelects: {},
    };

    sections[sectionId] = clampSectionSettings(section, constraints);
  }

  return {
    ...config,
    sections,
  };
}
