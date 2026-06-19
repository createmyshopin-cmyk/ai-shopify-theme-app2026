'use client';

import Image from 'next/image';
import { useCallback, useState } from 'react';
import { Banner, BlockStack, Text } from '@shopify/polaris';

import {
  AI_STYLE_PRESETS,
  FORGE_TEMPLATE_CATALOG,
  mergeDraft,
  type AiStylePreset,
  type StoreBuilderDraft,
} from '@/lib/store-builder-draft';
import { useSaveRequestGuard } from '@/lib/hooks/useSaveRequestGuard';
import { isAbortError } from '@/lib/is-abort-error';

interface Step3StyleSelectionProps {
  shopId: string;
  sessionId: string;
  currentDraft: StoreBuilderDraft;
  onBack: () => void;
  onComplete: (updatedDraft: StoreBuilderDraft) => void;
}

export function Step3StyleSelection({
  shopId,
  sessionId,
  currentDraft,
  onBack,
  onComplete,
}: Step3StyleSelectionProps) {
  const beginSave = useSaveRequestGuard();
  const mode = currentDraft.step2?.mode;

  const [selectedStyle, setSelectedStyle] = useState<AiStylePreset | null>(
    currentDraft.step2?.ai?.style ?? null,
  );
  const [designNotes, setDesignNotes] = useState(
    currentDraft.step2?.ai?.prompt ?? '',
  );
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>(
    currentDraft.step2?.template?.templateId ?? null,
  );
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const canContinue =
    mode === 'ai'
      ? selectedStyle !== null
      : mode === 'template'
        ? selectedTemplateId !== null
        : false;

  const handleContinue = useCallback(async () => {
    if (!shopId || !sessionId || !canContinue || isSaving || !mode) {
      return;
    }

    setErrorMessage(null);
    setIsSaving(true);
    const { signal, isStale } = beginSave();

    const draftPatch =
      mode === 'ai'
        ? {
            step2: {
              mode,
              ai: {
                style: selectedStyle!,
                prompt: designNotes.trim(),
              },
            },
          }
        : {
            step2: {
              mode,
              template: {
                templateId: selectedTemplateId!,
              },
            },
          };

    try {
      const response = await fetch('/api/builder/sessions', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        signal,
        body: JSON.stringify({
          shop: shopId,
          shopId,
          sessionId,
          current_step: 4,
          status: 'draft',
          draft: draftPatch,
        }),
      });

      const body = (await response.json().catch(() => null)) as {
        error?: string;
      } | null;

      if (!response.ok) {
        throw new Error(body?.error ?? 'Failed to save style selection');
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

      console.error('[Step3StyleSelection] save session failed:', error);
      setErrorMessage(
        error instanceof Error ? error.message : 'Failed to save style selection',
      );
    } finally {
      setIsSaving(false);
    }
  }, [
    shopId,
    sessionId,
    canContinue,
    isSaving,
    mode,
    selectedStyle,
    designNotes,
    selectedTemplateId,
    currentDraft,
    onComplete,
    beginSave,
  ]);

  if (!mode) {
    return (
      <Banner tone="warning">
        Complete Step 2 to choose a build mode before configuring design details.
      </Banner>
    );
  }

  return (
    <div className="relative pb-28">
      <BlockStack gap="400">
        {errorMessage && (
          <Banner tone="critical" onDismiss={() => setErrorMessage(null)}>
            {errorMessage}
          </Banner>
        )}

        {mode === 'ai' ? (
          <>
            <BlockStack gap="100">
              <Text as="h2" variant="headingMd">
                Step 3 — Pick a style
              </Text>
              <Text as="p" tone="subdued">
                Choose a visual direction for your AI-generated layout. Add optional notes
                to guide Forge further.
              </Text>
            </BlockStack>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {AI_STYLE_PRESETS.map((preset) => {
                const isSelected = selectedStyle === preset.id;

                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setSelectedStyle(preset.id)}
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
                    <h3
                      className={[
                        'mb-1 text-base font-semibold',
                        isSelected ? 'text-blue-900' : 'text-slate-900',
                      ].join(' ')}
                    >
                      {preset.title}
                    </h3>
                    <p
                      className={[
                        'text-sm leading-relaxed',
                        isSelected ? 'text-blue-800/80' : 'text-slate-600',
                      ].join(' ')}
                    >
                      {preset.description}
                    </p>
                  </button>
                );
              })}
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5">
              <label
                htmlFor="design-notes"
                className="mb-2 block text-sm font-semibold text-slate-900"
              >
                Design notes (optional)
              </label>
              <textarea
                id="design-notes"
                value={designNotes}
                onChange={(event) => setDesignNotes(event.target.value)}
                disabled={isSaving}
                rows={4}
                placeholder="e.g. Use warm earth tones, emphasize sustainability, hero should feel premium and calm…"
                className="w-full resize-y rounded-xl border border-slate-300 px-4 py-3 text-sm text-slate-800 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-200 disabled:cursor-not-allowed disabled:opacity-60"
              />
            </div>
          </>
        ) : (
          <>
            <BlockStack gap="100">
              <Text as="h2" variant="headingMd">
                Step 3 — Choose a Forge template
              </Text>
              <Text as="p" tone="subdued">
                Select a proven narrative structure. Every section and block the template
                supports will be included in your layout.
              </Text>
            </BlockStack>

            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {FORGE_TEMPLATE_CATALOG.map((template) => {
                const isSelected = selectedTemplateId === template.id;

                return (
                  <article
                    key={template.id}
                    className={[
                      'flex h-full flex-col overflow-hidden rounded-2xl border-2 bg-white transition-all duration-200',
                      isSelected
                        ? 'border-blue-600 shadow-md shadow-blue-100 ring-2 ring-blue-100'
                        : 'border-slate-200 hover:border-slate-300 hover:shadow-sm',
                    ].join(' ')}
                  >
                    <div className="relative aspect-[16/10] w-full bg-slate-100">
                      <Image
                        src={template.image}
                        alt={`${template.title} mockup`}
                        fill
                        className="object-cover"
                        sizes="(max-width: 768px) 100vw, 33vw"
                      />
                    </div>
                    <div className="flex flex-1 flex-col gap-3 p-5">
                      <h3 className="text-base font-semibold text-slate-900">
                        {template.title}
                      </h3>
                      <p className="flex-1 text-sm leading-relaxed text-slate-600">
                        {template.description}
                      </p>
                      <button
                        type="button"
                        onClick={() => setSelectedTemplateId(template.id)}
                        disabled={isSaving}
                        className={[
                          'rounded-lg px-4 py-2 text-sm font-semibold transition',
                          isSelected
                            ? 'bg-blue-600 text-white hover:bg-blue-700'
                            : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50',
                          isSaving ? 'cursor-not-allowed opacity-60' : '',
                        ].join(' ')}
                      >
                        {isSelected ? 'Selected' : 'Select'}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          </>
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
            onClick={handleContinue}
            disabled={!canContinue || isSaving || !shopId}
            className="inline-flex min-w-[140px] items-center justify-center rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-300"
          >
            {isSaving ? 'Saving…' : 'Continue'}
          </button>
        </div>
      </div>
    </div>
  );
}
