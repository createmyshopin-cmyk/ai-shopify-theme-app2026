'use client';

import { useCallback, useState } from 'react';
import { Banner, BlockStack, Text } from '@shopify/polaris';

import {
  DEFAULT_STEP5_VISUALS,
  IMAGE_GENERATION_OPTIONS,
  mergeDraft,
  type ImageGenerationMode,
  type StoreBuilderDraft,
} from '@/lib/store-builder-draft';
import { useSaveRequestGuard } from '@/lib/hooks/useSaveRequestGuard';
import { isAbortError } from '@/lib/is-abort-error';

interface Step5VisualSelectionProps {
  shopId: string;
  sessionId: string;
  currentDraft: StoreBuilderDraft;
  onBack: () => void;
  onComplete: (updatedDraft: StoreBuilderDraft) => void;
}

export function Step5VisualSelection({
  shopId,
  sessionId,
  currentDraft,
  onBack,
  onComplete,
}: Step5VisualSelectionProps) {
  const beginSave = useSaveRequestGuard();
  const [autoGenerateLogo, setAutoGenerateLogo] = useState(
    currentDraft.step5?.autoGenerateLogo ?? DEFAULT_STEP5_VISUALS.autoGenerateLogo,
  );
  const [imageGenerationMode, setImageGenerationMode] = useState<ImageGenerationMode>(
    currentDraft.step5?.imageGenerationMode ?? DEFAULT_STEP5_VISUALS.imageGenerationMode,
  );
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const showImageGenerationBanner =
    imageGenerationMode === 'standard' || imageGenerationMode === 'advanced';

  const handleGenerateStore = useCallback(async () => {
    if (!shopId || !sessionId || isSaving) {
      return;
    }

    setErrorMessage(null);
    setIsSaving(true);
    const { signal, isStale } = beginSave();

    const step5 = { autoGenerateLogo, imageGenerationMode };
    const draftPatch = { step5 };

    try {
      const response = await fetch('/api/builder/sessions', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        signal,
        body: JSON.stringify({
          shop: shopId,
          shopId,
          sessionId,
          current_step: 5,
          status: 'generating',
          draft: draftPatch,
        }),
      });

      const body = (await response.json().catch(() => null)) as {
        error?: string;
      } | null;

      if (!response.ok) {
        throw new Error(body?.error ?? 'Failed to start store generation');
      }

      if (isStale()) {
        return;
      }

      const updatedDraft = mergeDraft(currentDraft, draftPatch);
      onComplete(updatedDraft);
    } catch (error) {
      if (isAbortError(error)) {
        return;
      }

      console.error('[Step5VisualSelection] save session failed:', error);
      setErrorMessage(
        error instanceof Error ? error.message : 'Failed to start store generation',
      );
    } finally {
      setIsSaving(false);
    }
  }, [
    shopId,
    sessionId,
    isSaving,
    autoGenerateLogo,
    imageGenerationMode,
    currentDraft,
    onComplete,
    beginSave,
  ]);

  return (
    <div className="relative pb-28">
      <BlockStack gap="500">
        <BlockStack gap="100">
          <Text as="h2" variant="headingMd">
            Step 5 — Store Visuals
          </Text>
          <Text as="p" tone="subdued">
            Configure logo and image generation before Forge builds your storefront.
          </Text>
        </BlockStack>

        {errorMessage && (
          <Banner tone="critical" onDismiss={() => setErrorMessage(null)}>
            {errorMessage}
          </Banner>
        )}

        <div>
          <h3 className="mb-3 text-base font-semibold text-slate-900">Logo</h3>
          <label
            className={[
              'flex cursor-pointer gap-4 rounded-2xl border-2 p-5 transition-colors',
              autoGenerateLogo
                ? 'border-blue-600 bg-blue-50'
                : 'border-slate-200 bg-white hover:border-slate-300',
              isSaving ? 'cursor-not-allowed opacity-70' : '',
            ].join(' ')}
          >
            <input
              type="checkbox"
              checked={autoGenerateLogo}
              onChange={(event) => setAutoGenerateLogo(event.target.checked)}
              disabled={isSaving}
              className="mt-1 h-5 w-5 shrink-0 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
            />
            <span className="flex flex-col gap-1">
              <span className="text-sm font-semibold text-slate-900">
                Auto-generate a logo
              </span>
              <span className="text-sm leading-relaxed text-slate-600">
                Forge uses your store&apos;s colors and products to design a logo and assign it
                automatically. Free on your first store.
              </span>
            </span>
          </label>
        </div>

        <div>
          <h3 className="mb-1 text-base font-semibold text-slate-900">Image generation</h3>
          <p className="mb-4 text-sm text-slate-600">
            Choose how Forge should handle store imagery during generation.
          </p>

          <div className="grid gap-4 md:grid-cols-3">
            {IMAGE_GENERATION_OPTIONS.map((option) => {
              const isSelected = imageGenerationMode === option.id;

              return (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => setImageGenerationMode(option.id)}
                  disabled={isSaving}
                  className={[
                    'flex h-full flex-col rounded-2xl border-2 p-5 text-left transition-all duration-200',
                    'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600',
                    isSelected
                      ? 'border-blue-600 bg-blue-50 shadow-md shadow-blue-100'
                      : 'border-slate-200 bg-white hover:border-slate-300 hover:shadow-sm',
                    isSaving ? 'cursor-not-allowed opacity-70' : 'cursor-pointer',
                  ].join(' ')}
                >
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <h4
                      className={[
                        'text-base font-semibold',
                        isSelected ? 'text-blue-900' : 'text-slate-900',
                      ].join(' ')}
                    >
                      {option.title}
                    </h4>
                    <span
                      className={[
                        'shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold',
                        option.badgeClassName,
                      ].join(' ')}
                    >
                      {option.badge}
                    </span>
                  </div>
                  <p
                    className={[
                      'mb-4 flex-1 text-sm leading-relaxed',
                      isSelected ? 'text-blue-800/80' : 'text-slate-600',
                    ].join(' ')}
                  >
                    {option.description}
                  </p>
                  <p
                    className={[
                      'text-xs font-medium',
                      isSelected ? 'text-blue-700' : 'text-slate-500',
                    ].join(' ')}
                  >
                    {option.credits}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        {showImageGenerationBanner && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
            AI image generation is enabled. Your first store includes AI-generated imagery on us.
          </div>
        )}
      </BlockStack>

      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-slate-200 bg-white/95 px-6 py-4 shadow-[0_-4px_24px_rgba(15,23,42,0.08)] backdrop-blur-sm">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4">
          <button
            type="button"
            onClick={onBack}
            disabled={isSaving}
            className="rounded-lg border border-slate-300 bg-white px-5 py-2.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
          >
            Back
          </button>
          <button
            type="button"
            onClick={handleGenerateStore}
            disabled={isSaving || !shopId}
            className="inline-flex min-w-[160px] items-center justify-center rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-300"
          >
            {isSaving ? 'Starting…' : 'Generate Store'}
          </button>
        </div>
      </div>
    </div>
  );
}
