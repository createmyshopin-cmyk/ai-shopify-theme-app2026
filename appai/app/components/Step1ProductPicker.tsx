'use client';

import type { Product } from '@shopify/app-bridge-types';
import { useCallback, useState } from 'react';

import { useAppBridgeReady } from '@/lib/hooks/useAppBridgeReady';
import { useSaveRequestGuard } from '@/lib/hooks/useSaveRequestGuard';
import { isAbortError } from '@/lib/is-abort-error';
import { isAppBridgeError } from '@/lib/is-app-bridge-error';
import {
  Banner,
  BlockStack,
  Button,
  Card,
  InlineStack,
  ResourceList,
  Spinner,
  Text,
  Thumbnail,
} from '@shopify/polaris';
import { ProductIcon } from '@shopify/polaris-icons';

import {
  STORE_BUILDER_DRAFT_VERSION,
  type SelectedProduct,
  type StoreBuilderDraft,
} from '@/lib/store-builder-draft';

interface Step1ProductPickerProps {
  shopId: string;
  sessionId: string | null;
  onComplete: (sessionId: string, products: SelectedProduct[]) => void;
}

function formatVariantPrice(price: Product['variants'][number]['price']): string {
  if (price === null || price === undefined) {
    return '';
  }

  if (typeof price === 'string' || typeof price === 'number') {
    return String(price);
  }

  if (typeof price === 'object' && 'amount' in price) {
    const amount = (price as { amount?: string | number }).amount;
    return amount !== undefined ? String(amount) : '';
  }

  return String(price);
}

function mapPickerProduct(product: Product): SelectedProduct {
  const featured = product.images[0];

  return {
    id: product.id,
    title: product.title,
    handle: product.handle,
    featuredImage: featured
      ? {
          url: featured.originalSrc,
          altText: featured.altText ?? undefined,
        }
      : undefined,
    variants: product.variants
      .filter((variant): variant is typeof variant & { id: string } => Boolean(variant.id))
      .map((variant) => ({
        id: variant.id,
        title: variant.displayName ?? variant.title ?? 'Default',
        price: formatVariantPrice(variant.price),
        sku: variant.sku ?? undefined,
      })),
  };
}

