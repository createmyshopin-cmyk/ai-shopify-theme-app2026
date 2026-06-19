import type { Prisma } from '@prisma/client';

import { inngest } from '@/app/inngest/client';
import { generateShopifyLayout } from '@/lib/ai/gemini.server';
import { generateSectionImages } from '@/lib/ai/image.server';
import {
  createEmptyDraft,
  isStoreBuilderDraft,
  mergeDraft,
  type GeneratedShopifyLayout,
  type SelectedProduct,
} from '@/lib/store-builder-draft';
import { prisma } from '@/lib/prisma';
import {
  publishLayoutToShopify,
  resolveShopAccessToken,
  ShopifyThemeDeployError,
} from '@/lib/shopify-theme-deploy';

async function markSessionFailed(sessionId: string, shopId: string): Promise<void> {
  await prisma.storeBuilderSessions.updateMany({
    where: { session_id: sessionId, shop_id: shopId },
    data: { status: 'failed' },
  });
}

function extractImageUrls(layout: GeneratedShopifyLayout): string[] {
  return layout.sections
    .map((section) => section.settings.image_url)
    .filter((url): url is string => Boolean(url));
}

export const generateStoreHandler = async ({
  event,
  step,
}: {
  event: { data: { shopId: string; sessionId: string } };
  step: {
    run: <T>(id: string, fn: () => Promise<T>) => Promise<T>;
  };
}) => {
  const { shopId, sessionId } = event.data;

  try {
    const session = await step.run('load-session', async () => {
      const record = await prisma.storeBuilderSessions.findUnique({
        where: { session_id: sessionId },
      });

      if (!record) {
        throw new Error(`Store builder session '${sessionId}' was not found.`);
      }

      if (record.shop_id !== shopId) {
        throw new Error(
          `Store builder session '${sessionId}' does not belong to shop '${shopId}'.`,
        );
      }

      return {
        sessionId: record.session_id,
        shopId: record.shop_id,
        status: record.status,
        draft: record.draft,
      };
    });

    await step.run('load-shop-token', async () => {
      const shop = await prisma.shops.findUnique({
        where: { shop_id: shopId },
        select: { token: true, shop_url: true },
      });

      if (!shop?.token) {
        throw new Error(
          `No Shopify offline session found for shop '${shopId}'. Re-authenticate the app.`,
        );
      }

      return {
        shopId,
        shopUrl: shop.shop_url,
        hasToken: true,
      };
    });

    await step.run('Generate AI Layout', async () => {
      const draft = isStoreBuilderDraft(session.draft)
        ? session.draft
        : createEmptyDraft();
      const products: SelectedProduct[] = draft.step1?.products ?? [];

      const generatedLayout = await generateShopifyLayout(draft, products);
      const updatedDraft = mergeDraft(draft, { generatedLayout });

      await prisma.storeBuilderSessions.update({
        where: { session_id: sessionId },
        data: {
          draft: updatedDraft as unknown as Prisma.InputJsonValue,
        },
      });

      return generatedLayout;
    });

    const layoutWithImages = await step.run('Generate AI Images', async () => {
      const record = await prisma.storeBuilderSessions.findUnique({
        where: { session_id: sessionId },
      });

      if (!record) {
        throw new Error(`Store builder session '${sessionId}' was not found.`);
      }

      const draft = isStoreBuilderDraft(record.draft)
        ? record.draft
        : createEmptyDraft();

      const layout = draft.generatedLayout;

      if (!layout) {
        throw new Error(
          'Missing generatedLayout on session draft before image generation.',
        );
      }

      const enrichedLayout = await generateSectionImages(layout, draft);
      const updatedDraft = mergeDraft(draft, { generatedLayout: enrichedLayout });

      await prisma.storeBuilderSessions.update({
        where: { session_id: sessionId },
        data: {
          draft: updatedDraft as unknown as Prisma.InputJsonValue,
        },
      });

      return enrichedLayout;
    });

    const publish = await step.run('Publish to Shopify', async () => {
      const shop = await prisma.shops.findUnique({
        where: { shop_id: shopId },
        select: { token: true },
      });

      if (!shop?.token) {
        throw new Error(
          `No Shopify offline session found for shop '${shopId}'. Re-authenticate the app.`,
        );
      }

      const accessToken = resolveShopAccessToken(shop.token);

      let result: Awaited<ReturnType<typeof publishLayoutToShopify>>;

      try {
        console.log('[DEBUG] Starting Shopify Publish...', {
          shopId,
          sessionId,
          sectionCount: layoutWithImages.sections.length,
        });

        result = await publishLayoutToShopify(shopId, accessToken, layoutWithImages);

        console.log('[DEBUG] Shopify Publish SUCCESS!', {
          shopId,
          sessionId,
          themeId: result.themeId,
          assetKey: result.assetKey,
          previewUrl: result.previewUrl,
        });
      } catch (error: unknown) {
        const message = error instanceof Error ? error.message : String(error);

        console.error('[CRITICAL ERROR] Shopify Publish FAILED:', message);

        if (
          error &&
          typeof error === 'object' &&
          'response' in error &&
          error.response &&
          typeof error.response === 'object' &&
          'data' in error.response
        ) {
          console.error(
            'Response details:',
            JSON.stringify((error.response as { data?: unknown }).data, null, 2),
          );
        }

        if (error instanceof ShopifyThemeDeployError) {
          console.error('[CRITICAL ERROR] Shopify deploy context:', {
            statusCode: error.statusCode,
            endpoint: error.endpoint,
            shopId: error.shopId,
            responseBody: error.responseBody,
          });
        }

        if (error instanceof Error && error.stack) {
          console.error('[CRITICAL ERROR] Stack trace:', error.stack);
        }

        throw error;
      }

      console.log('[generate-store] Persisting completed session: starting', {
        shopId,
        sessionId,
      });

      const updatedSession = await prisma.$transaction(async (tx) => {
        const record = await tx.storeBuilderSessions.findUnique({
          where: { session_id: sessionId },
        });

        if (!record) {
          throw new Error(`Store builder session '${sessionId}' was not found.`);
        }

        if (record.shop_id !== shopId) {
          throw new Error(
            `Store builder session '${sessionId}' does not belong to shop '${shopId}'.`,
          );
        }

        const draft = isStoreBuilderDraft(record.draft)
          ? record.draft
          : createEmptyDraft();

        const updatedDraft = mergeDraft(draft, {
          publishedThemeId: result.themeId,
          previewUrl: result.previewUrl,
        });

        return tx.storeBuilderSessions.update({
          where: { session_id: sessionId },
          data: {
            draft: updatedDraft as unknown as Prisma.InputJsonValue,
            status: 'completed',
          },
        });
      });

      console.log('[generate-store] Persisting completed session: finished', {
        shopId,
        sessionId,
        status: updatedSession.status,
        updatedAt: updatedSession.updated_at.toISOString(),
      });

      return {
        success: true,
        shopId,
        sessionId,
        themeId: result.themeId,
        assetKey: result.assetKey,
        previewUrl: result.previewUrl,
        sectionCount: layoutWithImages.sections.length,
        imageUrls: extractImageUrls(layoutWithImages),
        sessionStatus: updatedSession.status,
      };
    });

    await step.run('mark-completed', async () => {
      const result = await prisma.storeBuilderSessions.updateMany({
        where: { session_id: sessionId, status: { not: 'completed' } },
        data: { status: 'completed' },
      });

      console.log('[generate-store] mark-completed safeguard', {
        sessionId,
        updatedCount: result.count,
      });
    });

    return { sessionId, shopId, layout: layoutWithImages, publish };
  } catch (error) {
    await step.run('mark-failed', async () => {
      await markSessionFailed(sessionId, shopId);
    });

    throw error;
  }
};

export const generateStore = inngest.createFunction(
  {
    id: 'generate-store-builder',
    name: 'Generate Store Builder',
    triggers: { event: 'store.builder.generate' },
    timeouts: {
      finish: '3m',
    },
  },
  generateStoreHandler,
);
