import { decrypt } from "../crypto";

const DEFAULT_API_VERSION = '2026-04';

export interface UserError {
  field: string[];
  message: string;
}

export interface UpsertedThemeFile {
  filename: string;
  body: {
    text: string;
  };
}

export interface ThemeFilesUpsertResponse {
  data?: {
    themeFilesUpsert?: {
      upsertedThemeFiles?: UpsertedThemeFile[];
      userErrors?: UserError[];
    };
  };
  errors?: Array<{ message: string }>;
}

export interface ThemeCreateResponse {
  data?: {
    themeCreate?: {
      theme?: {
        id: string;
        name: string;
        role: string;
      };
      userErrors?: UserError[];
    };
  };
  errors?: Array<{ message: string }>;
}

export interface ThemeGetResponse {
  data?: {
    node?: {
      id: string;
      name: string;
      role: string;
    } | null;
  };
  errors?: Array<{ message: string }>;
}

function resolveAccessToken(encryptedToken: string): string {
  const decrypted = decrypt(encryptedToken).trim();
  try {
    const payload = JSON.parse(decrypted) as { accessToken?: string };
    if (typeof payload.accessToken === "string" && payload.accessToken.length > 0) {
      return payload.accessToken;
    }
  } catch {
    // Plain-text offline token
  }
  if (!decrypted) {
    throw new Error("Decrypted Shopify access token is empty.");
  }
  return decrypted;
}

export class ShopifyGraphQLService {
  private shopId: string;
  private accessToken: string;
  private apiVersion: string;

  constructor(params: {
    shopId: string;
    encryptedToken?: string;
    accessToken?: string;
    apiVersion?: string;
  }) {
    this.shopId = params.shopId
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .replace(/\/$/, '');
    this.apiVersion = params.apiVersion || DEFAULT_API_VERSION;

    if (params.accessToken) {
      this.accessToken = params.accessToken;
    } else if (params.encryptedToken) {
      this.accessToken = resolveAccessToken(params.encryptedToken);
    } else {
      throw new Error('Either accessToken or encryptedToken must be provided.');
    }
  }

  private get endpoint(): string {
    return `https://${this.shopId}/admin/api/${this.apiVersion}/graphql.json`;
  }

  private async request<T>(query: string, variables: Record<string, any> = {}): Promise<T> {
    const response = await fetch(this.endpoint, {
      method: 'POST',
      headers: {
        'X-Shopify-Access-Token': this.accessToken,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ query, variables }),
    });

    const responseBody = await response.text();

    if (!response.ok) {
      throw new Error(`Shopify GraphQL request failed with status ${response.status}: ${responseBody}`);
    }

    const payload = JSON.parse(responseBody) as T & { errors?: Array<{ message: string }> };
    if (payload.errors && payload.errors.length > 0) {
      throw new Error(`Shopify GraphQL returned errors: ${payload.errors.map(e => e.message).join(', ')}`);
    }

    return payload;
  }

  /**
   * Check if a theme ID exists and is valid.
   *
   * @param themeId Global ID or numeric theme ID.
   * @returns boolean indicating if the theme exists.
   */
  async themeExists(themeId: string): Promise<boolean> {
    const formattedId = themeId.startsWith('gid://') ? themeId : `gid://shopify/OnlineStoreTheme/${themeId}`;
    const query = `
      query getTheme($id: ID!) {
        node(id: $id) {
          ... on OnlineStoreTheme {
            id
            name
          }
        }
      }
    `;

    try {
      const res = await this.request<ThemeGetResponse>(query, { id: formattedId });
      return !!res?.data?.node;
    } catch {
      return false;
    }
  }

  /**
   * Returns true when the theme already contains the given asset filename.
   */
  async themeAssetExists(themeId: string, filename: string): Promise<boolean> {
    const formattedThemeId = themeId.startsWith('gid://')
      ? themeId
      : `gid://shopify/OnlineStoreTheme/${themeId}`;

    const query = `
      query themeAssetExists($themeId: ID!, $filenames: [String!]!) {
        theme(id: $themeId) {
          files(filenames: $filenames, first: 1) {
            nodes {
              filename
            }
          }
        }
      }
    `;

    const res = await this.request<{
      data?: {
        theme?: {
          files?: {
            nodes?: Array<{ filename?: string }>;
          };
        };
      };
    }>(query, {
      themeId: formattedThemeId,
      filenames: [filename],
    });

    const nodes = res.data?.theme?.files?.nodes ?? [];
    return nodes.some((node) => node.filename === filename);
  }

  /**
   * Create a new draft theme.
   * Prefer creating an empty theme via REST in deploy flows; this GraphQL helper
   * requires a public ZIP `source` URL when no local files are uploaded afterward.
   *
   * @param name Name of the draft theme.
   * @param sourceUrl URL of the theme template ZIP file (defaults to latest Dawn theme ZIP).
   * @param role The theme role ('UNPUBLISHED' or 'DEVELOPMENT').
   * @returns The created theme's global GraphQL ID.
   */
  async themeCreate(
    name: string,
    sourceUrl?: string,
    role: 'UNPUBLISHED' | 'DEVELOPMENT' = 'UNPUBLISHED'
  ): Promise<string> {
    if (!sourceUrl) {
      throw new Error(
        'themeCreate requires an explicit sourceUrl. Use REST /themes.json for empty draft themes, then upload the local base theme files.',
      );
    }

    const source = sourceUrl;
    
    const mutation = `
      mutation themeCreate($name: String!, $role: ThemeRole!, $source: URL!) {
        themeCreate(name: $name, role: $role, source: $source) {
          theme {
            id
            name
            role
          }
          userErrors {
            field
            message
          }
        }
      }
    `;

    const res = await this.request<ThemeCreateResponse>(mutation, {
      name,
      role,
      source
    });

    const errors = res.data?.themeCreate?.userErrors;
    if (errors && errors.length > 0) {
      throw new Error(`Failed to create theme: ${errors.map(e => `${e.field.join('.')}: ${e.message}`).join(', ')}`);
    }

    const createdTheme = res.data?.themeCreate?.theme;
    if (!createdTheme?.id) {
      throw new Error('Theme creation succeeded but returned no theme ID.');
    }

    return createdTheme.id;
  }

  /**
   * Upsert theme files to a specific theme.
   *
   * @param themeId Global theme ID or numeric theme ID.
   * @returns List of upserted theme files.
   */
  async themeFilesUpsert(
    themeId: string,
    files: Array<{ filename: string; content: string }>
  ): Promise<UpsertedThemeFile[]> {
    const formattedThemeId = themeId.startsWith('gid://') ? themeId : `gid://shopify/OnlineStoreTheme/${themeId}`;

    const mutation = `
      mutation themeFilesUpsert($themeId: ID!, $files: [ThemeFilesUpsertInput!]!) {
        themeFilesUpsert(themeId: $themeId, files: $files) {
          upsertedThemeFiles {
            body { text }
            filename
          }
          userErrors { field message }
        }
      }
    `;

    const filesInput = files.map(f => ({
      filename: f.filename,
      body: {
        type: 'BASE64',
        value: f.content
      }
    }));

    const res = await this.request<ThemeFilesUpsertResponse>(mutation, {
      themeId: formattedThemeId,
      files: filesInput
    });

    const errors = res.data?.themeFilesUpsert?.userErrors;
    if (errors && errors.length > 0) {
      throw new Error(`Failed to upsert theme files: ${errors.map(e => `${e.field.join('.')}: ${e.message}`).join(', ')}`);
    }

    return res.data?.themeFilesUpsert?.upsertedThemeFiles || [];
  }
}
