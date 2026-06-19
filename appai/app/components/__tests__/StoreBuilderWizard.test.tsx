import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AppProvider } from '@shopify/polaris';
import en from '@shopify/polaris/locales/en.json';

import { mergeDraft, type StoreBuilderDraft } from '@/lib/store-builder-draft';
import { StoreBuilderWizard } from '../StoreBuilderWizard';

vi.mock('@/lib/hooks/useShopId', () => ({
  useShopId: () => 'test-shop.myshopify.com',
}));

vi.mock('../Step1ProductPicker', () => ({
  Step1ProductPicker: ({
    onComplete,
  }: {
    onComplete: (sessionId: string, products: { id: string; title: string; handle: string; variants: [] }[]) => void;
  }) => (
    <div>
      <button
        type="button"
        onClick={async () => {
          const response = await fetch('/api/builder/sessions', { method: 'POST' });
          if (!response.ok) {
            return;
          }

          onComplete('11111111-1111-4111-8111-111111111111', [
            { id: 'gid://shopify/Product/1', title: 'Test Product', handle: 'test-product', variants: [] },
          ]);
        }}
      >
        Complete Step 1
      </button>
    </div>
  ),
}));

vi.mock('../Step2ModeSelection', () => ({
  Step2ModeSelection: ({
    currentDraft,
    onBack,
    onComplete,
  }: {
    currentDraft: StoreBuilderDraft;
    onBack: () => void;
    onComplete: (draft: StoreBuilderDraft) => void;
  }) => (
    <div>
      <span data-testid="step2-mode">{currentDraft.step2?.mode ?? 'unset'}</span>
      <button type="button" onClick={onBack}>
        Step 2 Back
      </button>
      <button
        type="button"
        onClick={() =>
          onComplete(
            mergeDraft(currentDraft, {
              step2: { mode: 'ai', ai: { style: 'minimal', prompt: 'Calm hero' } },
            }),
          )
        }
      >
        Complete Step 2
      </button>
    </div>
  ),
}));

vi.mock('../Step3StyleSelection', () => ({
  Step3StyleSelection: ({
    currentDraft,
    onBack,
    onComplete,
  }: {
    currentDraft: StoreBuilderDraft;
    onBack: () => void;
    onComplete: (draft: StoreBuilderDraft) => void;
  }) => (
    <div>
      <span data-testid="step3-style">{currentDraft.step2?.ai?.style ?? 'unset'}</span>
      <button type="button" onClick={onBack}>
        Step 3 Back
      </button>
      <button type="button" onClick={() => onComplete(currentDraft)}>
        Complete Step 3
      </button>
    </div>
  ),
}));

vi.mock('../Step4ContentSelection', () => ({
  Step4ContentSelection: () => <div>Step 4 placeholder</div>,
}));

vi.mock('../Step5VisualSelection', () => ({
  Step5VisualSelection: () => <div>Step 5 placeholder</div>,
}));

vi.mock('../Step6GenerationProgress', () => ({
  Step6GenerationProgress: () => <div>Step 6 placeholder</div>,
}));

function renderWizard() {
  return render(
    <AppProvider i18n={en}>
      <StoreBuilderWizard />
    </AppProvider>,
  );
}

describe('StoreBuilderWizard', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('does not advance from Step 1 when the session API fails', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 }),
    );

    renderWizard();

    fireEvent.click(screen.getByRole('button', { name: 'Complete Step 1' }));

    expect(screen.getByRole('button', { name: 'Complete Step 1' })).toBeInTheDocument();
    expect(screen.queryByTestId('step2-mode')).not.toBeInTheDocument();
  });

  it('advances from Step 1 to Step 2 when the session API succeeds', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ sessionId: '11111111-1111-4111-8111-111111111111' }), {
        status: 201,
      }),
    );

    renderWizard();

    fireEvent.click(screen.getByRole('button', { name: 'Complete Step 1' }));

    await waitFor(() => {
      expect(screen.getByTestId('step2-mode')).toBeInTheDocument();
    });
  });

  it('retains draft values when navigating back from Step 3 to Step 2', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ sessionId: '11111111-1111-4111-8111-111111111111' }), {
        status: 201,
      }),
    );

    renderWizard();

    fireEvent.click(screen.getByRole('button', { name: 'Complete Step 1' }));
    await waitFor(() => expect(screen.getByTestId('step2-mode')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: 'Complete Step 2' }));
    await waitFor(() => expect(screen.getByTestId('step3-style')).toHaveTextContent('minimal'));

    fireEvent.click(screen.getByRole('button', { name: 'Step 3 Back' }));
    await waitFor(() => expect(screen.getByTestId('step2-mode')).toHaveTextContent('ai'));
  });
});
