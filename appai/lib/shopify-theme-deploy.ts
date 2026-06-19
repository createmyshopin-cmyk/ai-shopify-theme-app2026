import { decrypt } from "@/lib/crypto";
import type {
  ShopifySectionConfig,
  ShopifyTemplateConfig,
} from "@/lib/shopify-layout";
import {
  BOILERPLATE_THEME_SECTIONS,
  PREVIEW_THEME_BOOTSTRAP_ASSETS,
  PREVIEW_THEME_LAYOUT_ASSETS,
  AI_PREVIEW_THEME_NAME,
  FORGE_AI_DRAFT_THEME_NAME,
  PUBLISHABLE_SECTION_TYPES,
} from "@/lib/theme-boilerplate-sections";
import {
  applyAiThemeSettingsToSettingsData,
  type AiThemeSettings,
} from "@/lib/ai-theme-settings";
import { clampHorizonLayoutSettings } from "@/lib/horizon-section-schema";
import { sanitizeLayoutSectionSettings } from "@/lib/shopify-layout-settings-sanitize";
import {
  deployFullLocalBaseTheme,
  isLocalBaseThemeDeployed,
} from "@/lib/base-theme-deploy";
import { BASE_THEME_DIR } from "@/lib/base-theme-path";
import { loadHorizonPreviewBaselineAssets, loadHorizonSectionLiquidFromDisk } from "@/lib/horizon-preview-baseline";
import { HORIZON_SECTION_CATEGORIES } from "@/lib/horizon-catalog";
import type { GeneratedShopifyLayout } from "@/lib/store-builder-draft";
import { GENERATED_LAYOUT_IMAGE_SETTING_KEY } from "@/lib/store-builder-draft";

const SHOPIFY_API_VERSION = "2026-04";

interface ShopifyTheme {
  id: number;
  role: string;
  name?: string;
}

interface ShopifyThemeCreateResponse {
  theme?: ShopifyTheme;
}

interface ShopifyThemesResponse {
  themes?: ShopifyTheme[];
}

interface ShopifyAssetResponse {
  asset?: {
    key?: string;
    theme_id?: number;
  };
}

interface ShopifyAssetMetadata {
  key: string;
}

interface ShopifyAssetGetResponse {
  asset?: {
    key?: string;
    value?: string;
  };
}

const SETTINGS_DATA_ASSET_KEY = "config/settings_data.json";

const EMPTY_SETTINGS_DATA_TEMPLATE: Record<string, unknown> = {
  current: {
    sections: {},
    settings: {},
  },
};

const PREVIEW_THEME_SECTION_GROUP_ASSETS = [
  {
    key: "sections/header-group.json",
    value: JSON.stringify({
      name: "Header",
      type: "header",
      sections: {
        header: {
          type: "header",
          settings: {
            logo_position: "middle-left",
            menu: "main-menu",
            show_line_separator: true,
            sticky_header_type: "on-scroll-up",
          },
        },
      },
      order: ["header"],
    }),
  },
  {
    key: "sections/footer-group.json",
    value: JSON.stringify({
      name: "Footer",
      type: "footer",
      sections: {
        footer: {
          type: "footer",
          settings: {
            newsletter_enable: true,
            newsletter_heading: "Subscribe to our emails",
            show_payment_icons: true,
          },
        },
      },
      order: ["footer"],
    }),
  },
] as const;

interface ShopifyAssetsResponse {
  assets?: ShopifyAssetMetadata[];
}

export class ShopifyThemeDeployError extends Error {
  readonly statusCode?: number;
  readonly shopId: string;
  readonly endpoint: string;
  readonly responseBody?: string;

  constructor(
    message: string,
    options: {
      statusCode?: number;
      shopId: string;
      endpoint: string;
      responseBody?: string;
    }
  ) {
    super(message);
    this.name = "ShopifyThemeDeployError";
    this.statusCode = options.statusCode;
    this.shopId = options.shopId;
    this.endpoint = options.endpoint;
    this.responseBody = options.responseBody;
  }
}

function normalizeShopDomain(shopId: string): string {
  return shopId
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\/$/, "");
}

function adminApiUrl(shopId: string, path: string): string {
  return `https://${normalizeShopDomain(shopId)}/admin/api/${SHOPIFY_API_VERSION}${path}`;
}

export function resolveShopAccessToken(encryptedToken: string): string {
  const decrypted = decrypt(encryptedToken).trim();

  try {
    const payload = JSON.parse(decrypted) as { accessToken?: string };
    if (typeof payload.accessToken === "string" && payload.accessToken.length > 0) {
      return payload.accessToken;
    }
  } catch {
    // Plain-text offline token stored directly by the OAuth callback.
  }

  if (!decrypted) {
    throw new Error("Decrypted Shopify access token is empty.");
  }

  return decrypted;
}

