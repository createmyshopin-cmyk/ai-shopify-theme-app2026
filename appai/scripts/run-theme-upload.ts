import { loadEnvConfig } from '@next/env';
import * as path from 'path';

// Load environment variables from appai root directory where they are defined
loadEnvConfig(path.join(__dirname, '..'));

import { readThemeFilesRecursively } from '../lib/theme-uploader/file-reader';
import { ShopifyGraphQLService } from '../lib/theme-uploader/shopify-graphql';
import {
  queueThemeUpload,
  startThemeUploadWorker,
  themeUploadQueue
} from '../lib/theme-uploader/queue-setup';

const SHOPIFY_API_VERSION = '2026-04';

async function createEmptyDraftThemeViaRest(
  shopId: string,
  accessToken: string,
  name: string,
): Promise<string> {
  const normalizedShop = shopId
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/$/, '');

  const response = await fetch(
    `https://${normalizedShop}/admin/api/${SHOPIFY_API_VERSION}/themes.json`,
    {
      method: 'POST',
      headers: {
        'X-Shopify-Access-Token': accessToken,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        theme: {
          name,
          role: 'unpublished',
        },
      }),
    },
  );

  const body = await response.text();
  if (!response.ok) {
    throw new Error(`Failed to create draft theme (${response.status}): ${body}`);
  }

  const payload = JSON.parse(body) as { theme?: { id?: number } };
  if (!payload.theme?.id) {
    throw new Error('Theme creation succeeded but returned no theme ID.');
  }

  return String(payload.theme.id);
}

async function run() {
  const shopId = process.env.SHOPIFY_SHOP_ID;
  const accessToken = process.env.SHOPIFY_ACCESS_TOKEN;
  let themeId = process.env.SHOPIFY_THEME_ID;
  const themeFolderPath = process.argv[2]; // Path to local theme folder passed as CLI argument

  if (!shopId || !accessToken) {
    console.error('Error: SHOPIFY_SHOP_ID and SHOPIFY_ACCESS_TOKEN environment variables must be defined.');
    console.log('Please define them in your environment or .env file.');
    process.exit(1);
  }

  if (!themeFolderPath) {
    console.error('Error: Please specify the path to the local theme folder.');
    console.log('Usage: npx tsx appai/scripts/run-theme-upload.ts <path-to-theme-folder>');
    process.exit(1);
  }

  const resolvedThemePath = path.resolve(themeFolderPath);
  console.log(`Scanning theme folder: ${resolvedThemePath}`);

  let files;
  try {
    files = readThemeFilesRecursively(resolvedThemePath);
    console.log(`Found ${files.length} valid Shopify theme files to upload.`);
  } catch (err: any) {
    console.error(`Error reading theme files: ${err.message}`);
    process.exit(1);
  }

  if (files.length === 0) {
    console.error('No theme files found to upload in layout/, sections/, snippets/, templates/, config/, or assets/.');
    process.exit(1);
  }

  const shopifyService = new ShopifyGraphQLService({
    shopId,
    accessToken,
  });

  // Check if themeId is provided; if not, create an empty draft theme via REST.
  if (!themeId) {
    console.log('No SHOPIFY_THEME_ID specified. Creating a new empty draft theme...');
    try {
      themeId = await createEmptyDraftThemeViaRest(shopId, accessToken, 'Base Draft Theme');
      console.log(`Created new draft theme with ID: ${themeId}`);
    } catch (err: any) {
      console.error(`Error creating theme: ${err.message}`);
      process.exit(1);
    }
  } else {
    // Validate if the provided theme exists.
    console.log(`Checking if theme ${themeId} exists...`);
    const exists = await shopifyService.themeExists(themeId);
    if (!exists) {
      console.log(`Theme ID ${themeId} does not exist or access is unauthorized. Creating a new draft theme...`);
      try {
        themeId = await createEmptyDraftThemeViaRest(shopId, accessToken, 'Base Draft Theme');
        console.log(`Created new draft theme with ID: ${themeId}`);
      } catch (err: any) {
        console.error(`Error creating theme: ${err.message}`);
        process.exit(1);
      }
    } else {
      console.log(`Theme ID ${themeId} verified.`);
    }
  }

  // Start the BullMQ worker.
  console.log('Starting BullMQ theme upload worker...');
  const worker = startThemeUploadWorker();

  // Enqueue all files for upload.
  console.log('Enqueuing files in BullMQ...');
  const jobIds = await queueThemeUpload({
    shopId,
    accessToken,
    themeId,
    files,
  });
  console.log(`Enqueued ${jobIds.length} batch upload jobs. Job IDs:`, jobIds);

  // Monitor the queue and wait for completion.
  const checkInterval = setInterval(async () => {
    const activeCount = await themeUploadQueue.getActiveCount();
    const waitingCount = await themeUploadQueue.getWaitingCount();
    const delayedCount = await themeUploadQueue.getDelayedCount();
    const totalRemaining = activeCount + waitingCount + delayedCount;

    console.log(`[Queue Status] Active: ${activeCount}, Waiting: ${waitingCount}, Delayed: ${delayedCount}, Remaining: ${totalRemaining}`);

    if (totalRemaining === 0) {
      console.log('All upload jobs processed successfully!');
      clearInterval(checkInterval);
      await worker.close();
      await themeUploadQueue.close();
      process.exit(0);
    }
  }, 2000);
}

run().catch((err) => {
  console.error('Fatal execution error:', err);
  process.exit(1);
});