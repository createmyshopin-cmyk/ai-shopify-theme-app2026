'use client';

import { useCallback, useState } from 'react';
import { Banner, BlockStack, Card, ProgressBar, Text } from '@shopify/polaris';

import { useShopId } from '@/lib/hooks/useShopId';
import {
  createEmptyDraft,
  type SelectedProduct,
  type StoreBuilderDraft,
  type WizardStep,
} from '@/lib/store-builder-draft';

import { Step1ProductPicker } from './Step1ProductPicker';
import { Step2ModeSelection } from './Step2ModeSelection';
import { Step3StyleSelection } from './Step3StyleSelection';
import { Step4ContentSelection } from './Step4ContentSelection';
import { Step5VisualSelection } from './Step5VisualSelection';
import { Step6GenerationProgress } from './Step6GenerationProgress';

const WIZARD_STEPS: { step: WizardStep; label: string }[] = [
  { step: 1, label: 'Products' },
  { step: 2, label: 'Mode' },
  { step: 3, label: 'Design' },
  { step: 4, label: 'Content' },
  { step: 5, label: 'Visuals' },
  { step: 6, label: 'Generate' },
];

function stepProgress(step: WizardStep): number {
  return (step / WIZARD_STEPS.length) * 100;
}

export function StoreBuilderWizard() {
  const shopId = useShopId();
  const [step, setStep] = useState<WizardStep>(1);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [draft, setDraft] = useState<StoreBuilderDraft>(createEmptyDraft);
  const [generationStarted, setGenerationStarted] = useState(false);

  const isGenerationStep = generationStarted || step === 6;

  const handleStep1Complete = useCallback(
    (nextSessionId: string, products: SelectedProduct[]) => {
      setSessionId(nextSessionId);
      setDraft((current) => ({
        ...current,
        step1: {
          products,
          primaryProductId: products[0]?.id,
        },
      }));
      setStep(2);
    },
    [],
  );

  const handleStep2Back = useCallback(() => {
    setStep(1);
  }, []);

  const handleStep2Complete = useCallback((updatedDraft: StoreBuilderDraft) => {
    setDraft(updatedDraft);
    setStep(3);
  }, []);

  const handleStep3Back = useCallback(() => {
    setStep(2);
  }, []);

  const handleStep3Complete = useCallback((updatedDraft: StoreBuilderDraft) => {
    setDraft(updatedDraft);
    setStep(4);
  }, []);

  const handleStep4Back = useCallback(() => {
    setStep(3);
  }, []);

  const handleStep4Complete = useCallback((updatedDraft: StoreBuilderDraft) => {
    setDraft(updatedDraft);
    setStep(5);
  }, []);

  const handleStep5Back = useCallback(() => {
    setStep(4);
  }, []);

  const handleStep5Complete = useCallback((updatedDraft: StoreBuilderDraft) => {
    setDraft(updatedDraft);
    setGenerationStarted(true);
    setStep(6);
  }, []);

  const handleGenerationRetry = useCallback(() => {
    setGenerationStarted(false);
    setStep(5);
  }, []);

  const handleGenerationFinish = useCallback(() => {
    setGenerationStarted(false);
  }, []);

  return (
    <BlockStack gap="400">
      <Card>
        <BlockStack gap="300">
          <Text as="h2" variant="headingLg">
            Store Builder
          </Text>
          <Text as="p" tone="subdued">
            {isGenerationStep
              ? 'Forge is generating your storefront in the background.'
              : 'Build your storefront in guided steps. Complete each step to unlock the next.'}
          </Text>
          <ProgressBar progress={stepProgress(step)} size="small" tone="primary" />
          <BlockStack gap="100">
            {WIZARD_STEPS.map(({ step: wizardStep, label }) => (
              <Text
                key={wizardStep}
                as="span"
                tone={wizardStep === step ? undefined : 'subdued'}
                fontWeight={wizardStep === step ? 'semibold' : 'regular'}
              >
                {wizardStep}. {label}
                {wizardStep < step ? ' ✓' : ''}
              </Text>
            ))}
          </BlockStack>
        </BlockStack>
      </Card>

      {!shopId && (
        <Banner tone="warning">
          Open this app from Shopify admin to connect your store before starting the wizard.
        </Banner>
      )}

      {!isGenerationStep && step === 1 && (
        <Step1ProductPicker
          shopId={shopId}
          sessionId={sessionId}
          onComplete={handleStep1Complete}
        />
      )}

      {!isGenerationStep && step === 2 && sessionId && (
        <Step2ModeSelection
          shopId={shopId}
          sessionId={sessionId}
          currentDraft={draft}
          onBack={handleStep2Back}
          onComplete={handleStep2Complete}
        />
      )}

      {!isGenerationStep && step === 2 && !sessionId && (
        <Banner tone="warning">
          Complete Step 1 to select products before choosing a build mode.
        </Banner>
      )}

      {!isGenerationStep && step === 3 && sessionId && draft.step2?.mode && (
        <Step3StyleSelection
          shopId={shopId}
          sessionId={sessionId}
          currentDraft={draft}
          onBack={handleStep3Back}
          onComplete={handleStep3Complete}
        />
      )}

      {!isGenerationStep && step === 3 && (!sessionId || !draft.step2?.mode) && (
        <Banner tone="warning">
          Complete Steps 1 and 2 before configuring your design.
        </Banner>
      )}

      {!isGenerationStep && step === 4 && sessionId && (
        <Step4ContentSelection
          shopId={shopId}
          sessionId={sessionId}
          currentDraft={draft}
          onBack={handleStep4Back}
          onComplete={handleStep4Complete}
        />
      )}

      {!isGenerationStep && step === 4 && !sessionId && (
        <Banner tone="warning">
          Complete the previous steps before configuring store content.
        </Banner>
      )}

      {!isGenerationStep && step === 5 && sessionId && (
        <Step5VisualSelection
          shopId={shopId}
          sessionId={sessionId}
          currentDraft={draft}
          onBack={handleStep5Back}
          onComplete={handleStep5Complete}
        />
      )}

      {!isGenerationStep && step === 5 && !sessionId && (
        <Banner tone="warning">
          Complete the previous steps before configuring store visuals.
        </Banner>
      )}

      {isGenerationStep && sessionId && (
        <Step6GenerationProgress
          shopId={shopId}
          sessionId={sessionId}
          onFinish={handleGenerationFinish}
          onRetry={handleGenerationRetry}
        />
      )}

      {isGenerationStep && !sessionId && (
        <Banner tone="critical">
          Missing session context. Return to Step 1 and start the wizard again.
        </Banner>
      )}
    </BlockStack>
  );
}
