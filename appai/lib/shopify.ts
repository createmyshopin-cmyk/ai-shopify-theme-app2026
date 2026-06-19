import '@shopify/shopify-api/adapters/node';
import { ApiVersion, LogSeverity, shopifyApi } from '@shopify/shopify-api';

import { sessionStorage } from './session-storage';

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} environment variable is required`);
  }
  return value;
}

function parseAppUrl(): { hostName: string; hostScheme: 'http' | 'https' } {
  const appUrl = requireEnv('SHOPIFY_APP_URL');
  const parsed = new URL(appUrl);

  return {
    hostName: parsed.host,
    hostScheme: parsed.protocol === 'https:' ? 'https' : 'http',
  };
}

function parseScopes(): string[] {
  const raw = process.env.SHOPIFY_SCOPES ?? '';
  return raw
    .split(',')
    .map((scope) => scope.trim())
    .filter(Boolean);
}

const { hostName, hostScheme } = parseAppUrl();

const shopify = shopifyApi({
  apiKey: requireEnv('SHOPIFY_CLIENT_ID'),
  apiSecretKey: requireEnv('SHOPIFY_CLIENT_SECRET'),
  scopes: parseScopes(),
  hostName,
  hostScheme,
  apiVersion: ApiVersion.January26,
  isEmbeddedApp: true,
  logger: {
    level: process.env.NODE_ENV === 'development' ? LogSeverity.Info : LogSeverity.Error,
    httpRequests: process.env.NODE_ENV === 'development',
    timestamps: true,
  },
});

export { sessionStorage, shopify };
export default shopify;
