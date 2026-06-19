export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

import { NextRequest, NextResponse } from 'next/server';

import { SHOPIFY_STORE_BUILDER_PROMPT_KEY } from '@/lib/ai/prompt-template.server';
import { prisma } from '@/lib/prisma';
import { readJsonBody } from '@/lib/read-json-body';

const EMPTY_PROMPTS = {
  systemPrompt: '',
  superPrompt: '',
};

export async function GET() {
  try {
    if (!prisma.promptTemplate) {
      console.error(
        'Prisma Fetch Error: promptTemplate delegate is missing. Run `npx prisma generate` and restart the dev server.',
      );
      return NextResponse.json(EMPTY_PROMPTS, { status: 200 });
    }

    const template = await prisma.promptTemplate.findUnique({
      where: { key: SHOPIFY_STORE_BUILDER_PROMPT_KEY },
    });

    if (!template) {
      return NextResponse.json(EMPTY_PROMPTS, { status: 200 });
    }

    return NextResponse.json({
      systemPrompt: template.systemPrompt ?? '',
      superPrompt: template.superPrompt ?? '',
    });
  } catch (error) {
    console.error('Prisma Fetch Error:', error);
    return NextResponse.json(
      { error: 'Failed to fetch prompts' },
      { status: 500 },
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await readJsonBody<{
      systemPrompt?: string;
      superPrompt?: string;
    }>(request);

    if (!body) {
      return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
    }

    const template = await prisma.promptTemplate.upsert({
      where: { key: SHOPIFY_STORE_BUILDER_PROMPT_KEY },
      create: {
        key: SHOPIFY_STORE_BUILDER_PROMPT_KEY,
        systemPrompt: body.systemPrompt ?? '',
        superPrompt: body.superPrompt ?? '',
      },
      update: {
        systemPrompt: body.systemPrompt ?? '',
        superPrompt: body.superPrompt ?? '',
      },
      select: {
        systemPrompt: true,
        superPrompt: true,
      },
    });

    return NextResponse.json(template);
  } catch (error) {
    console.error('Failed to save AI prompts:', error);
    return NextResponse.json(
      { error: 'Failed to save prompts' },
      { status: 500 },
    );
  }
}
