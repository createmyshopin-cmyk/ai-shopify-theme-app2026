'use client';

import dynamic from 'next/dynamic';
import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import {
  Badge,
  Banner,
  BlockStack,
  Box,
  Button,
  Card,
  DataTable,
  Icon,
  InlineStack,
  Layout,
  Page,
  ProgressBar,
  Select,
  Spinner,
  Text,
  TextField,
} from '@shopify/polaris';
import {
  AutomationIcon,
  ClockIcon,
  PageIcon,
  PaintBrushFlatIcon,
} from '@shopify/polaris-icons';

import { supabase } from '@/lib/supabase-client';
import { useShopId } from '@/lib/hooks/useShopId';
import { ThemeBuilder } from './components/ThemeBuilder';

const StoreBuilderWizard = dynamic(
  () =>
    import('./components/StoreBuilderWizard').then((mod) => ({
      default: mod.StoreBuilderWizard,
    })),
  {
    ssr: false,
    loading: () => (
      <Card>
        <InlineStack align="center" blockAlign="center" gap="300">
          <Spinner size="small" />
          <Text as="span" tone="subdued">
            Loading store builder…
          </Text>
        </InlineStack>
      </Card>
    ),
  },
);

type TemplateTarget = 'index.json' | 'product.json';

type GenerationStage =
  | 'idle'
  | 'vector_lookup'
  | 'assembling_json'
  | 'deploying';

type TaskStatus = 'pending' | 'processing' | 'completed' | 'failed';

interface RecentLayout {
  id: string;
  name: string;
  template: TemplateTarget;
  status: 'completed' | 'failed' | 'draft';
  createdAt: string;
}

interface UserPromptRow {
  prompt_id: number;
  user_input: string;
  created_at: string;
  AiTasks: { task_status: TaskStatus }[] | null;
  GeneratedLayouts: { target_template: string; status: string | null }[] | null;
}

const GENERATION_STEPS: { key: GenerationStage; label: string }[] = [
  { key: 'vector_lookup', label: 'Vector lookup...' },
  { key: 'assembling_json', label: 'Assembling JSON structures via OpenRouter...' },
  { key: 'deploying', label: 'Deploying to Live Theme...' },
];

const TEMPLATE_OPTIONS = [
  { label: 'Landing Page (index.json)', value: 'index.json' },
  { label: 'Product Page (product.json)', value: 'product.json' },
];

