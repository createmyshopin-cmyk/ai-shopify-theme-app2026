'use client';

import { useCallback, useId, useState } from 'react';
import {
  Banner,
  BlockStack,
  Button,
  Card,
  Divider,
  FormLayout,
  InlineStack,
  Spinner,
  Text,
  TextField,
} from '@shopify/polaris';
import { ExternalIcon, MagicIcon, UploadIcon, ViewIcon } from '@shopify/polaris-icons';

import { PreviewRenderer } from '@/app/components/PreviewRenderer';
import type { ShopifyTemplateConfig } from '@/lib/shopify-layout';
import type { AiThemeSettings } from '@/lib/ai-theme-settings';

const DEFAULT_STOREFRONT =
  process.env.NEXT_PUBLIC_SHOPIFY_DEV_STORE ?? 'themeprov2.myshopify.com';

function resolveStorefrontDomain(shopId: string): string {
  if (!shopId) return DEFAULT_STOREFRONT;
  return shopId.includes('.') ? shopId : `${shopId}.myshopify.com`;
}

function buildLivePreviewTabUrl(shopDomain: string, previewThemeId: number): string {
  return `https://${shopDomain}/?preview_theme_id=${previewThemeId}`;
}

interface ThemeBuilderProps {
  shopId?: string;
}

interface SavePreviewResponse {
  preview_id: string;
  preview_theme_id: number;
  layout_config: ShopifyTemplateConfig | null;
  theme_settings: AiThemeSettings | null;
}

interface GenerateSectionResponse {
  key: string;
  value: string;
  sectionType: string;
  retrievedSections: Array<{
    sectionType: string;
    schemaName: string;
    category: string;
    score: number;
  }>;
  pushed?: boolean;
  pushError?: string;
  previewUrls?: {
    storePreview?: string;
  };
  error?: string;
}

