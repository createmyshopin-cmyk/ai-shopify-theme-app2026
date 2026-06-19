'use client';

import { useCallback, useState } from 'react';
import { Banner, BlockStack, Text } from '@shopify/polaris';

import {
  DEFAULT_STEP4_CONTENT,
  mergeDraft,
  STORE_LANGUAGE_OPTIONS,
  TARGET_AUDIENCE_OPTIONS,
  type StoreBuilderDraft,
} from '@/lib/store-builder-draft';
import { useSaveRequestGuard } from '@/lib/hooks/useSaveRequestGuard';
import { isAbortError } from '@/lib/is-abort-error';

interface Step4ContentSelectionProps {
  shopId: string;
  sessionId: string;
  currentDraft: StoreBuilderDraft;
  onBack: () => void;
  onComplete: (updatedDraft: StoreBuilderDraft) => void;
}

export function Step4ContentSelection({
  shopId,
  sessionId,
  currentDraft,
  onBack,
  onComplete,
}: Step4ContentSelectionProps) {
  const beginSave = useSaveRequestGuard();
  const [language, setLanguage] = useState(
    currentDraft.step4?.language ?? DEFAULT_STEP4_CONTENT.language,
  );
  const [targetAudience, setTargetAudience] = useState(
    currentDraft.step4?.targetAudience ?? DEFAULT_STEP4_CONTENT.targetAudience,
  );
  const [generateAiReviews, setGenerateAiReviews] = useState(
    currentDraft.step4?.generateAiReviews ?? DEFAULT_STEP4_CONTENT.generateAiReviews,
  );
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleContinue = useCallback(async () => {
    if (!shopId || !sessionId || isSaving) {
      return;
    }

    setErrorMessage(null);
    setIsSaving(true);
    const { signal, isStale } = beginSave();

    const step4 = { language, targetAudience, generateAiReviews };
    const draftPatch = { step4 };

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
          status: 'draft',
          draft: draftPatch,
        }),
      });

      const body = (await response.json().catch(() => null)) as {
        error?: string;
      } | null;

      if (!response.ok) {
        throw new Error(body?.error ?? 'Failed to save content settings');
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

      console.error('[Step4ContentSelection] save session failed:', error);
      setErrorMessage(
        error instanceof Error ? error.message : 'Failed to save content settings',
      );
    } finally {
      setIsSaving(false);
    }
  }, [
    shopId,
    sessionId,
    isSaving,
    language,
    targetAudience,
    generateAiReviews,
    currentDraft,
    onComplete,
    beginSave,
  ]);

  return (
    <div className="relative pb-28">
      <BlockStack gap="500">
        <BlockStack gap="100">
          <Text as="h2" variant="headingMd">
            Step 4 — Store Content
          </Text>
          <Text as="p" tone="subdued">
            Configure language, audience tone, and review generation for your storefront.
          </Text>
        </BlockStack>

        {errorMessage && (
          <Banner tone="critical" onDismiss={() => setErrorMessage(null)}>
            {errorMessage}
          </Banner>
        )}

        <div className="grid gap-5 sm:grid-cols-2">
          <div>
            <label
              htmlFor="store-language"
              className="mb-2 block text-sm font-semibold text-slate-900"
            >
              Store Language
            </label>
            <select
              id="store-language"
              value={language}
              onChange={(event) => setLanguage(event.target.value)}
              disabled={isSaving}
              className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm text-slate-800 shadow-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-200 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {STORE_LANGUAGE_OPTIONS.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="target-audience"
              className="mb-2 block text-sm font-semibold text-slate-900"
            >
              Target Audience
            </label>
            <select
              id="target-audience"
              value={targetAudience}
              onChange={(event) => setTargetAudience(event.target.value)}
              disabled={isSaving}
              className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm text-slate-800 shadow-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-200 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {TARGET_AUDIENCE_OPTIONS.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
            <p className="mt-2 text-xs leading-relaxed text-slate-500">
              Affects reviewer names, cultural references, and imagery style.
            </p>
          </div>
        </div>

        <div>
          <h3 className="mb-3 text-base font-semibold text-slate-900">Customer reviews</h3>
          <label
            className={[
              'flex cursor-pointer gap-4 rounded-2xl border-2 p-5 transition-colors',
              generateAiReviews
                ? 'border-blue-600 bg-blue-50'
                : 'border-slate-200 bg-white hover:border-slate-300',
              isSaving ? 'cursor-not-allowed opacity-70' : '',
            ].join(' ')}
          >
            <input
              type="checkbox"
              checked={generateAiReviews}
              onChange={(event) => setGenerateAiReviews(event.target.checked)}
              disabled={isSaving}
              className="mt-1 h-5 w-5 shrink-0 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
            />
            <span className="flex flex-col gap-1">
              <span className="text-sm font-semibold text-slate-900">
                Generate AI customer reviews for every product
              </span>
              <span className="text-sm leading-relaxed text-slate-600">
                Forge will create 5–10 realistic reviews per product (mostly 5-star with the
                occasional 4-star) using the Forge Reviews AI engine. Each product gets the live
                reviews section at the bottom and a star rating block inside the buy box.
              </span>
            </span>
          </label>
        </div>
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
            onClick={handleContinue}
            disabled={isSaving || !shopId}
            className="inline-flex min-w-[140px] items-center justify-center rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-300"
          >
            {isSaving ? 'Saving…' : 'Continue'}
          </button>
        </div>
      </div>
    </div>
  );
}
