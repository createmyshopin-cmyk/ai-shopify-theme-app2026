import { prisma } from '@/lib/prisma';

export const SHOPIFY_STORE_BUILDER_PROMPT_KEY = 'shopify_store_builder';

export interface ResolvedStoreBuilderPrompts {
  systemPrompt: string;
  superPrompt: string;
  source: 'database' | 'fallback';
}

export async function loadStoreBuilderPrompts(fallbacks: {
  systemPrompt: string;
  superPrompt: string;
}): Promise<ResolvedStoreBuilderPrompts> {
  try {
    if (!prisma.promptTemplate) {
      console.warn(
        '[prompt-template] Prisma promptTemplate delegate missing; using hardcoded fallbacks.',
      );
      return { ...fallbacks, source: 'fallback' };
    }

    const template = await prisma.promptTemplate.findUnique({
      where: { key: SHOPIFY_STORE_BUILDER_PROMPT_KEY },
      select: {
        systemPrompt: true,
        superPrompt: true,
      },
    });

    if (!template) {
      return { ...fallbacks, source: 'fallback' };
    }

    const systemPrompt = template.systemPrompt?.trim() || fallbacks.systemPrompt;
    const superPrompt = template.superPrompt?.trim() || fallbacks.superPrompt;
    const usedDatabase =
      Boolean(template.systemPrompt?.trim()) || Boolean(template.superPrompt?.trim());

    return {
      systemPrompt,
      superPrompt,
      source: usedDatabase ? 'database' : 'fallback',
    };
  } catch (error) {
    console.error('[prompt-template] Failed to load prompts from database:', error);
    return { ...fallbacks, source: 'fallback' };
  }
}
