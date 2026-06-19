import { describe, expect, it } from 'vitest';

import {
  createEmptyDraft,
  mergeDraft,
  parsePartialDraft,
  STORE_BUILDER_DRAFT_VERSION,
} from '@/lib/store-builder-draft';

describe('mergeDraft', () => {
  it('deep-merges step2.ai without overwriting step2.template', () => {
    const existing = mergeDraft(createEmptyDraft(), {
      step2: {
        mode: 'template',
        template: { templateId: 'premium-beauty', presetId: 'v1' },
        ai: { style: 'minimal', prompt: 'Keep it clean' },
      },
    });

    const merged = mergeDraft(existing, {
      step2: {
        mode: 'ai',
        ai: { style: 'vibrant' },
      },
    });

    expect(merged.step2?.mode).toBe('ai');
    expect(merged.step2?.ai?.style).toBe('vibrant');
    expect(merged.step2?.ai?.prompt).toBe('Keep it clean');
    expect(merged.step2?.template?.templateId).toBe('premium-beauty');
    expect(merged.step2?.template?.presetId).toBe('v1');
  });

  it('preserves step1 products when patching other draft fields', () => {
    const existing = mergeDraft(createEmptyDraft(), {
      step1: {
        products: [
          {
            id: 'gid://shopify/Product/1',
            title: 'Test Product',
            handle: 'test-product',
            variants: [{ id: 'v1', title: 'Default', price: '10.00' }],
          },
        ],
      },
    });

    const merged = mergeDraft(existing, {
      step4: {
        language: 'French',
        targetAudience: 'Luxury Consumers',
        generateAiReviews: false,
      },
    });

    expect(merged.step1?.products).toHaveLength(1);
    expect(merged.step1?.products[0]?.title).toBe('Test Product');
    expect(merged.step4?.language).toBe('French');
  });

  it('merges publish metadata without dropping generated layout', () => {
    const layout = {
      sections: [{ type: 'hero', settings: { heading: 'Hello' } }],
      order: ['hero_1'],
    };

    const existing = mergeDraft(createEmptyDraft(), { generatedLayout: layout });
    const merged = mergeDraft(existing, {
      publishedThemeId: 12345,
      previewUrl: 'https://demo.myshopify.com/?preview_theme_id=12345',
    });

    expect(merged.generatedLayout).toEqual(layout);
    expect(merged.publishedThemeId).toBe(12345);
    expect(merged.previewUrl).toContain('preview_theme_id=12345');
  });
});

describe('parsePartialDraft', () => {
  it('returns an empty object for undefined input', () => {
    expect(parsePartialDraft(undefined)).toEqual({});
  });

  it('accepts valid partial step payloads', () => {
    const partial = parsePartialDraft({
      version: STORE_BUILDER_DRAFT_VERSION,
      step2: { mode: 'ai', ai: { style: 'editorial' } },
      previewUrl: 'https://demo.myshopify.com/?preview_theme_id=1',
    });

    expect(partial.step2?.mode).toBe('ai');
    expect(partial.step2?.ai?.style).toBe('editorial');
    expect(partial.previewUrl).toContain('preview_theme_id=1');
  });

  it('rejects non-object draft roots', () => {
    expect(() => parsePartialDraft('not-json-object')).toThrow('draft must be an object');
    expect(() => parsePartialDraft(null)).toThrow('draft must be an object');
    expect(() => parsePartialDraft([])).toThrow('draft must be an object');
  });

  it('rejects unsupported draft versions', () => {
    expect(() => parsePartialDraft({ version: 999 })).toThrow('Unsupported draft version');
  });

  it('rejects invalid step2.mode values', () => {
    expect(() =>
      parsePartialDraft({
        step2: { mode: 'invalid-mode' },
      }),
    ).toThrow("step2.mode must be 'ai' or 'template'");
  });

  it('rejects invalid image generation modes', () => {
    expect(() =>
      parsePartialDraft({
        step5: { autoGenerateLogo: true, imageGenerationMode: 'ultra' },
      }),
    ).toThrow("step5.imageGenerationMode must be 'none', 'standard', or 'advanced'");
  });

  it('rejects invalid publish metadata types', () => {
    expect(() =>
      parsePartialDraft({
        publishedThemeId: 'not-a-number',
      }),
    ).toThrow('publishedThemeId must be a finite number');

    expect(() =>
      parsePartialDraft({
        previewUrl: 42,
      }),
    ).toThrow('previewUrl must be a string');
  });
});