async function shopifyAdminRequest<T>(params: {
  shopId: string;
  accessToken: string;
  endpoint: string;
  method: "GET" | "PUT" | "POST";
  body?: unknown;
}): Promise<T> {
  const url = adminApiUrl(params.shopId, params.endpoint);
  const response = await fetch(url, {
    method: params.method,
    headers: {
      "X-Shopify-Access-Token": params.accessToken,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: params.body ? JSON.stringify(params.body) : undefined,
  });

  const responseBody = await response.text();

  if (!response.ok) {
    console.error("Shopify Admin API request failed", {
      shopId: params.shopId,
      endpoint: params.endpoint,
      method: params.method,
      status: response.status,
      body: responseBody,
    });

    throw new ShopifyThemeDeployError(
      `Shopify Admin API ${params.method} ${params.endpoint} failed with status ${response.status}.`,
      {
        statusCode: response.status,
        shopId: params.shopId,
        endpoint: params.endpoint,
        responseBody,
      }
    );
  }

  if (!responseBody.trim()) {
    return {} as T;
  }

  try {
    return JSON.parse(responseBody) as T;
  } catch {
    throw new ShopifyThemeDeployError(
      `Shopify Admin API ${params.method} ${params.endpoint} returned invalid JSON.`,
      {
        statusCode: response.status,
        shopId: params.shopId,
        endpoint: params.endpoint,
        responseBody,
      },
    );
  }
}

async function fetchThemeAssetKeys(
  shopId: string,
  accessToken: string,
  themeId: number
): Promise<Set<string>> {
  const payload = await shopifyAdminRequest<ShopifyAssetsResponse>({
    shopId,
    accessToken,
    endpoint: `/themes/${themeId}/assets.json`,
    method: "GET",
  });

  const sectionKeys = new Set<string>();
  if (payload.assets) {
    for (const asset of payload.assets) {
      if (asset.key.startsWith("sections/") && asset.key.endsWith(".liquid")) {
        const type = asset.key.replace("sections/", "").replace(".liquid", "");
        sectionKeys.add(type);
      }
    }
  }
  return sectionKeys;
}

async function fetchActiveThemeId(
  shopId: string,
  accessToken: string
): Promise<number> {
  const payload = await shopifyAdminRequest<ShopifyThemesResponse>({
    shopId,
    accessToken,
    endpoint: "/themes.json",
    method: "GET",
  });

  const activeTheme = payload.themes?.find((theme) => theme.role === "main");
  if (!activeTheme?.id) {
    throw new ShopifyThemeDeployError(
      "No active Shopify theme with role 'main' was found.",
      {
        shopId,
        endpoint: "/themes.json",
      }
    );
  }

  return activeTheme.id;
}

async function findAiPreviewThemeId(
  shopId: string,
  accessToken: string
): Promise<number | null> {
  const payload = await shopifyAdminRequest<ShopifyThemesResponse>({
    shopId,
    accessToken,
    endpoint: "/themes.json",
    method: "GET",
  });

  const previewTheme = payload.themes?.find(
    (theme) => theme.name?.trim() === AI_PREVIEW_THEME_NAME
  );

  return previewTheme?.id ?? null;
}

async function createAiPreviewTheme(
  shopId: string,
  accessToken: string
): Promise<number> {
  const payload = await shopifyAdminRequest<ShopifyThemeCreateResponse>({
    shopId,
    accessToken,
    endpoint: "/themes.json",
    method: "POST",
    body: {
      theme: {
        name: AI_PREVIEW_THEME_NAME,
        role: "unpublished",
      },
    },
  });

  const themeId = payload.theme?.id;
  if (!themeId) {
    throw new ShopifyThemeDeployError(
      "Shopify did not return a theme ID when creating the AI preview theme.",
      {
        shopId,
        endpoint: "/themes.json",
      }
    );
  }

  // Horizon Pro baseline (spacing-style + core CSS) before boilerplate sections.
  await deployHorizonPreviewBaseline({ shopId, accessToken, themeId });

  for (const asset of PREVIEW_THEME_BOOTSTRAP_ASSETS) {
    await uploadThemeAsset({
      shopId,
      accessToken,
      themeId,
      assetKey: asset.key,
      value: asset.value,
    });
  }

  return themeId;
}

export async function ensureAiPreviewThemeId(params: {
  shopId: string;
  encryptedToken: string;
}): Promise<number> {
  const accessToken = resolveShopAccessToken(params.encryptedToken);
  const existingThemeId = await findAiPreviewThemeId(params.shopId, accessToken);

  if (existingThemeId) {
    await ensureHorizonPreviewBaseline({
      shopId: params.shopId,
      accessToken,
      themeId: existingThemeId,
    });
    return existingThemeId;
  }

  return createAiPreviewTheme(params.shopId, accessToken);
}

async function deployIndexLayoutToTheme(params: {
  shopId: string;
  accessToken: string;
  themeId: number;
  indexConfig: ShopifyTemplateConfig;
  themeSettings?: AiThemeSettings;
  isPreviewTheme?: boolean;
}): Promise<DeployLayoutResult> {
  const sanitizedConfig = sanitizeTemplateJson(
    params.indexConfig
  ) as ShopifyTemplateConfig;

  if (params.isPreviewTheme) {
    return deployHorizonIndexLayoutToTheme({
      shopId: params.shopId,
      accessToken: params.accessToken,
      themeId: params.themeId,
      indexConfig: sanitizedConfig,
      themeSettings: params.themeSettings,
    });
  }

  const dawnConfig = mapPreviewLayoutToDawnTheme(sanitizedConfig);
  const publishableConfig = filterPublishableSections(dawnConfig);

  if (publishableConfig.order.length === 0) {
    throw new ShopifyThemeDeployError(
      "No publishable sections found after Dawn translation. Expected image-banner, featured-collection, or rich-text.",
      {
        shopId: params.shopId,
        endpoint: "templates/index.json",
      }
    );
  }

  for (const sectionAsset of BOILERPLATE_THEME_SECTIONS) {
    await uploadThemeAsset({
      shopId: params.shopId,
      accessToken: params.accessToken,
      themeId: params.themeId,
      assetKey: sectionAsset.key,
      value: sectionAsset.value,
    });
  }

  const assetKey = "templates/index.json";
  await uploadThemeAsset({
    shopId: params.shopId,
    accessToken: params.accessToken,
    themeId: params.themeId,
    assetKey,
    value: JSON.stringify(publishableConfig, null, 2),
  });

  await deployThemeSettingsToTheme({
    shopId: params.shopId,
    accessToken: params.accessToken,
    themeId: params.themeId,
    themeSettings: params.themeSettings,
  });

  return {
    themeId: params.themeId,
    assetKey,
  };
}

/**
 * Deploys a native Horizon Pro index.json layout to the AI preview theme.
 * Preserves section types (editorial-hero, bestsellers-row, etc.) and uploads
 * matching section liquid files from the local Horizon base theme.
 */
async function deployHorizonIndexLayoutToTheme(params: {
  shopId: string;
  accessToken: string;
  themeId: number;
  indexConfig: ShopifyTemplateConfig;
  themeSettings?: AiThemeSettings;
}): Promise<DeployLayoutResult> {
  const horizonConfig = mapPreviewLayoutToHorizonTheme(params.indexConfig);
  const sanitizedConfig = sanitizeLayoutSectionSettings(horizonConfig);
  const publishableConfig = await clampHorizonLayoutSettings(
    filterHorizonPublishableSections(sanitizedConfig),
  );

  if (publishableConfig.order.length === 0) {
    throw new ShopifyThemeDeployError(
      "No publishable Horizon sections found. Expected Horizon Pro types such as editorial-hero, bestsellers-row, or editorial-newsletter.",
      {
        shopId: params.shopId,
        endpoint: "templates/index.json",
      }
    );
  }

  for (const layoutAsset of PREVIEW_THEME_LAYOUT_ASSETS) {
    await uploadThemeAsset({
      shopId: params.shopId,
      accessToken: params.accessToken,
      themeId: params.themeId,
      assetKey: layoutAsset.key,
      value: layoutAsset.value,
    });
  }

  await deployHorizonSectionLiquidsForLayout({
    shopId: params.shopId,
    accessToken: params.accessToken,
    themeId: params.themeId,
    indexConfig: publishableConfig,
  });

  const assetKey = "templates/index.json";
  await uploadThemeAsset({
    shopId: params.shopId,
    accessToken: params.accessToken,
    themeId: params.themeId,
    assetKey,
    value: JSON.stringify(publishableConfig, null, 2),
  });

  for (const sectionGroupAsset of PREVIEW_THEME_SECTION_GROUP_ASSETS) {
    await uploadThemeAsset({
      shopId: params.shopId,
      accessToken: params.accessToken,
      themeId: params.themeId,
      assetKey: sectionGroupAsset.key,
      value: sectionGroupAsset.value,
    });
  }

  await deployThemeSettingsToTheme({
    shopId: params.shopId,
    accessToken: params.accessToken,
    themeId: params.themeId,
    themeSettings: params.themeSettings,
  });

  console.log(
    `[shopify-theme-deploy] Horizon index.json deployed — ${publishableConfig.order.length} sections: ` +
      publishableConfig.order
        .map((id) => publishableConfig.sections[id]?.type)
        .filter(Boolean)
        .join(", "),
  );

  return {
    themeId: params.themeId,
    assetKey,
  };
}

export async function deployIndexLayoutToAiPreviewTheme(params: {
  shopId: string;
  encryptedToken: string;
  indexConfig: ShopifyTemplateConfig;
  themeSettings?: AiThemeSettings;
}): Promise<DeployLayoutResult> {
  const accessToken = resolveShopAccessToken(params.encryptedToken);
  const previewThemeId = await ensureAiPreviewThemeId({
    shopId: params.shopId,
    encryptedToken: params.encryptedToken,
  });

  return deployIndexLayoutToTheme({
    shopId: params.shopId,
    accessToken,
    themeId: previewThemeId,
    indexConfig: params.indexConfig,
    themeSettings: params.themeSettings,
    isPreviewTheme: true,
  });
}

export interface ComponentDeploymentContext {
  componentId: number;
  name: string;
  type: string;
  codeType: string;
  codeBody: string;
}

export interface DeployLayoutResult {
  themeId: number;
  assetKey: string;
}

export interface PublishLayoutResult extends DeployLayoutResult {
  shopDomain: string;
  previewUrl: string;
}

export function generatedLayoutToShopifyTemplate(
  layout: GeneratedShopifyLayout,
): ShopifyTemplateConfig {
  const sections: Record<string, ShopifySectionConfig> = {};
  const order: string[] = [];
  const typeCounts: Record<string, number> = {};

  for (const section of layout.sections) {
    const count = (typeCounts[section.type] ?? 0) + 1;
    typeCounts[section.type] = count;

    const sectionId = `${section.type.replace(/_/g, "-")}_${count}`;
    const settings: Record<string, unknown> = { ...section.settings };

    const imageUrl = settings[GENERATED_LAYOUT_IMAGE_SETTING_KEY];
    if (typeof imageUrl === "string" && imageUrl.trim()) {
      settings.image = imageUrl.trim();
      settings.image_url = imageUrl.trim();
    }

    if (typeof settings.button_label === "string" && !settings.button_label_1) {
      settings.button_label_1 = settings.button_label;
    }

    if (typeof settings.button_link === "string" && !settings.button_link_1) {
      settings.button_link_1 = settings.button_link;
    }

    if (section.type === "testimonials") {
      settings.heading = settings.title ?? settings.heading ?? "What our customers say";
      settings.text = settings.quote ?? settings.text ?? "";
    }

    if (section.type === "image_with_text") {
      settings.heading = settings.heading ?? "";
      settings.text = settings.text ?? "";
    }

    sections[sectionId] = {
      type: section.type,
      settings,
    };
    order.push(sectionId);
  }

  return { sections, order };
}

/** Maps store-builder Gemini section slugs to Horizon Pro section types in the local base theme. */
const STORE_BUILDER_HORIZON_ALIASES: Record<string, string> = {
  hero: "editorial-hero",
  hero_banner: "editorial-hero",
  banner: "editorial-hero",
  featured_products: "bestsellers-row",
  product_grid: "bestsellers-row",
  rich_text: "brand-story",
  image_with_text: "image-split",
  testimonials: "editorial-testimonials",
};

export function mapStoreBuilderLayoutToHorizonTheme(
  layout: GeneratedShopifyLayout,
): ShopifyTemplateConfig {
  const config = generatedLayoutToShopifyTemplate(layout);

  const sections = Object.fromEntries(
    Object.entries(config.sections).map(([sectionId, section]) => {
      const rawType = section.type?.trim().toLowerCase() ?? "";
      const horizonType = STORE_BUILDER_HORIZON_ALIASES[rawType] ?? rawType;
      return [sectionId, { ...section, type: horizonType }];
    }),
  );

  return {
    sections,
    order: [...config.order],
  };
}

async function findForgeAiDraftThemeId(
  shopId: string,
  accessToken: string,
): Promise<number | null> {
  const payload = await shopifyAdminRequest<ShopifyThemesResponse>({
    shopId,
    accessToken,
    endpoint: "/themes.json",
    method: "GET",
  });

  const draftTheme = payload.themes?.find(
    (theme) => theme.name?.trim() === FORGE_AI_DRAFT_THEME_NAME,
  );

  return draftTheme?.id ?? null;
}

async function createForgeAiDraftTheme(
  shopId: string,
  accessToken: string,
): Promise<number> {
  console.log(
    `[shopify-theme-deploy] Creating empty Forge AI Draft theme shell for ${shopId}. ` +
      `Local base theme files will be uploaded from: ${BASE_THEME_DIR}`,
  );

  const payload = await shopifyAdminRequest<ShopifyThemeCreateResponse>({
    shopId,
    accessToken,
    endpoint: "/themes.json",
    method: "POST",
    body: {
      theme: {
        name: FORGE_AI_DRAFT_THEME_NAME,
        role: "unpublished",
      },
    },
  });

  const themeId = payload.theme?.id;
  if (!themeId) {
    throw new ShopifyThemeDeployError(
      "Shopify did not return a theme ID when creating the Forge AI Draft theme.",
      {
        shopId,
        endpoint: "/themes.json",
      },
    );
  }

  return themeId;
}

async function ensureLocalBaseThemeOnShopify(params: {
  shopId: string;
  accessToken: string;
  themeId: number;
  indexJsonContent: string;
}): Promise<void> {
  const alreadyDeployed = await isLocalBaseThemeDeployed({
    shopId: params.shopId,
    accessToken: params.accessToken,
    themeId: params.themeId,
  });

  if (alreadyDeployed) {
    console.log(
      `[shopify-theme-deploy] Local base theme marker found on theme ${params.themeId}. ` +
        `Updating templates/index.json only.`,
    );
    await uploadThemeAsset({
      shopId: params.shopId,
      accessToken: params.accessToken,
      themeId: params.themeId,
      assetKey: "templates/index.json",
      value: params.indexJsonContent,
    });
    return;
  }

  console.log(
    `[shopify-theme-deploy] Local base theme not detected on theme ${params.themeId}. ` +
      `Uploading full base theme from ${BASE_THEME_DIR} with AI index.json override.`,
  );

  await deployFullLocalBaseTheme({
    shopId: params.shopId,
    accessToken: params.accessToken,
    themeId: params.themeId,
    indexJsonContent: params.indexJsonContent,
  });
}

async function ensureForgeAiDraftThemeId(
  shopId: string,
  accessToken: string,
): Promise<number> {
  const existingThemeId = await findForgeAiDraftThemeId(shopId, accessToken);

  if (existingThemeId) {
    return existingThemeId;
  }

  return createForgeAiDraftTheme(shopId, accessToken);
}

function normalizeTemplateAssetKey(targetTemplate: string): string {
  const trimmed = targetTemplate.trim();
  if (trimmed.startsWith("templates/")) {
    return trimmed;
  }

  return `templates/${trimmed}`;
}

/**
 * Publishes a Forge-generated layout to an unpublished "Forge AI Draft" Shopify theme.
 * Uses the local `base theme` directory as the source of truth and injects AI index.json.
 */
export async function publishLayoutToShopify(
  shopDomain: string,
  accessToken: string,
  layout: GeneratedShopifyLayout,
  targetTemplate = "templates/index.json",
): Promise<PublishLayoutResult> {
  const shopId = normalizeShopDomain(shopDomain);
  const assetKey = normalizeTemplateAssetKey(targetTemplate);

  console.log(
    `[shopify-theme-deploy] publishLayoutToShopify starting for ${shopId}. ` +
      `Local base theme source: ${BASE_THEME_DIR}`,
  );

  const themeId = await ensureForgeAiDraftThemeId(shopId, accessToken);
  const horizonConfig = mapStoreBuilderLayoutToHorizonTheme(layout);
  const sanitizedConfig = sanitizeLayoutSectionSettings(horizonConfig);
  const publishableConfig = await clampHorizonLayoutSettings(
    filterHorizonPublishableSections(sanitizedConfig),
  );

  if (publishableConfig.order.length === 0) {
    throw new ShopifyThemeDeployError(
      "No publishable Horizon sections found. Expected Horizon Pro types such as editorial-hero, bestsellers-row, or editorial-newsletter.",
      {
        shopId,
        endpoint: assetKey,
      },
    );
  }

  const indexJson = JSON.stringify(sanitizeTemplateJson(publishableConfig), null, 2);

  await ensureLocalBaseThemeOnShopify({
    shopId,
    accessToken,
    themeId,
    indexJsonContent: indexJson,
  });

  const previewUrl = `https://${shopId}/?preview_theme_id=${themeId}`;

  console.log(
    `[shopify-theme-deploy] Published AI layout to theme ${themeId} using local base theme at ${BASE_THEME_DIR}. ` +
      `Preview: ${previewUrl}`,
  );

  return {
    themeId,
    assetKey,
    shopDomain: shopId,
    previewUrl,
  };
}

export function sanitizeTemplateJson(templateObj: any): any {
  if (!templateObj || typeof templateObj !== "object") {
    return templateObj;
  }

  // Deep clone to avoid mutating the original object
  const cloned = JSON.parse(JSON.stringify(templateObj));

  if (cloned.sections && typeof cloned.sections === "object" && !Array.isArray(cloned.sections)) {
    for (const sectionId of Object.keys(cloned.sections)) {
      const section = cloned.sections[sectionId];
      if (section && typeof section === "object" && !Array.isArray(section)) {
        if (section.blocks && Array.isArray(section.blocks)) {
          const blocksArray = section.blocks;
          const blocksObject: Record<string, any> = {};
          const blockOrder: string[] = [];

          blocksArray.forEach((block: any, index: number) => {
            const blockId = `block_${index}`;
            blocksObject[blockId] = block;
            blockOrder.push(blockId);
          });

          section.blocks = blocksObject;
          section.block_order = blockOrder;
        }
      }
    }

    // After sanitizing sections, check if order is missing or empty, and dynamically reconstruct it if needed
    if (!cloned.order || !Array.isArray(cloned.order) || cloned.order.length === 0) {
      cloned.order = Object.keys(cloned.sections);
    }
  }

  return cloned;
}

const DAWN_SECTION_TYPE_ALIASES: Record<string, string> = {
  // Generic aliases
  "hero-banner": "image-banner",
  hero_banner: "image-banner",
  hero: "image-banner",
  banner: "image-banner",
  "image-with-text": "image-banner",
  "featured-products": "featured-collection",
  featured_products: "featured-collection",
  image_with_text: "rich-text",
  testimonials: "rich-text",
  collection: "featured-collection",
  product_grid: "featured-collection",
  "product-grid": "featured-collection",

  // Horizon Pro hero / banner → image-banner
  "editorial-hero": "image-banner",
  "hero-split": "image-banner",
  "hero-wave": "image-banner",
  "premium-hero-banner": "image-banner",
  "media-slideshow-banner": "image-banner",
  slideshow: "image-banner",
  "slideshow-image-only": "image-banner",
  "slideshow-with-card": "image-banner",
  "hero-collection-grid": "image-banner",
  "hero-product-features": "image-banner",
  "luxury-product-showcase": "image-banner",
  "pastel-hero": "image-banner",
  "pastel-hero-2": "image-banner",
  "premium-split-layout": "image-banner",

  // Horizon Pro collection / product grids → featured-collection
  "editorial-collection-grid": "featured-collection",
  "editorial-product-grid": "featured-collection",
  "editorial-product-row": "featured-collection",
  "bestsellers-row": "featured-collection",
  "featured-products-grid": "featured-collection",
  "featured-product-grid-v2": "featured-collection",
  "ai-featured-products-grid": "featured-collection",
  "trending-products": "featured-collection",
  "simple-product-grid": "featured-collection",
  "product-list": "featured-collection",
  "collection-cards": "featured-collection",
  "collections-carousel": "featured-collection",
  "collections-slider-v2": "featured-collection",
  "shop-by-categories": "featured-collection",
  "pastel-product-grid": "featured-collection",

  // Horizon Pro editorial / text → rich-text
  "brand-story": "rich-text",
  "editorial-brand-story": "rich-text",
  "editorial-headline": "rich-text",
  "simple-text": "rich-text",
  "photo-with-text": "rich-text",
  "media-with-content": "rich-text",
  "image-split": "rich-text",
  "image-feature-split": "rich-text",
  "product-storytelling": "rich-text",
  "product-storytelling-v2": "rich-text",
  "product-benefits-center": "rich-text",
  "lifestyle-with-waves": "rich-text",
  "pastel-brand-story": "rich-text",
  "pastel-editorial": "rich-text",
  "pastel-mission": "rich-text",
};

function pickString(
  settings: Record<string, unknown>,
  keys: string[],
  fallback: string
): string {
  for (const key of keys) {
    const value = settings[key];
    if (typeof value === "string" && value.trim()) {
      return value.trim();
    }
  }
  return fallback;
}

function pickNumber(
  settings: Record<string, unknown>,
  keys: string[],
  fallback: number
): number {
  for (const key of keys) {
    const value = settings[key];
    if (typeof value === "number" && Number.isFinite(value)) {
      return value;
    }
    if (typeof value === "string" && value.trim()) {
      const parsed = Number(value);
      if (Number.isFinite(parsed)) {
        return parsed;
      }
    }
  }
  return fallback;
}

function normalizeDawnSectionType(type: string): string {
  const normalized = type.trim().toLowerCase();
  return DAWN_SECTION_TYPE_ALIASES[normalized] ?? type.trim();
}

function hasDawnBlocks(section: ShopifySectionConfig): boolean {
  return (
    !!section.blocks &&
    typeof section.blocks === "object" &&
    !Array.isArray(section.blocks) &&
    Object.keys(section.blocks).length > 0
  );
}

function translateImageBannerSection(
  section: ShopifySectionConfig
): ShopifySectionConfig {
  const settings = section.settings ?? {};
  const heading = pickString(settings, ["heading", "title"], "Welcome to our store");
  const subheading = pickString(
    settings,
    ["subheading", "subtitle", "description", "text"],
    "Discover products curated for your style."
  );
  const buttonLabel1 = pickString(settings, ["button_label_1"], "Shop now");
  const buttonLabel2 = pickString(settings, ["button_label_2"], "Learn more");
  const buttonLink1 = pickString(
    settings,
    ["button_link_1"],
    "shopify://collections/all"
  );
  const buttonLink2 = pickString(settings, ["button_link_2"], "");

  const dawnSettings = {
    image_overlay_opacity: pickNumber(settings, ["image_overlay_opacity"], 40),
    image_height: pickString(settings, ["image_height"], "large"),
    desktop_content_position: pickString(
      settings,
      ["desktop_content_position"],
      "bottom-center"
    ),
    show_text_box: settings.show_text_box ?? false,
    desktop_content_alignment: pickString(
      settings,
      ["desktop_content_alignment"],
      "center"
    ),
    color_scheme: pickString(settings, ["color_scheme"], "scheme-3"),
    mobile_content_alignment: pickString(
      settings,
      ["mobile_content_alignment"],
      "center"
    ),
    stack_images_on_mobile: settings.stack_images_on_mobile ?? false,
    show_text_below: settings.show_text_below ?? false,
  };

  if (hasDawnBlocks(section)) {
    return {
      ...section,
      type: "image-banner",
      settings: dawnSettings,
    };
  }

  return {
    type: "image-banner",
    blocks: {
      heading: {
        type: "heading",
        settings: {
          heading,
          heading_size: pickString(settings, ["heading_size"], "h0"),
        },
      },
      text: {
        type: "text",
        settings: {
          text: subheading,
          text_style: pickString(settings, ["text_style"], "body"),
        },
      },
      button: {
        type: "buttons",
        settings: {
          button_label_1: buttonLabel1,
          button_link_1: buttonLink1,
          button_style_secondary_1: settings.button_style_secondary_1 ?? true,
          button_label_2: buttonLabel2,
          button_link_2: buttonLink2,
          button_style_secondary_2: settings.button_style_secondary_2 ?? false,
        },
      },
    },
    block_order: ["heading", "text", "button"],
    settings: dawnSettings,
  };
}

function translateFeaturedCollectionSection(
  section: ShopifySectionConfig
): ShopifySectionConfig {
  const settings = section.settings ?? {};
  const productTitles = settings.product_titles;
  const inferredCount = Array.isArray(productTitles)
    ? Math.min(Math.max(productTitles.length, 2), 12)
    : 4;

  return {
    type: "featured-collection",
    settings: {
      title: pickString(settings, ["title", "heading"], "Featured products"),
      heading_size: pickString(settings, ["heading_size"], "h2"),
      collection: pickString(
        settings,
        ["collection", "collection_handle"],
        "all"
      ),
      products_to_show: pickNumber(
        settings,
        ["products_to_show", "products_count"],
        inferredCount
      ),
      columns_desktop: pickNumber(settings, ["columns_desktop", "columns"], 4),
      color_scheme: pickString(settings, ["color_scheme"], "scheme-1"),
      show_view_all: settings.show_view_all ?? true,
      swipe_on_mobile: settings.swipe_on_mobile ?? false,
      image_ratio: pickString(settings, ["image_ratio"], "adapt"),
      show_secondary_image: settings.show_secondary_image ?? true,
      show_vendor: settings.show_vendor ?? false,
      show_rating: settings.show_rating ?? false,
      columns_mobile: pickString(settings, ["columns_mobile"], "2"),
      padding_top: pickNumber(settings, ["padding_top"], 28),
      padding_bottom: pickNumber(settings, ["padding_bottom"], 36),
    },
  };
}

function translateRichTextSection(
  section: ShopifySectionConfig
): ShopifySectionConfig {
  if (hasDawnBlocks(section)) {
    return { ...section, type: "rich-text" };
  }

  const settings = section.settings ?? {};
  const heading = pickString(settings, ["heading", "title"], "Talk about your brand");
  const text = pickString(
    settings,
    ["text", "description", "content", "subheading"],
    "Share information about your brand with your customers."
  );
  const richText = text.startsWith("<") ? text : `<p>${text}</p>`;

  return {
    type: "rich-text",
    blocks: {
      heading: {
        type: "heading",
        settings: {
          heading,
          heading_size: pickString(settings, ["heading_size"], "h1"),
        },
      },
      text: {
        type: "text",
        settings: {
          text: richText,
        },
      },
    },
    block_order: ["heading", "text"],
    settings: {
      color_scheme: pickString(settings, ["color_scheme"], "scheme-1"),
      full_width: settings.full_width ?? true,
      padding_top: pickNumber(settings, ["padding_top"], 40),
      padding_bottom: pickNumber(settings, ["padding_bottom"], 0),
    },
  };
}

function translateSectionForDawn(
  section: ShopifySectionConfig
): ShopifySectionConfig {
  const dawnType = normalizeDawnSectionType(section.type);

  switch (dawnType) {
    case "image-banner":
      return translateImageBannerSection({ ...section, type: dawnType });
    case "featured-collection":
      return translateFeaturedCollectionSection({ ...section, type: dawnType });
    case "rich-text":
      return translateRichTextSection({ ...section, type: dawnType });
    default:
      return {
        ...section,
        type: dawnType,
      };
  }
}

export function mapPreviewLayoutToDawnTheme(
  config: ShopifyTemplateConfig
): ShopifyTemplateConfig {
  const sections = Object.fromEntries(
    Object.entries(config.sections).map(([sectionId, section]) => [
      sectionId,
      translateSectionForDawn(section),
    ])
  );

  return {
    sections,
    order: [...config.order],
  };
}

function isHorizonPublishableSectionType(type: string): boolean {
  const normalized = type.trim().toLowerCase();
  if (!normalized) return false;
  return normalized in HORIZON_SECTION_CATEGORIES;
}

/**
 * Preserves native Horizon Pro section types and settings for index.json deploy.
 * No Dawn translation — output matches the frontend PreviewRenderer canvas.
 */
export function mapPreviewLayoutToHorizonTheme(
  config: ShopifyTemplateConfig,
): ShopifyTemplateConfig {
  const sections = Object.fromEntries(
    Object.entries(config.sections).map(([sectionId, section]) => {
      const normalized: ShopifySectionConfig = {
        ...section,
        type: section.type?.trim() ?? "",
        settings: section.settings ?? {},
      };
      return [sectionId, normalized];
    }),
  );

  return {
    sections,
    order: [...config.order],
  };
}

function filterHorizonPublishableSections(
  config: ShopifyTemplateConfig,
): ShopifyTemplateConfig {
  const sections: Record<string, ShopifySectionConfig> = {};
  const order: string[] = [];

  for (const sectionId of config.order) {
    const section = config.sections[sectionId];
    if (!section) continue;

    const type = section.type?.trim() ?? "";
    if (!isHorizonPublishableSectionType(type)) {
      console.warn(
        `[shopify-theme-deploy] Skipping non-Horizon section "${sectionId}" with type "${type}".`,
      );
      continue;
    }

    sections[sectionId] = { ...section, type };
    order.push(sectionId);
  }

  return { sections, order };
}

async function deployHorizonSectionLiquidsForLayout(params: {
  shopId: string;
  accessToken: string;
  themeId: number;
  indexConfig: ShopifyTemplateConfig;
}): Promise<void> {
  const sectionTypes = [
    ...new Set(
      Object.values(params.indexConfig.sections)
        .map((section) => section.type?.trim() ?? "")
        .filter(Boolean),
    ),
  ];

  for (const sectionType of sectionTypes) {
    const liquid = await loadHorizonSectionLiquidFromDisk(sectionType);
    if (!liquid) continue;

    try {
      await uploadThemeAsset({
        shopId: params.shopId,
        accessToken: params.accessToken,
        themeId: params.themeId,
        assetKey: `sections/${sectionType}.liquid`,
        value: liquid,
      });
      console.log(
        `[shopify-theme-deploy] Horizon section uploaded: sections/${sectionType}.liquid`,
      );
    } catch (err) {
      console.warn(
        `[shopify-theme-deploy] Failed to upload Horizon section "${sectionType}":`,
        err instanceof Error ? err.message : err,
      );
    }
  }
}

function filterPublishableSections(
  config: ShopifyTemplateConfig
): ShopifyTemplateConfig {
  const sections: Record<string, ShopifySectionConfig> = {};
  const order: string[] = [];

  for (const sectionId of config.order) {
    const section = config.sections[sectionId];
    if (!section) {
      continue;
    }

    const dawnType = normalizeDawnSectionType(section.type);
    if (!PUBLISHABLE_SECTION_TYPES.has(dawnType)) {
      continue;
    }

    sections[sectionId] = { ...section, type: dawnType };
    order.push(sectionId);
  }

  return { sections, order };
}

/**
 * Pushes core Horizon Pro snippets/styles onto a preview theme.
 * Individual upload failures are logged and skipped — theme creation continues.
 */
async function deployHorizonPreviewBaseline(params: {
  shopId: string;
  accessToken: string;
  themeId: number;
}): Promise<void> {
  const baselineAssets = await loadHorizonPreviewBaselineAssets();

  if (baselineAssets.length === 0) {
    console.warn(
      "[shopify-theme-deploy] No Horizon baseline assets loaded from disk — preview sections may render unstyled.",
    );
    return;
  }

  for (const asset of baselineAssets) {
    try {
      await uploadThemeAsset({
        shopId: params.shopId,
        accessToken: params.accessToken,
        themeId: params.themeId,
        assetKey: asset.key,
        value: asset.value,
      });
      console.log(
        `[shopify-theme-deploy] Horizon baseline uploaded: ${asset.key} → theme ${params.themeId}`,
      );
    } catch (err) {
      console.warn(
        `[shopify-theme-deploy] Horizon baseline upload failed for "${asset.key}":`,
        err instanceof Error ? err.message : err,
      );
    }
  }
}

/** Ensures baseline Horizon assets exist on an existing preview theme (one-time heal). */
async function ensureHorizonPreviewBaseline(params: {
  shopId: string;
  accessToken: string;
  themeId: number;
}): Promise<void> {
  try {
    const existing = await fetchThemeAssetValue({
      shopId: params.shopId,
      accessToken: params.accessToken,
      themeId: params.themeId,
      assetKey: "snippets/spacing-style.liquid",
    });

    if (existing) {
      return;
    }
  } catch {
    // Asset missing or fetch failed — attempt deploy below.
  }

  console.log(
    `[shopify-theme-deploy] Horizon baseline missing on theme ${params.themeId} — deploying from base theme.`,
  );
  await deployHorizonPreviewBaseline(params);
}

async function uploadThemeAsset(params: {
  shopId: string;
  accessToken: string;
  themeId: number;
  assetKey: string;
  value: string;
}): Promise<void> {
  await shopifyAdminRequest<ShopifyAssetResponse>({
    shopId: params.shopId,
    accessToken: params.accessToken,
    endpoint: `/themes/${params.themeId}/assets.json`,
    method: "PUT",
    body: {
      asset: {
        key: params.assetKey,
        value: params.value,
      },
    },
  });
}

async function fetchThemeAssetValue(params: {
  shopId: string;
  accessToken: string;
  themeId: number;
  assetKey: string;
}): Promise<string | null> {
  const encodedKey = encodeURIComponent(params.assetKey);
  const payload = await shopifyAdminRequest<ShopifyAssetGetResponse>({
    shopId: params.shopId,
    accessToken: params.accessToken,
    endpoint: `/themes/${params.themeId}/assets.json?asset[key]=${encodedKey}`,
    method: "GET",
  });

  const value = payload.asset?.value;
  return typeof value === "string" ? value : null;
}

async function fetchThemeAssetValueOrNullOnMissing(params: {
  shopId: string;
  accessToken: string;
  themeId: number;
  assetKey: string;
}): Promise<string | null> {
  try {
    return await fetchThemeAssetValue(params);
  } catch (error) {
    if (
      error instanceof ShopifyThemeDeployError &&
      error.statusCode === 404
    ) {
      return null;
    }
    throw error;
  }
}

function parseSettingsDataAsset(raw: string | null): Record<string, unknown> | null {
  if (!raw || !raw.trim()) {
    return null;
  }

  const trimmed = raw.trim();
  if (trimmed === "[]" || trimmed === "{}") {
    return null;
  }

  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    return null;
  }

  return null;
}

