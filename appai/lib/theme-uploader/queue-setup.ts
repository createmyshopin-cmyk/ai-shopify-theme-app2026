import { Queue, Worker, Job, ConnectionOptions } from 'bullmq';
import { ShopifyGraphQLService } from './shopify-graphql';
import { ThemeFile } from './file-reader';

// Name of the queue
export const THEME_UPLOAD_QUEUE_NAME = 'theme-file-upload';

// Helper to parse REDIS_URL into ConnectionOptions
export function getRedisConnection(): ConnectionOptions {
  const redisUrl = process.env.REDIS_URL || 'redis://127.0.0.1:6379';
  try {
    const parsed = new URL(redisUrl);
    return {
      host: parsed.hostname || '127.0.0.1',
      port: parsed.port ? parseInt(parsed.port, 10) : 6379,
      username: parsed.username || undefined,
      password: parsed.password || undefined,
    };
  } catch {
    return {
      host: '127.0.0.1',
      port: 6379,
    };
  }
}

// Initialize Queue
const connection = getRedisConnection();
export const themeUploadQueue = new Queue(THEME_UPLOAD_QUEUE_NAME, {
  connection,
  defaultJobOptions: {
    attempts: 3, // Retry failed jobs up to 3 times
    backoff: {
      type: 'exponential',
      delay: 2000, // Wait 2s, 4s, 8s...
    },
    removeOnComplete: true, // Clean up completed jobs
    removeOnFail: false, // Keep failed jobs for debugging
  },
});

export interface UploadJobData {
  shopId: string;
  accessToken: string;
  themeId: string;
  files: ThemeFile[];
}

// Function to chunk array into smaller arrays
export function chunkArray<T>(array: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < array.length; i += size) {
    chunks.push(array.slice(i, i + size));
  }
  return chunks;
}

/**
 * Enqueue a set of theme files for upload.
 * It automatically splits files into batches of 50 (Shopify GraphQL limit)
 * and adds them to the BullMQ queue.
 *
 * @returns Array of enqueued job IDs.
 */
export async function queueThemeUpload(params: {
  shopId: string;
  accessToken: string;
  themeId: string;
  files: ThemeFile[];
}): Promise<string[]> {
  const fileChunks = chunkArray(params.files, 50);
  const jobIds: string[] = [];

  for (let i = 0; i < fileChunks.length; i++) {
    const chunk = fileChunks[i];
    const job = await themeUploadQueue.add(
      `upload-batch-${i + 1}`,
      {
        shopId: params.shopId,
        accessToken: params.accessToken,
        themeId: params.themeId,
        files: chunk,
      } as UploadJobData,
      {
        // Add a slight delay between enqueued jobs to spread the load
        delay: i * 500,
      }
    );
    if (job.id) {
      jobIds.push(job.id);
    }
  }

  return jobIds;
}

/**
 * Initializes and starts the worker to process the upload jobs sequentially.
 */
export function startThemeUploadWorker(): Worker {
  const connectionOptions = getRedisConnection();

  const worker = new Worker<UploadJobData>(
    THEME_UPLOAD_QUEUE_NAME,
    async (job: Job<UploadJobData>) => {
      const { shopId, accessToken, themeId, files } = job.data;

      console.log(`[Worker] Job ${job.id} started. Uploading ${files.length} files to theme ${themeId} on store ${shopId}...`);

      const shopifyService = new ShopifyGraphQLService({
        shopId,
        accessToken,
      });

      try {
        const result = await shopifyService.themeFilesUpsert(themeId, files);
        console.log(`[Worker] Job ${job.id} completed. Successfully uploaded ${result.length} files.`);
      } catch (error: any) {
        console.error(`[Worker] Job ${job.id} failed: ${error.message}`);
        throw error; // Re-throw to trigger BullMQ retry / fail state
      }
    },
    {
      // Worker connection must have maxRetriesPerRequest: null
      connection: {
        ...connectionOptions,
        maxRetriesPerRequest: null,
      },
      // Concurrency 1 ensures sequential processing of jobs
      concurrency: 1,
      // BullMQ limiter to handle Shopify API rate limits gently
      limiter: {
        max: 2, // process max 2 jobs (up to 100 files total)
        duration: 1000, // per 1 second
      },
    }
  );

  worker.on('failed', (job, err) => {
    console.error(`[Worker] Job ${job?.id} failed with error:`, err);
  });

  return worker;
}