import { readThemeFilesRecursively, type ThemeFile } from '@/lib/theme-uploader/file-reader';
import { ShopifyGraphQLService } from '@/lib/theme-uploader/shopify-graphql';
import { chunkArray } from '@/lib/theme-uploader/queue-setup';
import {
  BASE_THEME_DEPLOY_MARKER_KEY,
  BASE_THEME_DIR,
  BASE_THEME_INDEX_TEMPLATE_KEY,
} from '@/lib/base-theme-path';

function encodeThemeText(content: string): string {
  return Buffer.from(content, 'utf-8').toString('base64');
}

/**
 * Loads all Shopify theme files from the local base theme directory.
 * Optionally overrides `templates/index.json` with AI-generated layout JSON.
 */
export function buildBaseThemeFileBundle(indexJsonContent?: string): ThemeFile[] {
  console.log(`[base-theme-deploy] Reading local base theme directory: ${BASE_THEME_DIR}`);

  const files = readThemeFilesRecursively(BASE_THEME_DIR);

  if (indexJsonContent !== undefined) {
    const encodedIndex = encodeThemeText(indexJsonContent);
    const existingIndex = files.find(
      (file) => file.filename === BASE_THEME_INDEX_TEMPLATE_KEY,
    );

    if (existingIndex) {
      existingIndex.content = encodedIndex;
      console.log(
        `[base-theme-deploy] Injected AI layout into ${BASE_THEME_INDEX_TEMPLATE_KEY} (${indexJsonContent.length} chars).`,
      );
    } else {
      files.push({
        filename: BASE_THEME_INDEX_TEMPLATE_KEY,
        content: encodedIndex,
      });
      console.log(
        `[base-theme-deploy] Added AI layout as new ${BASE_THEME_INDEX_TEMPLATE_KEY}.`,
      );
    }
  }

  console.log(`[base-theme-deploy] Prepared ${files.length} files from local base theme.`);
  return files;
}

/**
 * Uploads the full local base theme to a Shopify theme via GraphQL `themeFilesUpsert`
 * (batched). This replaces generic Dawn/Horizon bootstrap uploads.
 */
export async function deployFullLocalBaseTheme(params: {
  shopId: string;
  accessToken: string;
  themeId: number;
  indexJsonContent?: string;
}): Promise<{ fileCount: number; batchCount: number; baseThemeDir: string }> {
  const files = buildBaseThemeFileBundle(params.indexJsonContent);

  if (files.length === 0) {
    throw new Error(
      `No theme files found under local base theme directory: ${BASE_THEME_DIR}`,
    );
  }

  const shopify = new ShopifyGraphQLService({
    shopId: params.shopId,
    accessToken: params.accessToken,
  });

  const batches = chunkArray(files, 50);
  console.log(
    `[base-theme-deploy] Uploading ${files.length} files in ${batches.length} batch(es) to theme ${params.themeId}...`,
  );

  for (let index = 0; index < batches.length; index += 1) {
    const batch = batches[index];
    console.log(
      `[base-theme-deploy] Batch ${index + 1}/${batches.length}: uploading ${batch.length} files...`,
    );
    await shopify.themeFilesUpsert(String(params.themeId), batch);
  }

  console.log(
    `[base-theme-deploy] Finished uploading local base theme from ${BASE_THEME_DIR} to theme ${params.themeId}.`,
  );

  return {
    fileCount: files.length,
    batchCount: batches.length,
    baseThemeDir: BASE_THEME_DIR,
  };
}

export async function isLocalBaseThemeDeployed(params: {
  shopId: string;
  accessToken: string;
  themeId: number;
}): Promise<boolean> {
  try {
    const shopify = new ShopifyGraphQLService({
      shopId: params.shopId,
      accessToken: params.accessToken,
    });
    return shopify.themeAssetExists(params.themeId, BASE_THEME_DEPLOY_MARKER_KEY);
  } catch (error) {
    console.warn('[base-theme-deploy] Could not verify base theme deployment marker:', error);
    return false;
  }
}