async function deployThemeSettingsToTheme(params: {
  shopId: string;
  accessToken: string;
  themeId: number;
  themeSettings?: AiThemeSettings;
}): Promise<void> {
  if (!params.themeSettings) {
    return;
  }

  const existingRaw = await fetchThemeAssetValueOrNullOnMissing({
    shopId: params.shopId,
    accessToken: params.accessToken,
    themeId: params.themeId,
    assetKey: SETTINGS_DATA_ASSET_KEY,
  });

  const existingSettings =
    parseSettingsDataAsset(existingRaw) ??
    JSON.parse(JSON.stringify(EMPTY_SETTINGS_DATA_TEMPLATE));

  const mergedSettings = applyAiThemeSettingsToSettingsData(
    existingSettings,
    params.themeSettings
  );

  await uploadThemeAsset({
    shopId: params.shopId,
    accessToken: params.accessToken,
    themeId: params.themeId,
    assetKey: SETTINGS_DATA_ASSET_KEY,
    value: JSON.stringify(mergedSettings, null, 2),
  });
}

export function ensurePresetsInSchema(codeBody: string, componentName: string): string {
  const schemaRegex = /({%\s*schema\s*%})([\s\S]*?)({%\s*endschema\s*%})/;
  const match = codeBody.match(schemaRegex);

  if (!match) {
    // If no {% schema %} block exists, append a default one at the end of the file.
    const defaultSchema = `\n{% schema %}\n{\n  "name": ${JSON.stringify(componentName)},\n  "presets": [\n    {\n      "name": ${JSON.stringify(componentName)}\n    }\n  ]\n}\n{% endschema %}\n`;
    return codeBody + defaultSchema;
  }

  const [fullMatch, startTag, rawSchema, endTag] = match;
  const trimmedSchema = rawSchema.trim();

  // If presets is already defined (case-insensitive check), return unmodified code
  if (trimmedSchema.toLowerCase().includes('"presets"') || trimmedSchema.toLowerCase().includes("'presets'")) {
    return codeBody;
  }

  let updatedSchemaStr = trimmedSchema;

  try {
    // 1. Try structured JSON manipulation
    const schemaObj = JSON.parse(trimmedSchema);
    if (!schemaObj.presets) {
      schemaObj.presets = [{ name: componentName }];
      updatedSchemaStr = JSON.stringify(schemaObj, null, 2);
    }
  } catch (e) {
    // 2. Fallback to robust string/regex insertion right before the last closing brace
    const lastBraceIndex = trimmedSchema.lastIndexOf("}");
    if (lastBraceIndex !== -1) {
      const beforeBrace = trimmedSchema.substring(0, lastBraceIndex).trim();
      const needsComma = beforeBrace.length > 0 && !beforeBrace.endsWith(",");
      const comma = needsComma ? "," : "";

      const presetsSection = `${comma}\n  "presets": [\n    {\n      "name": ${JSON.stringify(componentName)}\n    }\n  ]\n`;
      updatedSchemaStr = beforeBrace + presetsSection + trimmedSchema.substring(lastBraceIndex);
    }
  }

  // Replace only the schema contents inside the tag
  return codeBody.replace(fullMatch, `${startTag}\n${updatedSchemaStr}\n${endTag}`);
}

