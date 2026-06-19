export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';

import { authenticateShop, ShopAuthError } from '@/lib/auth.server';
import { readJsonBody } from '@/lib/read-json-body';
import { inngest } from '@/app/inngest/client';
import { prisma } from '@/lib/prisma';
import {
  createEmptyDraft,
  isStoreBuilderDraft,
  mergeDraft,
  parsePartialDraft,
  type StoreBuilderDraft,
  type StoreBuilderSessionStatus,
} from '@/lib/store-builder-draft';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const VALID_STATUSES = new Set<StoreBuilderSessionStatus>([
  'draft',
  'generating',
  'completed',
  'failed',
]);

type SessionsBody = {
  shop?: unknown;
  shopId?: unknown;
  sessionId?: unknown;
  current_step?: unknown;
  status?: unknown;
  draft?: unknown;
};

function readShopFromBody(body: SessionsBody): string {
  if (typeof body.shop === 'string' && body.shop.trim()) {
    return body.shop.trim();
  }

  if (typeof body.shopId === 'string' && body.shopId.trim()) {
    return body.shopId.trim();
  }

  return '';
}

function parseCurrentStep(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 5) {
    throw new ShopAuthError('current_step must be an integer between 1 and 5', 400);
  }

  return value;
}

function parseStatus(value: unknown): StoreBuilderSessionStatus {
  if (value === undefined) {
    return 'draft';
  }

  if (typeof value !== 'string' || !VALID_STATUSES.has(value as StoreBuilderSessionStatus)) {
    throw new ShopAuthError(
      'status must be one of: draft, generating, completed, failed',
      400,
    );
  }

  return value as StoreBuilderSessionStatus;
}

function parseDraft(value: unknown): StoreBuilderDraft {
  if (value === undefined) {
    return createEmptyDraft();
  }

  if (!isStoreBuilderDraft(value)) {
    throw new ShopAuthError('draft must be a valid StoreBuilderDraft object', 400);
  }

  return value;
}

function parseSessionId(value: unknown): string | undefined {
  if (value === undefined || value === null || value === '') {
    return undefined;
  }

  if (typeof value !== 'string' || !UUID_REGEX.test(value.trim())) {
    throw new ShopAuthError('sessionId must be a valid UUID', 400);
  }

  return value.trim();
}

function parseRequiredSessionId(value: unknown): string {
  const sessionId = parseSessionId(value);

  if (!sessionId) {
    throw new ShopAuthError('sessionId is required', 400);
  }

  return sessionId;
}

function parsePartialDraftOrThrow(value: unknown): Partial<StoreBuilderDraft> {
  try {
    return parsePartialDraft(value);
  } catch (error) {
    throw new ShopAuthError(
      error instanceof Error ? error.message : 'Invalid draft payload',
      400,
    );
  }
}

async function persistBuilderSession(params: {
  shopId: string;
  sessionId: string;
  currentStep: number;
  status: StoreBuilderSessionStatus;
  incomingDraft: Partial<StoreBuilderDraft>;
}): Promise<
  | { error: 'not_found' | 'forbidden' }
  | { sessionId: string; current_step: number; status: StoreBuilderSessionStatus }
> {
  const existing = await prisma.storeBuilderSessions.findUnique({
    where: { session_id: params.sessionId },
  });

  if (!existing) {
    return { error: 'not_found' };
  }

  if (existing.shop_id !== params.shopId) {
    return { error: 'forbidden' };
  }

  const existingDraft = isStoreBuilderDraft(existing.draft)
    ? existing.draft
    : createEmptyDraft();
  const mergedDraft = mergeDraft(existingDraft, params.incomingDraft);

  const updated = await prisma.storeBuilderSessions.update({
    where: { session_id: params.sessionId },
    data: {
      current_step: params.currentStep,
      status: params.status,
      draft: mergedDraft as unknown as Prisma.InputJsonValue,
    },
    select: { session_id: true, current_step: true, status: true },
  });

  return {
    sessionId: updated.session_id,
    current_step: updated.current_step,
    status: updated.status as StoreBuilderSessionStatus,
  };
}

function sessionErrorResponse(error: 'not_found' | 'forbidden'): NextResponse {
  if (error === 'not_found') {
    return NextResponse.json({ error: 'Builder session not found' }, { status: 404 });
  }

  return NextResponse.json(
    { error: 'Builder session does not belong to this shop' },
    { status: 403 },
  );
}

