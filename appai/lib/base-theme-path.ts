import { resolve } from 'path';

/**
 * Canonical absolute path to the local Horizon / custom base theme on disk.
 * Resolved from the Next.js app root (`appai/`), sibling to `base theme/`.
 */
export const BASE_THEME_DIR = resolve(process.cwd(), '../base theme');

export const BASE_THEME_INDEX_TEMPLATE_KEY = 'templates/index.json';

/** Asset used to detect whether the full local base theme was already deployed. */
export const BASE_THEME_DEPLOY_MARKER_KEY = 'sections/editorial-hero.liquid';
