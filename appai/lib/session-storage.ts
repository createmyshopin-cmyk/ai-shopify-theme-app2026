import { Session } from '@shopify/shopify-api';
import type { SessionStorage } from '@shopify/shopify-app-session-storage';

import { decrypt, encrypt } from './crypto';
import { prisma } from './prisma';

/** Serialized session fields stored encrypted in Shops.token */
interface StoredSessionPayload {
  id: string;
  state: string;
  isOnline: boolean;
  scope?: string;
  expires?: string;
  accessToken?: string;
  refreshToken?: string;
  refreshTokenExpires?: string;
  onlineAccessInfo?: Session['onlineAccessInfo'];
}

function normalizeShop(shop: string): string {
  return shop
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/$/, '');
}

function shopUrl(shop: string): string {
  return `https://${normalizeShop(shop)}`;
}

function extractShopFromSessionId(id: string): string | undefined {
  if (id.startsWith('offline_')) {
    return normalizeShop(id.slice('offline_'.length));
  }

  const onlinePrefix = 'online_';
  if (id.startsWith(onlinePrefix)) {
    const remainder = id.slice(onlinePrefix.length);
    const separatorIndex = remainder.lastIndexOf('_');
    if (separatorIndex === -1) {
      return normalizeShop(remainder);
    }
    return normalizeShop(remainder.slice(0, separatorIndex));
  }

  const underscoreIndex = id.indexOf('_');
  if (underscoreIndex > 0) {
    return normalizeShop(id.slice(underscoreIndex + 1));
  }

  return undefined;
}

function serializeSession(session: Session): StoredSessionPayload {
  return {
    id: session.id,
    state: session.state,
    isOnline: session.isOnline,
    scope: session.scope,
    expires: session.expires?.toISOString(),
    accessToken: session.accessToken,
    refreshToken: session.refreshToken,
    refreshTokenExpires: session.refreshTokenExpires?.toISOString(),
    onlineAccessInfo: session.onlineAccessInfo,
  };
}

function deserializeSession(payload: StoredSessionPayload): Session {
  return new Session({
    id: payload.id,
    shop: extractShopFromSessionId(payload.id) ?? '',
    state: payload.state,
    isOnline: payload.isOnline,
    scope: payload.scope,
    expires: payload.expires ? new Date(payload.expires) : undefined,
    accessToken: payload.accessToken,
    refreshToken: payload.refreshToken,
    refreshTokenExpires: payload.refreshTokenExpires
      ? new Date(payload.refreshTokenExpires)
      : undefined,
    onlineAccessInfo: payload.onlineAccessInfo,
  });
}

async function ensureConfiguration(shopId: string): Promise<void> {
  await prisma.configurations.upsert({
    where: { shop_id: shopId },
    create: { shop_id: shopId },
    update: {},
  });
}

/**
 * Prisma-backed session storage mapped to the existing Shops table.
 * Session data is encrypted and stored in Shops.token; shop_id holds the normalized shop domain.
 */
export class PrismaShopSessionStorage implements SessionStorage {
  async storeSession(session: Session): Promise<boolean> {
    const shopId = normalizeShop(session.shop);

    // Only persist offline sessions to avoid overwriting the permanent offline access token with short-lived online sessions
    if (!session.isOnline) {
      const payload = serializeSession(session);
      const encryptedToken = encrypt(JSON.stringify(payload));

      await prisma.shops.upsert({
        where: { shop_id: shopId },
        create: {
          shop_id: shopId,
          shop_url: shopUrl(session.shop),
          token: encryptedToken,
        },
        update: {
          shop_url: shopUrl(session.shop),
          token: encryptedToken,
        },
      });
    }

    await ensureConfiguration(shopId);
    return true;
  }

  async loadSession(id: string): Promise<Session | undefined> {
    const shopId = extractShopFromSessionId(id);
    if (!shopId) {
      return undefined;
    }

    const shop = await prisma.shops.findUnique({ where: { shop_id: shopId } });
    if (!shop) {
      return undefined;
    }

    try {
      const payload = JSON.parse(decrypt(shop.token)) as StoredSessionPayload;
      if (payload.id !== id) {
        return undefined;
      }

      const session = deserializeSession(payload);
      session.shop = shopId;
      return session;
    } catch {
      return undefined;
    }
  }

  async deleteSession(id: string): Promise<boolean> {
    const shopId = extractShopFromSessionId(id);
    if (!shopId) {
      return false;
    }

    const shop = await prisma.shops.findUnique({ where: { shop_id: shopId } });
    if (!shop) {
      return false;
    }

    try {
      const payload = JSON.parse(decrypt(shop.token)) as StoredSessionPayload;
      if (payload.id !== id) {
        return false;
      }
    } catch {
      return false;
    }

    await prisma.shops.delete({ where: { shop_id: shopId } });
    return true;
  }

  async deleteSessions(ids: string[]): Promise<boolean> {
    const results = await Promise.all(ids.map((id) => this.deleteSession(id)));
    return results.every(Boolean);
  }

  async findSessionsByShop(shop: string): Promise<Session[]> {
    const shopId = normalizeShop(shop);
    const record = await prisma.shops.findUnique({ where: { shop_id: shopId } });

    if (!record) {
      return [];
    }

    try {
      const payload = JSON.parse(decrypt(record.token)) as StoredSessionPayload;
      const session = deserializeSession(payload);
      session.shop = shopId;
      return [session];
    } catch {
      return [];
    }
  }
}

export const sessionStorage = new PrismaShopSessionStorage();