export async function GET(request: NextRequest) {
  try {
    const shopFromQuery =
      request.nextUrl.searchParams.get('shopId')?.trim() ||
      request.nextUrl.searchParams.get('shop')?.trim() ||
      '';
    const { shopId } = await authenticateShop(request, { shopFromBody: shopFromQuery });

    const sessionId = parseRequiredSessionId(
      request.nextUrl.searchParams.get('sessionId'),
    );

    const record = await prisma.storeBuilderSessions.findUnique({
      where: { session_id: sessionId },
      select: {
        session_id: true,
        shop_id: true,
        status: true,
        draft: true,
        updated_at: true,
      },
    });

    if (!record) {
      return NextResponse.json({ error: 'Builder session not found' }, { status: 404 });
    }

    if (record.shop_id !== shopId) {
      return sessionErrorResponse('forbidden');
    }

    return NextResponse.json(
      {
        sessionId: record.session_id,
        status: record.status,
        draft: record.draft,
        updatedAt: record.updated_at.toISOString(),
      },
      {
        status: 200,
        headers: {
          'Cache-Control': 'no-store, no-cache, must-revalidate',
          Pragma: 'no-cache',
        },
      },
    );
  } catch (error) {
    if (error instanceof ShopAuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }

    console.error('[builder/sessions] Failed to load session:', error);
    return NextResponse.json({ error: 'Failed to load builder session' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await readJsonBody<SessionsBody>(request);
    if (!body) {
      return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
    }

    const shopFromBody = readShopFromBody(body);
    const { shopId } = await authenticateShop(request, { shopFromBody });

    const sessionId = parseSessionId(body.sessionId);
    const currentStep = parseCurrentStep(body.current_step ?? 1);
    const status = parseStatus(body.status);
    const incomingDraft = parseDraft(body.draft);

    if (sessionId) {
      const result = await persistBuilderSession({
        shopId,
        sessionId,
        currentStep,
        status,
        incomingDraft,
      });

      if ('error' in result) {
        return sessionErrorResponse(result.error);
      }

      return NextResponse.json(
        { sessionId: result.sessionId, current_step: result.current_step },
        { status: 200 },
      );
    }

    const created = await prisma.storeBuilderSessions.create({
      data: {
        shop_id: shopId,
        current_step: currentStep,
        status,
        draft: incomingDraft as unknown as Prisma.InputJsonValue,
      },
      select: { session_id: true, current_step: true },
    });

    return NextResponse.json(
      { sessionId: created.session_id, current_step: created.current_step },
      { status: 201 },
    );
  } catch (error) {
    if (error instanceof ShopAuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }

    console.error('[builder/sessions] Failed to persist session:', error);
    return NextResponse.json({ error: 'Failed to save builder session' }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const body = await readJsonBody<SessionsBody>(request);
    if (!body) {
      return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
    }

    const shopFromBody = readShopFromBody(body);
    const { shopId } = await authenticateShop(request, { shopFromBody });

    const sessionId = parseRequiredSessionId(body.sessionId);
    const currentStep = parseCurrentStep(body.current_step ?? 2);
    const status = parseStatus(body.status);
    const incomingDraft = parsePartialDraftOrThrow(body.draft);

    const result = await persistBuilderSession({
      shopId,
      sessionId,
      currentStep,
      status,
      incomingDraft,
    });

    if ('error' in result) {
      return sessionErrorResponse(result.error);
    }

    if (status === 'generating') {
      try {
        await inngest.send({
          name: 'store.builder.generate',
          data: { shopId, sessionId },
        });
      } catch (inngestError) {
        await prisma.storeBuilderSessions.updateMany({
          where: { session_id: sessionId, shop_id: shopId },
          data: { status: 'draft' },
        });

        console.error('[builder/sessions] Failed to enqueue generation:', inngestError);
        return NextResponse.json(
          { error: 'Failed to start store generation worker' },
          { status: 500 },
        );
      }
    }

    return NextResponse.json(
      { sessionId: result.sessionId, current_step: result.current_step },
      { status: 200 },
    );
  } catch (error) {
    if (error instanceof ShopAuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }

    console.error('[builder/sessions] Failed to update session:', error);
    return NextResponse.json({ error: 'Failed to update builder session' }, { status: 500 });
  }
}
