import { beforeEach, describe, expect, it, vi } from 'vitest';

import { generateStoreHandler } from '../generate-store';

const mockLayout = {
  sections: [
    { type: 'hero', settings: { heading: 'Welcome', image_url: 'https://cdn.example/hero.jpg' } },
    { type: 'featured_products', settings: { title: 'Featured' } },
  ],
  order: ['hero_1', 'featured_products_1'],
};

const sessionId = '22222222-2222-4222-8222-222222222222';
const shopId = 'test-shop.myshopify.com';

const prismaMocks = vi.hoisted(() => ({
  storeBuilderSessions: {
    findUnique: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn(),
  },
  shops: {
    findUnique: vi.fn(),
  },
}));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    storeBuilderSessions: prismaMocks.storeBuilderSessions,
    shops: prismaMocks.shops,
    $transaction: vi.fn(
      async (fn: (tx: typeof prismaMocks) => Promise<unknown>) =>
        fn({
          storeBuilderSessions: prismaMocks.storeBuilderSessions,
          shops: prismaMocks.shops,
        }),
    ),
  },
}));

vi.mock('@/lib/ai/gemini.server', () => ({
  generateShopifyLayout: vi.fn(async () => mockLayout),
}));

vi.mock('@/lib/ai/image.server', () => ({
  generateSectionImages: vi.fn(async (layout: typeof mockLayout) => layout),
}));

vi.mock('@/lib/shopify-theme-deploy', () => ({
  resolveShopAccessToken: vi.fn(() => 'shpat_test_token'),
  publishLayoutToShopify: vi.fn(async () => ({
    themeId: 987654,
    assetKey: 'templates/index.json',
    shopDomain: shopId,
    previewUrl: `https://${shopId}/?preview_theme_id=987654`,
  })),
}));

describe('generateStoreHandler', () => {
  const baseDraft = {
    version: 1,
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
    step5: { autoGenerateLogo: true, imageGenerationMode: 'standard' },
  };

  beforeEach(() => {
    vi.clearAllMocks();

    prismaMocks.storeBuilderSessions.findUnique
      .mockResolvedValueOnce({
        session_id: sessionId,
        shop_id: shopId,
        status: 'generating',
        draft: baseDraft,
      })
      .mockResolvedValue({
        session_id: sessionId,
        shop_id: shopId,
        status: 'generating',
        draft: {
          ...baseDraft,
          generatedLayout: mockLayout,
        },
      });

    prismaMocks.storeBuilderSessions.update.mockResolvedValue({
      session_id: sessionId,
      shop_id: shopId,
      status: 'completed',
      updated_at: new Date('2026-06-19T12:00:00.000Z'),
    });
    prismaMocks.storeBuilderSessions.updateMany.mockResolvedValue({ count: 1 });
    prismaMocks.shops.findUnique.mockResolvedValue({
      token: 'encrypted-token',
      shop_url: shopId,
    });
  });

  it('runs the full pipeline and completes the session with preview metadata', async () => {
    const step = {
      run: vi.fn(async (_name: string, fn: () => Promise<unknown>) => fn()),
    };

    const result = await generateStoreHandler({
      event: { data: { shopId, sessionId } },
      step,
    });

    const { publishLayoutToShopify } = await import('@/lib/shopify-theme-deploy');

    expect(step.run).toHaveBeenCalledWith('Publish to Shopify', expect.any(Function));
    expect(publishLayoutToShopify).toHaveBeenCalledWith(
      shopId,
      'shpat_test_token',
      mockLayout,
    );

    expect(prismaMocks.storeBuilderSessions.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { session_id: sessionId },
        data: expect.objectContaining({
          status: 'completed',
          draft: expect.objectContaining({
            previewUrl: `https://${shopId}/?preview_theme_id=987654`,
            publishedThemeId: 987654,
          }),
        }),
      }),
    );

    expect(result.publish).toMatchObject({
      success: true,
      themeId: 987654,
      previewUrl: `https://${shopId}/?preview_theme_id=987654`,
    });
  });

  it('marks the session failed when layout generation throws', async () => {
    prismaMocks.storeBuilderSessions.findUnique.mockReset();
    prismaMocks.storeBuilderSessions.findUnique.mockResolvedValue({
      session_id: sessionId,
      shop_id: shopId,
      status: 'generating',
      draft: baseDraft,
    });

    const { generateShopifyLayout } = await import('@/lib/ai/gemini.server');
    vi.mocked(generateShopifyLayout).mockRejectedValueOnce(new Error('Gemini unavailable'));

    const step = {
      run: vi.fn(async (name: string, fn: () => Promise<unknown>) => {
        if (name === 'mark-failed') {
          return fn();
        }

        return fn();
      }),
    };

    await expect(
      generateStoreHandler({
        event: { data: { shopId, sessionId } },
        step,
      }),
    ).rejects.toThrow('Gemini unavailable');

    expect(prismaMocks.storeBuilderSessions.updateMany).toHaveBeenCalledWith({
      where: { session_id: sessionId, shop_id: shopId },
      data: { status: 'failed' },
    });
  });
});
