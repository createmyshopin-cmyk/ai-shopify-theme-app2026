import type { NextRequest } from 'next/server';

import { prisma } from '@/lib/prisma';
import { normalizeShop } from '@/lib/shopify-shop-client';

export class ShopAuthError extends Error {
  readonly status: number;

  constructor(message: string, status = 401) {
    super(message);
    this.name = 'ShopAuthError';
    this.status = status;
  }
}

export interface AuthenticateShopOptions {
  shopFromBody?: string;
}

function extractShopFromAuthorizationHeader(
  authorization: string | null,
): string {
  if (!authorization) {
    return '';
  }

  const [scheme, value] = authorization.split(' ', 2);
  if (!value || scheme.toLowerCase() !== 'bearer') {
    return '';
  }

  return value.trim();
}

/**
 * Validates that a shop is present and has an installed offline session in Shops.
 * Shop domain may be supplied via options, Authorization: Bearer <shop>, or ?shop= query.
 */
export async function authenticateShop(
  request: NextRequest,
  options: AuthenticateShopOptions = {},
): Promise<{ shopId: string }> {
  const shopRaw =
    options.shopFromBody?.trim() ||
    extractShopFromAuthorizationHeader(request.headers.get('authorization')) ||
    request.nextUrl.searchParams.get('shop')?.trim() ||
    '';

  const shopId = normalizeShop(shopRaw);

  if (!shopId) {
    throw new ShopAuthError('Missing shop identifier', 401);
  }

  const shopRecord = await prisma.shops.findUnique({
    where: { shop_id: shopId },
    select: { token: true },
  });

  if (!shopRecord?.token) {
    throw new ShopAuthError(
      'No Shopify offline session found for this shop. Re-install or re-authenticate the app.',
      401,
    );
  }

  return { shopId };
}