export function ThemeBuilder({ shopId = '' }: ThemeBuilderProps) {
  const promptFieldId = useId();
  const previewTitleId = useId();
  const statusId = useId();
  const sectionPromptFieldId = useId();
  const sectionPreviewTitleId = useId();

  const [prompt, setPrompt] = useState('');
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [previewThemeId, setPreviewThemeId] = useState<number | null>(null);
  const [layoutConfig, setLayoutConfig] = useState<ShopifyTemplateConfig | null>(null);
  const [themeSettings, setThemeSettings] = useState<AiThemeSettings | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isPublishing, setIsPublishing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const [sectionPrompt, setSectionPrompt] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [generatedPreviewUrl, setGeneratedPreviewUrl] = useState<string | null>(null);
  const [generationError, setGenerationError] = useState<string | null>(null);
  const [lastSectionType, setLastSectionType] = useState<string | null>(null);
  const [sectionStorePreviewUrl, setSectionStorePreviewUrl] = useState<string | null>(null);

  const storefrontDomain = resolveStorefrontDomain(shopId);
  const hasPreview = layoutConfig !== null;
  const canGenerate = Boolean(prompt.trim()) && !isSaving && !isPublishing;
  const canPublish = Boolean(previewId) && !isSaving && !isPublishing;
  const canGenerateSection =
    Boolean(sectionPrompt.trim()) &&
    Boolean(previewThemeId) &&
    !isGenerating &&
    !isSaving &&
    !isPublishing;

  const handleGeneratePreview = useCallback(async () => {
    const trimmedPrompt = prompt.trim();
    if (!trimmedPrompt || isSaving) return;

    const shop = resolveStorefrontDomain(shopId);
    if (!shop) {
      setErrorMessage('Shop domain is missing. Open the app from Shopify Admin.');
      return;
    }

    setErrorMessage(null);
    setSuccessMessage(null);
    setIsSaving(true);
    setLayoutConfig(null);
    setThemeSettings(null);
    setPreviewId(null);
    setPreviewThemeId(null);

    try {
      const response = await fetch('/api/theme/save-preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: trimmedPrompt, shop }),
      });

      const data = (await response.json().catch(() => null)) as
        | (SavePreviewResponse & { error?: string })
        | null;

      if (!response.ok || !data) {
        throw new Error(data?.error ?? 'Failed to save preview');
      }

      if (!data.preview_theme_id) {
        throw new Error('Shopify preview theme ID was not returned');
      }

      setPreviewId(data.preview_id);
      setPreviewThemeId(data.preview_theme_id);
      setLayoutConfig(data.layout_config);
      setThemeSettings(data.theme_settings);
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : 'Failed to generate preview',
      );
    } finally {
      setIsSaving(false);
    }
  }, [prompt, isSaving, shopId]);

  const handlePublishToTheme = useCallback(async () => {
    if (!previewId || isPublishing) return;

    const shop = resolveStorefrontDomain(shopId);
    if (!shop) {
      setErrorMessage('Shop domain is missing. Open the app from Shopify Admin.');
      return;
    }

    setErrorMessage(null);
    setSuccessMessage(null);
    setIsPublishing(true);

    try {
      const response = await fetch('/api/theme/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ preview_id: previewId, shop }),
      });

      const body = (await response.json().catch(() => null)) as {
        error?: string;
        ok?: boolean;
      } | null;

      if (!response.ok) throw new Error(body?.error ?? 'Failed to publish theme');

      setSuccessMessage('Theme published successfully!');
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : 'Failed to publish theme',
      );
    } finally {
      setIsPublishing(false);
    }
  }, [previewId, isPublishing, shopId]);

  const handleOpenLivePreview = useCallback(() => {
    if (!previewThemeId) return;
    window.open(
      buildLivePreviewTabUrl(storefrontDomain, previewThemeId),
      '_blank',
      'noopener,noreferrer',
    );
  }, [previewThemeId, storefrontDomain]);

  const handleGenerateSection = useCallback(async () => {
    const trimmedPrompt = sectionPrompt.trim();
    if (!trimmedPrompt || isGenerating) return;

    const shopDomain = resolveStorefrontDomain(shopId);
    if (!shopDomain) {
      setGenerationError('Shop domain is missing. Open the app from Shopify Admin.');
      return;
    }

    if (!previewThemeId) {
      setGenerationError(
        'Generate a theme preview first — section upload requires an active preview theme ID.',
      );
      return;
    }

    setGenerationError(null);
    setGeneratedPreviewUrl(null);
    setLastSectionType(null);
    setSectionStorePreviewUrl(null);
    setIsGenerating(true);

    try {
      const response = await fetch('/api/theme/generate-section', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: trimmedPrompt,
          themeId: previewThemeId,
          shopDomain,
        }),
      });

      const data = (await response.json().catch(() => null)) as
        | (GenerateSectionResponse & { error?: string })
        | null;

      if (!response.ok || !data) {
        throw new Error(data?.error ?? 'Section generation failed');
      }

      if (!data.pushed) {
        throw new Error(
          data.pushError ??
            'Section was generated but could not be pushed to your Shopify preview theme.',
        );
      }

      const proxyPath = `/api/theme/section-preview?shopDomain=${encodeURIComponent(shopDomain)}&themeId=${encodeURIComponent(previewThemeId)}&sectionType=${encodeURIComponent(data.sectionType)}&v=${Date.now()}`;
      setGeneratedPreviewUrl(proxyPath);
      setLastSectionType(data.sectionType);
      setSectionStorePreviewUrl(data.previewUrls?.storePreview ?? null);
      setSuccessMessage(
        `Section "${data.sectionType}" generated and uploaded to theme ${previewThemeId}.`,
      );
    } catch (error) {
      setGenerationError(
        error instanceof Error ? error.message : 'Failed to generate section',
      );
    } finally {
      setIsGenerating(false);
    }
  }, [sectionPrompt, isGenerating, shopId, previewThemeId]);

  return (
    <Card>
      <BlockStack gap="500">
        {/* Header */}
        <InlineStack align="space-between" blockAlign="center">
          <BlockStack gap="100">
            <Text as="h2" variant="headingMd">
              Live theme preview
            </Text>
            <Text as="p" tone="subdued">
              AI-generated layout rendered client-side via the{' '}
              <Text as="span" fontWeight="semibold">
                PreviewRenderer
              </Text>
              — no iframe, no CSP blocks.
            </Text>
          </BlockStack>

          {previewId && (
            <BlockStack gap="050">
              <Text as="span" tone="subdued" variant="bodySm">
                Preview ID: {previewId}
              </Text>
              {previewThemeId ? (
                <Text as="span" tone="subdued" variant="bodySm">
                  Theme ID: {previewThemeId}
                </Text>
              ) : null}
            </BlockStack>
          )}
        </InlineStack>

        {/* Banners */}
        {errorMessage && (
          <Banner tone="critical" onDismiss={() => setErrorMessage(null)}>
            {errorMessage}
          </Banner>
        )}
        {successMessage && (
          <Banner tone="success" onDismiss={() => setSuccessMessage(null)}>
            {successMessage}
          </Banner>
        )}

        {/* Two-column layout */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2 lg:items-stretch">

          {/* ── Left: prompt panel ── */}
          <section
            aria-labelledby={promptFieldId}
            className="flex min-h-[420px] flex-col rounded-xl border border-[#e3e3e3] bg-[#fafbfb] p-4"
          >
            <BlockStack gap="400">
              <Text as="h3" id={promptFieldId} variant="headingSm">
                Design prompt
              </Text>
              <TextField
                label="Design prompt"
                labelHidden
                value={prompt}
                onChange={setPrompt}
                multiline={6}
                autoComplete="off"
                placeholder='e.g. "Minimalist luxury fashion store"'
                disabled={isSaving || isPublishing}
              />
              <InlineStack gap="300" wrap>
                <Button
                  variant="primary"
                  size="large"
                  icon={ViewIcon}
                  onClick={handleGeneratePreview}
                  loading={isSaving}
                  disabled={!canGenerate}
                >
                  Generate Preview
                </Button>
                <Button
                  variant="secondary"
                  size="large"
                  icon={UploadIcon}
                  onClick={handlePublishToTheme}
                  loading={isPublishing}
                  disabled={!canPublish}
                >
                  Publish to Live Theme
                </Button>
              </InlineStack>

              {isPublishing && (
                <Text as="p" tone="subdued" variant="bodySm">
                  Publishing to Shopify…
                </Text>
              )}
              {isSaving && (
                <Text as="p" tone="subdued" variant="bodySm">
                  Generating layout and deploying to Shopify preview theme…
                </Text>
              )}

              <Text as="p" tone="subdued" variant="bodySm">
                Storefront:{' '}
                <Text as="span" fontWeight="semibold">
                  {storefrontDomain}
                </Text>
                {previewThemeId ? (
                  <>
                    {' '}· Theme{' '}
                    <Text as="span" fontWeight="semibold">
                      {previewThemeId}
                    </Text>
                  </>
                ) : null}
              </Text>
            </BlockStack>
          </section>

          {/* ── Right: preview panel ── */}
          <section
            aria-labelledby={previewTitleId}
            aria-describedby={statusId}
            className="relative min-h-[420px] overflow-hidden rounded-xl border border-[#e3e3e3] bg-white"
          >
            <div className="border-b border-[#e3e3e3] px-4 py-3">
              <Text as="h3" id={previewTitleId} variant="headingSm">
                Storefront preview
              </Text>
            </div>

            <div className="flex min-h-[360px] flex-col">
              {/* Open official Shopify preview in new tab */}
              {previewThemeId ? (
                <div className="border-b border-[#e3e3e3] px-4 py-3">
                  <Button
                    variant="secondary"
                    icon={ExternalIcon}
                    onClick={handleOpenLivePreview}
                  >
                    Open Live Preview in New Tab
                  </Button>
                </div>
              ) : null}

              {/* PreviewRenderer sandbox */}
              <div className="relative min-h-[360px] flex-1 overflow-y-auto">
                {hasPreview ? (
                  <PreviewRenderer
                    layoutConfig={layoutConfig}
                    themeSettings={themeSettings}
                  />
                ) : (
                  <div className="flex h-full min-h-[360px] flex-col items-center justify-center gap-3 px-6 text-center">
                    <Text as="p" tone="subdued">
                      Your AI-generated theme preview will appear here.
                    </Text>
                    <Text as="p" tone="subdued" variant="bodySm">
                      Enter a prompt and click Generate Preview to start.
                    </Text>
                  </div>
                )}

                {/* Generating overlay */}
                {isSaving && (
                  <div
                    className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-white/85 backdrop-blur-[1px]"
                    role="status"
                    aria-live="polite"
                    aria-busy="true"
                  >
                    <Spinner size="large" />
                    <Text as="p" id={statusId} tone="subdued">
                      Generating theme with AI…
                    </Text>
                  </div>
                )}
              </div>
            </div>
          </section>
        </div>

        <Divider />

        {/* AI Section Generator */}
        <BlockStack gap="400">
          <InlineStack align="space-between" blockAlign="center">
            <BlockStack gap="100">
              <Text as="h2" variant="headingMd">
                AI Section Generator
              </Text>
              <Text as="p" tone="subdued">
                Generate a Horizon Pro section, push it to your preview theme, and preview the
                native Shopify-rendered Liquid via the Section Rendering API iframe below.
              </Text>
            </BlockStack>
            {lastSectionType ? (
              <Text as="span" tone="subdued" variant="bodySm">
                Last section: {lastSectionType}
              </Text>
            ) : null}
          </InlineStack>

          {generationError ? (
            <Banner tone="critical" onDismiss={() => setGenerationError(null)}>
              {generationError}
            </Banner>
          ) : null}

          {!previewThemeId ? (
            <Banner tone="warning">
              Generate a theme preview above first — section upload needs an active preview
              theme ID.
            </Banner>
          ) : null}

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2 lg:items-stretch">
            <section
              aria-labelledby={sectionPromptFieldId}
              className="flex min-h-[360px] flex-col rounded-xl border border-[#e3e3e3] bg-[#fafbfb] p-4"
            >
              <BlockStack gap="400">
                <Text as="h3" id={sectionPromptFieldId} variant="headingSm">
                  Section prompt
                </Text>
                <FormLayout>
                  <TextField
                    label="Section prompt"
                    labelHidden
                    value={sectionPrompt}
                    onChange={setSectionPrompt}
                    multiline={5}
                    autoComplete="off"
                    placeholder='e.g. "Premium minimalist product testimonial carousel with sliding animation"'
                    disabled={isGenerating || isSaving || isPublishing}
                  />
                </FormLayout>
                <InlineStack gap="300" wrap>
                  <Button
                    variant="primary"
                    size="large"
                    icon={MagicIcon}
                    onClick={handleGenerateSection}
                    loading={isGenerating}
                    disabled={!canGenerateSection}
                  >
                    Generate Section
                  </Button>
                </InlineStack>
                {isGenerating ? (
                  <InlineStack gap="200" blockAlign="center">
                    <Spinner size="small" />
                    <Text as="p" tone="subdued" variant="bodySm">
                      Retrieving RAG context, generating Liquid, and uploading to Shopify…
                    </Text>
                  </InlineStack>
                ) : (
                  <Text as="p" tone="subdued" variant="bodySm">
                    Target theme:{' '}
                    <Text as="span" fontWeight="semibold">
                      {previewThemeId ?? '—'}
                    </Text>
                    {' · '}
                    Store:{' '}
                    <Text as="span" fontWeight="semibold">
                      {storefrontDomain}
                    </Text>
                  </Text>
                )}
              </BlockStack>
            </section>

            <section
              aria-labelledby={sectionPreviewTitleId}
              className="relative flex min-h-[360px] flex-col overflow-hidden rounded-xl border border-[#e3e3e3] bg-white shadow-[0_8px_24px_rgba(15,23,42,0.06)]"
            >
              <div className="shrink-0 border-b border-[#e3e3e3] bg-[#fafbfb] px-4 py-3">
                <InlineStack align="space-between" blockAlign="center" wrap>
                  <Text as="h3" id={sectionPreviewTitleId} variant="headingSm">
                    Section live preview
                  </Text>
                  {sectionStorePreviewUrl ? (
                    <Button
                      variant="plain"
                      icon={ExternalIcon}
                      url={sectionStorePreviewUrl}
                      external
                    >
                      Open in storefront
                    </Button>
                  ) : null}
                </InlineStack>
                <Text as="p" tone="subdued" variant="bodySm">
                  Native Shopify Section Rendering API via /api/theme/section-preview
                </Text>
              </div>

              <div className="relative min-h-[min(520px,70vh)] flex-1">
                {generatedPreviewUrl ? (
                  <iframe
                    title={
                      lastSectionType
                        ? `Live preview of ${lastSectionType}`
                        : 'Generated section preview'
                    }
                    src={generatedPreviewUrl}
                    className="block h-[min(520px,70vh)] w-full border-0 bg-white"
                    sandbox="allow-scripts allow-same-origin"
                  />
                ) : (
                  <div
                    className="flex h-[min(520px,70vh)] items-center justify-center px-6"
                    role="status"
                    aria-live="polite"
                    aria-busy={isGenerating}
                  >
                    {isGenerating ? (
                      <InlineStack gap="200" blockAlign="center">
                        <Spinner size="large" />
                        <Text as="p" tone="subdued">
                          Generating section and loading Shopify preview…
                        </Text>
                      </InlineStack>
                    ) : (
                      <Text as="p" tone="subdued" alignment="center">
                        Generate a section to load the Shopify-rendered preview iframe.
                      </Text>
                    )}
                  </div>
                )}
              </div>
            </section>
          </div>
        </BlockStack>
      </BlockStack>
    </Card>
  );
}
