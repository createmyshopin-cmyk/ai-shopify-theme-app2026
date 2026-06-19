/**
 * horizon-preview-baseline.ts
 *
 * Loads core Horizon Pro snippets and stylesheets from the local base theme so
 * AI preview themes can render generated sections (spacing-style, base.css, etc.).
 */

import { readFile } from 'fs/promises';
import { join } from 'path';

import { BASE_THEME_DIR } from '@/lib/base-theme-path';

/** Shopify asset keys required for Horizon-compatible section previews. */
export const HORIZON_PREVIEW_BASELINE_ASSET_KEYS = [
  'snippets/spacing-style.liquid',
  'assets/base.css',
  'assets/overflow-list.css',
  'assets/product-card-card-2.css',
] as const;

export interface HorizonBaselineAsset {
  key: string;
  value: string;
}

/**
 * Reads baseline Horizon files from disk. Missing files are skipped with a warning.
 */
export async function loadHorizonPreviewBaselineAssets(): Promise<HorizonBaselineAsset[]> {
  const assets: HorizonBaselineAsset[] = [];

  for (const key of HORIZON_PREVIEW_BASELINE_ASSET_KEYS) {
    const filePath = join(BASE_THEME_DIR, ...key.split('/'));
    try {
      const value = await readFile(filePath, 'utf-8');
      assets.push({ key, value });
    } catch (err) {
      console.warn(
        `[horizon-preview-baseline] Could not read "${key}" from ${BASE_THEME_DIR}:`,
        err instanceof Error ? err.message : err,
      );
    }
  }

  return assets;
}

/**
 * Reads a Horizon Pro section liquid file from the local base theme.
 * Returns null when the section file does not exist on disk.
 */
export async function loadHorizonSectionLiquidFromDisk(
  sectionType: string,
): Promise<string | null> {
  const normalized = sectionType.trim().toLowerCase();
  if (!normalized) return null;

  const filePath = join(BASE_THEME_DIR, 'sections', `${normalized}.liquid`);
  try {
    return await readFile(filePath, 'utf-8');
  } catch (err) {
    console.warn(
      `[horizon-preview-baseline] Could not read section "${normalized}.liquid" from ${BASE_THEME_DIR}:`,
      err instanceof Error ? err.message : err,
    );
    return null;
  }
}