export function Step1ProductPicker({
  shopId,
  sessionId,
  onComplete,
}: Step1ProductPickerProps) {
  const { shopify, ready: appBridgeReady, timedOut: appBridgeTimedOut, missingEmbeddedContext } =
    useAppBridgeReady();
  const beginSave = useSaveRequestGuard();
  const [selectedProducts, setSelectedProducts] = useState<SelectedProduct[]>([]);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [appBridgeError, setAppBridgeError] = useState(false);

  const openProductPicker = useCallback(async () => {
    if (!shopId) {
      setAppBridgeError(true);
      return;
    }

    setErrorMessage(null);
    setAppBridgeError(false);

    if (!shopify) {
      setAppBridgeError(true);
      return;
    }

    try {
      const selection = await shopify.resourcePicker({
        type: 'product',
        multiple: true,
        action: 'select',
        filter: {
          variants: true,
          draft: false,
          archived: false,
        },
      });

      if (!selection || selection.length === 0) {
        return;
      }

      const products = selection.map((item) => mapPickerProduct(item as Product));
      setSelectedProducts(products);
    } catch (error) {
      if (isAppBridgeError(error)) {
        setAppBridgeError(true);
        return;
      }

      console.error('[Step1ProductPicker] resourcePicker failed:', error);
      setErrorMessage(
        error instanceof Error ? error.message : 'Failed to open product picker',
      );
    }
  }, [shopId, shopify]);

  const handleContinue = useCallback(async () => {
    if (!shopId || selectedProducts.length === 0 || isSaving) {
      return;
    }

    setErrorMessage(null);
    setIsSaving(true);
    const { signal, isStale } = beginSave();

    const draft: StoreBuilderDraft = {
      version: STORE_BUILDER_DRAFT_VERSION,
      step1: {
        products: selectedProducts,
        primaryProductId: selectedProducts[0]?.id,
      },
    };

    try {
      const response = await fetch('/api/builder/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal,
        body: JSON.stringify({
          shop: shopId,
          shopId,
          sessionId: sessionId ?? undefined,
          current_step: 2,
          status: 'draft',
          draft,
        }),
      });

      const body = (await response.json().catch(() => null)) as {
        error?: string;
        sessionId?: string;
      } | null;

      if (!response.ok) {
        throw new Error(body?.error ?? 'Failed to save builder session');
      }

      if (!body?.sessionId) {
        throw new Error('Builder session ID was not returned');
      }

      if (isStale()) {
        return;
      }

      onComplete(body.sessionId, selectedProducts);
    } catch (error) {
      if (isAbortError(error)) {
        return;
      }

      console.error('[Step1ProductPicker] save session failed:', error);
      setErrorMessage(
        error instanceof Error ? error.message : 'Failed to save selected products',
      );
    } finally {
      setIsSaving(false);
    }
  }, [shopId, selectedProducts, isSaving, sessionId, onComplete, beginSave]);

  const canContinue = selectedProducts.length > 0 && Boolean(shopId) && !isSaving;

  return (
    <Card>
      <BlockStack gap="400">
        <BlockStack gap="100">
          <Text as="h2" variant="headingMd">
            Step 1 — Select products
          </Text>
          <Text as="p" tone="subdued">
            Choose the products your storefront will feature. You can select multiple items
            from your catalog.
          </Text>
        </BlockStack>

        {errorMessage && (
          <Banner tone="critical" onDismiss={() => setErrorMessage(null)}>
            {errorMessage}
          </Banner>
        )}

        {appBridgeError && (
          <Banner tone="warning" onDismiss={() => setAppBridgeError(false)}>
            App Bridge not detected. Please open this app inside the Shopify Admin to
            select products.
          </Banner>
        )}

        {!appBridgeReady && !appBridgeTimedOut && !appBridgeError && (
          <InlineStack gap="200" blockAlign="center">
            <Spinner size="small" />
            <Text as="span" tone="subdued">
              Connecting to Shopify admin…
            </Text>
          </InlineStack>
        )}

        {appBridgeTimedOut && !appBridgeReady && !appBridgeError && (
          <Banner tone="warning">
            {missingEmbeddedContext
              ? 'Open this app from Shopify admin (Apps → theme ai). The product picker needs the embedded shop and host parameters from that URL.'
              : 'App Bridge did not load. Refresh from Shopify admin, or check the browser console for app-bridge.js errors.'}
          </Banner>
        )}

        <InlineStack gap="300" blockAlign="center">
          <Button
            onClick={openProductPicker}
            disabled={!shopId || isSaving}
          >
            Select products
          </Button>
          {isSaving && <Spinner size="small" />}
        </InlineStack>

        {selectedProducts.length > 0 ? (
          <ResourceList
            resourceName={{ singular: 'product', plural: 'products' }}
            items={selectedProducts}
            renderItem={(product) => {
              const media = product.featuredImage?.url ? (
                <Thumbnail
                  source={product.featuredImage.url}
                  alt={product.featuredImage.altText ?? product.title}
                />
              ) : (
                <Thumbnail source={ProductIcon} alt={product.title} />
              );

              return (
                <ResourceList.Item
                  key={product.id}
                  id={product.id}
                  media={media}
                  accessibilityLabel={product.title}
                  onClick={() => undefined}
                >
                  <Text as="span" variant="bodyMd" fontWeight="semibold">
                    {product.title}
                  </Text>
                  <div>
                    <Text as="span" tone="subdued" variant="bodySm">
                      {product.handle} · {product.variants.length} variant
                      {product.variants.length === 1 ? '' : 's'}
                    </Text>
                  </div>
                </ResourceList.Item>
              );
            }}
          />
        ) : (
          <Text as="p" tone="subdued">
            No products selected yet.
          </Text>
        )}

        <InlineStack align="end">
          <Button
            variant="primary"
            onClick={handleContinue}
            loading={isSaving}
            disabled={!canContinue}
          >
            Continue to mode selection
          </Button>
        </InlineStack>
      </BlockStack>
    </Card>
  );
}
