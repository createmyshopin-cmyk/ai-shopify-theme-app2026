'use client';

import { useCallback, useState } from 'react';
import { Banner, BlockStack, Icon, Text } from '@shopify/polaris';
import { MagicIcon, ThemeTemplateIcon } from '@shopify/polaris-icons';

import {
  mergeDraft,
  type StoreBuilderDraft,
  type StoreBuilderMode,
} from '@/lib/store-builder-draft';
import { useSaveRequestGuard } from '@/lib/hooks/useSaveRequestGuard';
import { isAbortError } from '@/lib/is-abort-error';

interface Step2ModeSelectionProps {
  shopId: string;
  sessionId: string;
  currentDraft: StoreBuilderDraft;
  onBack: () => void;
  onComplete: (updatedDraft: StoreBuilderDraft) => void;
}

const MODE_OPTIONS: {
  id: StoreBuilderMode;
  title: string;
  description: string;
  icon: typeof MagicIcon;
}[] = [
  {
    id: 'ai',
    title: 'AI Decides',
    description:
      'Forge picks the best layout for your products and niche. You can add optional design notes in the next step.',
    icon: MagicIcon,
  },
  {
    id: 'template',
    title: 'Use Forge Templates',
    description:
      'Choose a proven narrative template. We include every section and block the template supports for a full layout.',
    icon: ThemeTemplateIcon,
  },
];

export function Step2ModeSelection({
  shopId,
  sessionId,
  currentDraft,
  onBack,
  onComplete,
}: Step2ModeSelectionProps) {
  const beginSave = useSaveRequestGuard();
  const [mode, setMode] = useState<StoreBuilderMode | null>(
    currentDraft.step2?.mode ?? null,
  );
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleContinue = useCallback(async () => {
    if (!shopId || !sessionId || !mode || isSaving) {
      return;
    }

    setErrorMessage(null);
    setIsSaving(true);
    const { signal, isStale } = beginSave();

    const step2Draft = { mode };

    try {
      const response = await fetch('/api/builder/sessions', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        signal,
        body: JSON.stringify({
          shop: shopId,
          shopId,
          sessionId,
          current_step: 3,
          status: 'draft',
          draft: { step2: step2Draft },
        }),
      });

      const body = (await response.json().catch(() => null)) as {
        error?: string;
      } | null;

      if (!response.ok) {
        throw new Error(body?.error ?? 'Failed to save mode selection');
      }

      if (isStale()) {
        return;
      }

      const updatedDraft = mergeDraft(currentDraft, { step2: step2Draft });
      onComplete(updatedDraft);
    } catch (error) {
      if (isAbortError(error)) {
        return;
      }

      console.error('[Step2ModeSelection] save session failed:', error);
      setErrorMessage(
        error instanceof Error ? error.message : 'Failed to save mode selection',
      );
    } finally {
      setIsSaving(false);
    }
  }, [shopId, sessionId, mode, isSaving, currentDraft, onComplete, beginSave]);

  return (
    <div className="relative pb-28">
      <BlockStack gap="400">
        <BlockStack gap="100">
          <Text as="h2" variant="headingMd">
            Step 2 — How should Forge build your store?
          </Text>
          <Text as="p" tone="subdued">
            Pick the approach that fits your workflow. You can refine details in the next
            step.
          </Text>
        </BlockStack>

        {errorMessage && (
          <Banner tone="critical" onDismiss={() => setErrorMessage(null)}>
            {errorMessage}
          </Banner>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          {MODE_OPTIONS.map((option) => {
            const isSelected = mode === option.id;

            return (
              <button
                key={option.id}
                type="button"
                onClick={() => setMode(option.id)}
                disabled={isSaving}
                className={[
                  'group flex h-full flex-col rounded-2xl border-2 p-6 text-left transition-all duration-200',
                  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600',
                  isSelected
                    ? 'border-blue-600 bg-blue-50 shadow-md shadow-blue-100'
                    : 'border-slate-200 bg-white hover:border-slate-300 hover:shadow-sm',
                  isSaving ? 'cursor-not-allowed opacity-70' : 'cursor-pointer',
                ].join(' ')}
              >
                <div
                  className={[
                    'mb-4 inline-flex h-12 w-12 items-center justify-center rounded-xl transition-colors',
                    isSelected
                      ? 'bg-blue-600 text-white'
                      : 'bg-slate-100 text-slate-600 group-hover:bg-slate-200',
                  ].join(' ')}
                >
                  <Icon source={option.icon} />
                </div>
                <h3
                  className={[
                    'mb-2 text-lg font-semibold tracking-tight',
                    isSelected ? 'text-blue-900' : 'text-slate-900',
                  ].join(' ')}
                >
                  {option.title}
                </h3>
                <p
                  className={[
                    'text-sm leading-relaxed',
                    isSelected ? 'text-blue-800/80' : 'text-slate-600',
                  ].join(' ')}
                >
                  {option.description}
                </p>
              </button>
            );
          })}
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
            disabled={!mode || isSaving || !shopId}
            className="inline-flex min-w-[140px] items-center justify-center rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-300"
          >
            {isSaving ? 'Saving…' : 'Continue'}
          </button>
        </div>
      </div>
    </div>
  );
}
