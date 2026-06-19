'use client';

import { useCallback, useEffect, useState } from 'react';

type BannerState = {
  type: 'success' | 'error';
  message: string;
} | null;

export default function AdminPromptsPage() {
  const [systemPrompt, setSystemPrompt] = useState('');
  const [superPrompt, setSuperPrompt] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [banner, setBanner] = useState<BannerState>(null);

  useEffect(() => {
    let cancelled = false;

    async function loadPrompts() {
      setIsLoading(true);
      setBanner(null);

      try {
        const response = await fetch('/api/admin/prompts');
        if (!response.ok) {
          throw new Error('Failed to load prompts');
        }

        const data = (await response.json()) as {
          systemPrompt?: string;
          superPrompt?: string;
        };

        if (!cancelled) {
          setSystemPrompt(data.systemPrompt ?? '');
          setSuperPrompt(data.superPrompt ?? '');
        }
      } catch {
        if (!cancelled) {
          setBanner({
            type: 'error',
            message: 'Could not load prompts. Please refresh and try again.',
          });
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    }

    void loadPrompts();

    return () => {
      cancelled = true;
    };
  }, []);

  const handleSave = useCallback(async () => {
    setIsSaving(true);
    setBanner(null);

    try {
      const response = await fetch('/api/admin/prompts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ systemPrompt, superPrompt }),
      });

      if (!response.ok) {
        throw new Error('Failed to save prompts');
      }

      setBanner({
        type: 'success',
        message: 'Prompts saved successfully!',
      });
    } catch {
      setBanner({
        type: 'error',
        message: 'Failed to save prompts. Please try again.',
      });
    } finally {
      setIsSaving(false);
    }
  }, [systemPrompt, superPrompt]);

  return (
    <div className="min-h-screen bg-zinc-50 text-zinc-900">
      <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6 lg:px-8">
        <header className="mb-8 border-b border-zinc-200 pb-6">
          <p className="text-sm font-medium text-zinc-500">Local Admin</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight text-zinc-900">
            AI Prompt Management Hub
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-zinc-600">
            Configure the system and super prompts used by the theme generation
            pipeline. Changes are persisted locally for development and testing.
          </p>
        </header>

        {banner ? (
          <div
            role="status"
            className={`mb-6 rounded-lg border px-4 py-3 text-sm ${
              banner.type === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-red-200 bg-red-50 text-red-800'
            }`}
          >
            {banner.message}
          </div>
        ) : null}

        {isLoading ? (
          <div className="flex items-center gap-3 rounded-xl border border-zinc-200 bg-white px-4 py-8 text-sm text-zinc-600 shadow-sm">
            <span
              className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-zinc-300 border-t-zinc-700"
              aria-hidden="true"
            />
            Loading prompts…
          </div>
        ) : (
          <div className="space-y-6">
            <section className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm sm:p-6">
              <label
                htmlFor="system-prompt"
                className="mb-2 block text-sm font-medium text-zinc-900"
              >
                System Prompt
              </label>
              <p className="mb-3 text-sm text-zinc-500">
                Core AI behavior, constraints, and JSON output rules.
              </p>
              <textarea
                id="system-prompt"
                value={systemPrompt}
                onChange={(event) => setSystemPrompt(event.target.value)}
                rows={14}
                placeholder="Enter the system prompt…"
                className="w-full resize-y rounded-lg border border-zinc-300 bg-white px-3 py-2.5 font-mono text-sm leading-6 text-zinc-900 shadow-sm outline-none transition focus:border-zinc-400 focus:ring-2 focus:ring-zinc-200"
              />
            </section>

            <section className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm sm:p-6">
              <label
                htmlFor="super-prompt"
                className="mb-2 block text-sm font-medium text-zinc-900"
              >
                Super Prompt
              </label>
              <p className="mb-3 text-sm text-zinc-500">
                Structure, layout mapping, and blueprint generation logic.
              </p>
              <textarea
                id="super-prompt"
                value={superPrompt}
                onChange={(event) => setSuperPrompt(event.target.value)}
                rows={14}
                placeholder="Enter the super prompt…"
                className="w-full resize-y rounded-lg border border-zinc-300 bg-white px-3 py-2.5 font-mono text-sm leading-6 text-zinc-900 shadow-sm outline-none transition focus:border-zinc-400 focus:ring-2 focus:ring-zinc-200"
              />
            </section>

            <div className="flex items-center justify-end gap-3 border-t border-zinc-200 pt-6">
              <button
                type="button"
                onClick={() => void handleSave()}
                disabled={isSaving}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-zinc-900 px-4 py-2.5 text-sm font-medium text-white shadow-sm transition hover:bg-zinc-800 focus:outline-none focus:ring-2 focus:ring-zinc-400 focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isSaving ? (
                  <>
                    <span
                      className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white"
                      aria-hidden="true"
                    />
                    Saving…
                  </>
                ) : (
                  'Save Changes'
                )}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