export function setSchemaName(codeBody: string, newName: string): string {
  const schemaRegex = /({%\s*schema\s*%})([\s\S]*?)({%\s*endschema\s*%})/;
  const match = codeBody.match(schemaRegex);
  if (!match) return codeBody;

  const [fullMatch, startTag, rawSchema, endTag] = match;
  const trimmedSchema = rawSchema.trim();

  try {
    const schemaObj = JSON.parse(trimmedSchema);
    schemaObj.name = newName;
    const updatedSchemaStr = JSON.stringify(schemaObj, null, 2);
    return codeBody.replace(fullMatch, `${startTag}\n${updatedSchemaStr}\n${endTag}`);
  } catch (e) {
    const nameRegex = /"name"\s*:\s*"[^"]*"/;
    if (nameRegex.test(trimmedSchema)) {
      const updatedSchemaStr = trimmedSchema.replace(nameRegex, `"name": ${JSON.stringify(newName)}`);
      return codeBody.replace(fullMatch, `${startTag}\n${updatedSchemaStr}\n${endTag}`);
    }
  }
  return codeBody;
}

export async function deployLayoutToLiveTheme(params: {
  shopId: string;
  encryptedToken: string;
  targetTemplate: string;
  structuredConfig: ShopifyTemplateConfig;
  components: ComponentDeploymentContext[];
}): Promise<DeployLayoutResult> {
  const accessToken = resolveShopAccessToken(params.encryptedToken);
  const activeThemeId = await fetchActiveThemeId(params.shopId, accessToken);

  // Fetch list of existing sections in the theme to optimize/bypass uploads
  const existingSections = await fetchThemeAssetKeys(params.shopId, accessToken, activeThemeId);

  // 1. Sanitize the template JSON structure (e.g. converting blocks array to object)
  const sanitizedConfig = sanitizeTemplateJson(params.structuredConfig);

  // 2. Extract referenced section types from template JSON
  const referencedTypes = Array.from(
    new Set(Object.values(sanitizedConfig.sections).map((s: any) => s.type))
  );

  // 3. Upload referenced custom section assets first
  for (const type of referencedTypes) {
    if (existingSections.has(type)) {
      console.log(`Section type '${type}' already exists in theme. Bypassing upload.`);
      continue;
    }

    let component = params.components.find(
      (c) =>
        c.type === type ||
        c.type.replace("custom_", "") === type.replace("custom_", "")
    );
    let codeBodyToDeploy = "";
    let componentNameToUse = "";

    if (component) {
      codeBodyToDeploy = component.codeBody;
      componentNameToUse = component.name;
    } else if (params.components.length > 0) {
      // Find the closest base component matching by type substring
      const fallbackBase =
        params.components.find((c) =>
          type.replace("custom_", "").includes(c.type.replace("custom_", ""))
        ) || params.components[0];

      const cleanName = type
        .replace("custom_", "")
        .split("_")
        .map((w: string) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(" ");

      componentNameToUse = `AI ${cleanName}`;
      codeBodyToDeploy = setSchemaName(fallbackBase.codeBody, componentNameToUse);
      console.warn(
        `Section type '${type}' was referenced in layout JSON but not found in components list. Using fallback from '${fallbackBase.type}' with name '${componentNameToUse}'.`
      );
    }

    if (codeBodyToDeploy) {
      console.log(`Deploying custom section: sections/${type}.liquid`);
      const processedCode = ensurePresetsInSchema(codeBodyToDeploy, componentNameToUse);

      await shopifyAdminRequest<ShopifyAssetResponse>({
        shopId: params.shopId,
        accessToken,
        endpoint: `/themes/${activeThemeId}/assets.json`,
        method: "PUT",
        body: {
          asset: {
            key: `sections/${type}.liquid`,
            value: processedCode,
          },
        },
      });
    }
  }

  // 4. Upload the main template JSON configuration
  const assetKey = `templates/${params.targetTemplate}`;
  const stringifiedJsonLayout = JSON.stringify(sanitizedConfig);

  await shopifyAdminRequest<ShopifyAssetResponse>({
    shopId: params.shopId,
    accessToken,
    endpoint: `/themes/${activeThemeId}/assets.json`,
    method: "PUT",
    body: {
      asset: {
        key: assetKey,
        value: stringifiedJsonLayout,
      },
    },
  });

  return {
    themeId: activeThemeId,
    assetKey,
  };
}

export async function publishIndexTemplateToLiveTheme(params: {
  shopId: string;
  encryptedToken: string;
  indexConfig: ShopifyTemplateConfig;
  themeSettings?: AiThemeSettings;
}): Promise<DeployLayoutResult> {
  const accessToken = resolveShopAccessToken(params.encryptedToken);
  const activeThemeId = await fetchActiveThemeId(params.shopId, accessToken);

  return deployIndexLayoutToTheme({
    shopId: params.shopId,
    accessToken,
    themeId: activeThemeId,
    indexConfig: params.indexConfig,
    themeSettings: params.themeSettings,
  });
}