function formatDate(iso: string): string {
  return new Intl.DateTimeFormat('en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(iso));
}

function statusBadge(status: RecentLayout['status']) {
  switch (status) {
    case 'completed':
      return <Badge tone="success">Completed</Badge>;
    case 'failed':
      return <Badge tone="critical">Failed</Badge>;
    default:
      return <Badge tone="info">Draft</Badge>;
  }
}

function templateLabel(template: TemplateTarget): string {
  return template === 'index.json' ? 'Landing Page' : 'Product Page';
}

function taskStatusToStage(status: TaskStatus): {
  stage: GenerationStage;
  progress: number;
  isTerminal: boolean;
} {
  switch (status) {
    case 'pending':
      return { stage: 'vector_lookup', progress: 33, isTerminal: false };
    case 'processing':
      return { stage: 'assembling_json', progress: 66, isTerminal: false };
    case 'completed':
      return { stage: 'deploying', progress: 100, isTerminal: true };
    case 'failed':
      return { stage: 'idle', progress: 0, isTerminal: true };
    default:
      return { stage: 'vector_lookup', progress: 10, isTerminal: false };
  }
}

function mapPromptToRecentLayout(row: UserPromptRow): RecentLayout {
  const taskStatus = row.AiTasks?.[0]?.task_status;
  const layout = row.GeneratedLayouts?.[0];
  const template = (layout?.target_template ?? 'index.json') as TemplateTarget;

  let status: RecentLayout['status'] = 'draft';
  if (taskStatus === 'completed' || layout?.status === 'completed') {
    status = 'completed';
  } else if (taskStatus === 'failed') {
    status = 'failed';
  }

  const name =
    row.user_input.length > 60 ? `${row.user_input.slice(0, 57)}...` : row.user_input;

  return {
    id: String(row.prompt_id),
    name,
    template,
    status,
    createdAt: row.created_at,
  };
}

function DashboardPageFallback() {
  return (
    <Page
      title="AI Theme Builder"
      subtitle="Design storefront layouts with natural language"
    >
      <Layout>
        <Layout.Section>
          <Card>
            <InlineStack align="center" blockAlign="center" gap="300">
              <Spinner size="large" />
              <Text as="p" tone="subdued">
                Loading dashboard...
              </Text>
            </InlineStack>
          </Card>
        </Layout.Section>
      </Layout>
    </Page>
  );
}

function DashboardPageContent() {
  const shopId = useShopId();

  const [prompt, setPrompt] = useState('');
  const [template, setTemplate] = useState<TemplateTarget>('index.json');
  const [isGenerating, setIsGenerating] = useState(false);
  const [generationStage, setGenerationStage] = useState<GenerationStage>('idle');
  const [progress, setProgress] = useState(0);
  const [activePromptId, setActivePromptId] = useState<number | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [recentLayouts, setRecentLayouts] = useState<RecentLayout[]>([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const fetchRecentLayouts = useCallback(async () => {
    if (!shopId) return;

    setIsLoadingHistory(true);
    const { data, error } = await supabase
      .from('UserPrompts')
      .select(
        'prompt_id, user_input, created_at, AiTasks(task_status), GeneratedLayouts(target_template, status)',
      )
      .eq('shop_id', shopId)
      .order('created_at', { ascending: false })
      .limit(10);

    if (!error && data) {
      setRecentLayouts(data.map((row) => mapPromptToRecentLayout(row as UserPromptRow)));
    }
    setIsLoadingHistory(false);
  }, [shopId]);

  const applyTaskStatus = useCallback((status: TaskStatus) => {
    const { stage, progress: nextProgress, isTerminal } = taskStatusToStage(status);

    if (status === 'failed') {
      setErrorMessage('Layout generation failed. Please try again.');
      setIsGenerating(false);
      setGenerationStage('idle');
      setProgress(0);
      setActivePromptId(null);
      void fetchRecentLayouts();
      return;
    }

    setGenerationStage(stage);
    setProgress(nextProgress);

    if (isTerminal) {
      setIsGenerating(false);
      setActivePromptId(null);
      void fetchRecentLayouts();
      setTimeout(() => {
        setGenerationStage('idle');
        setProgress(0);
      }, 1200);
    }
  }, [fetchRecentLayouts]);

  useEffect(() => {
    void fetchRecentLayouts();
  }, [fetchRecentLayouts]);

  useEffect(() => {
    if (!activePromptId) return;

    const channel = supabase
      .channel(`prompt-task-${activePromptId}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'AiTasks',
          filter: `prompt_id=eq.${activePromptId}`,
        },
        (payload) => {
          const status = (payload.new as { task_status: TaskStatus }).task_status;
          applyTaskStatus(status);
        },
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [activePromptId, applyTaskStatus]);

  const handleGenerate = useCallback(async () => {
    if (!prompt.trim() || isGenerating) return;

    if (!shopId) {
      setErrorMessage('Missing shop context. Open this app from your Shopify admin.');
      return;
    }

    setErrorMessage(null);
    setIsGenerating(true);
    setProgress(10);
    setGenerationStage('vector_lookup');

    try {
      const response = await fetch('/api/prompts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          shopId,
          userInput: prompt.trim(),
          targetTemplate: template,
        }),
      });

      const body = (await response.json().catch(() => null)) as {
        error?: string;
        promptId?: number;
      } | null;

      if (!response.ok) {
        throw new Error(body?.error ?? 'Failed to submit prompt');
      }

      if (!body?.promptId) {
        throw new Error('Prompt ID was not returned');
      }

      setActivePromptId(body.promptId);

      const { data: task } = await supabase
        .from('AiTasks')
        .select('task_status')
        .eq('prompt_id', promptId)
        .maybeSingle();

      if (task?.task_status) {
        applyTaskStatus(task.task_status as TaskStatus);
      }

      void fetchRecentLayouts();
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Failed to submit prompt');
      setIsGenerating(false);
      setGenerationStage('idle');
      setProgress(0);
      setActivePromptId(null);
    }
  }, [prompt, isGenerating, shopId, template, applyTaskStatus, fetchRecentLayouts]);

  const currentStatusLabel = useMemo(() => {
    if (!isGenerating) return 'Ready to generate';
    const step = GENERATION_STEPS.find((s) => s.key === generationStage);
    return step?.label ?? 'Processing...';
  }, [isGenerating, generationStage]);

  const canGenerate =
    Boolean(prompt.trim()) && Boolean(template) && Boolean(shopId) && !isGenerating;

  const historyRows = recentLayouts.map((layout) => [
    layout.name,
    templateLabel(layout.template),
    statusBadge(layout.status),
    formatDate(layout.createdAt),
  ]);

  return (
    <Page
      title="AI Theme Builder"
      subtitle="Design storefront layouts with natural language"
      primaryAction={{
        content: 'Generate Template',
        icon: AutomationIcon,
        onAction: handleGenerate,
        loading: isGenerating,
        disabled: !canGenerate,
      }}
    >
      <Layout>
        {errorMessage && (
          <Layout.Section>
            <Banner tone="critical" onDismiss={() => setErrorMessage(null)}>
              {errorMessage}
            </Banner>
          </Layout.Section>
        )}

        <Layout.Section>
          <Card>
            <BlockStack gap="400">
              <InlineStack align="space-between" blockAlign="center">
                <InlineStack gap="200" blockAlign="center">
                  <Icon source={PaintBrushFlatIcon} tone="base" />
                  <BlockStack gap="050">
                    <Text as="h2" variant="headingMd">
                      Welcome back
                    </Text>
                    <Text as="p" tone="subdued">
                      {!mounted
                        ? 'Loading store connection...'
                        : shopId
                          ? 'Your app is connected and ready to generate theme sections.'
                          : 'Open this app from Shopify admin to connect your store.'}
                    </Text>
                  </BlockStack>
                </InlineStack>
                <Badge tone={mounted && shopId ? 'success' : 'warning'}>
                  {!mounted ? 'Connecting' : shopId ? 'App active' : 'No shop'}
                </Badge>
              </InlineStack>
            </BlockStack>
          </Card>
        </Layout.Section>

        <Layout.Section>
          <StoreBuilderWizard />
        </Layout.Section>

        <Layout.Section>
          <ThemeBuilder shopId={shopId} />
        </Layout.Section>

        <Layout.Section>
          <Card>
            <BlockStack gap="400">
              <Text as="h2" variant="headingMd">
                Layout prompt
              </Text>
              <Text as="p" tone="subdued">
                Describe the section or page layout you want. For example: &quot;Create a luxury
                dark mode clothing hero section&quot;.
              </Text>
              <TextField
                label="Generation prompt"
                labelHidden
                value={prompt}
                onChange={setPrompt}
                multiline={4}
                autoComplete="off"
                placeholder="Create a luxury dark mode clothing hero section..."
                disabled={isGenerating}
              />
              <Select
                label="Page template"
                options={TEMPLATE_OPTIONS}
                value={template}
                onChange={(value) => setTemplate(value as TemplateTarget)}
                disabled={isGenerating}
              />
              <Box>
                <Button
                  variant="primary"
                  size="large"
                  icon={AutomationIcon}
                  onClick={handleGenerate}
                  loading={isGenerating}
                  disabled={!canGenerate}
                >
                  Generate Template
                </Button>
              </Box>
            </BlockStack>
          </Card>
        </Layout.Section>

        <Layout.Section>
          <Card>
            <BlockStack gap="400">
              <InlineStack align="space-between" blockAlign="center">
                <InlineStack gap="200" blockAlign="center">
                  <Icon source={PageIcon} tone="base" />
                  <Text as="h2" variant="headingMd">
                    Generation progress
                  </Text>
                </InlineStack>
                {isGenerating && <Spinner size="small" />}
              </InlineStack>

              <Text as="p" tone={isGenerating ? undefined : 'subdued'}>
                {currentStatusLabel}
              </Text>

              <ProgressBar progress={progress} size="small" tone="primary" />

              <BlockStack gap="200">
                {GENERATION_STEPS.map((step, index) => {
                  const stepIndex = GENERATION_STEPS.findIndex((s) => s.key === generationStage);
                  const isComplete = isGenerating && stepIndex > index;
                  const isCurrent = isGenerating && generationStage === step.key;

                  return (
                    <InlineStack key={step.key} gap="200" blockAlign="center">
                      <Box
                        width="8px"
                        minHeight="8px"
                        borderRadius="full"
                        background={
                          isComplete || isCurrent ? 'bg-fill-success' : 'bg-fill-secondary'
                        }
                      />
                      <Text as="span" tone={isCurrent ? undefined : 'subdued'}>
                        {step.label}
                      </Text>
                    </InlineStack>
                  );
                })}
              </BlockStack>
            </BlockStack>
          </Card>
        </Layout.Section>

        <Layout.Section>
          <Card>
            <BlockStack gap="400">
              <InlineStack gap="200" blockAlign="center">
                <Icon source={ClockIcon} tone="base" />
                <Text as="h2" variant="headingMd">
                  Recent layouts
                </Text>
                {isLoadingHistory && <Spinner size="small" />}
              </InlineStack>
              <DataTable
                columnContentTypes={['text', 'text', 'text', 'text']}
                headings={['Layout', 'Template', 'Status', 'Created']}
                rows={historyRows}
                hoverable
              />
            </BlockStack>
          </Card>
        </Layout.Section>
      </Layout>
    </Page>
  );
}

export default function DashboardPage() {
  return (
    <Suspense fallback={<DashboardPageFallback />}>
      <DashboardPageContent />
    </Suspense>
  );
}
