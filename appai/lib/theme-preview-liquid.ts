import { Liquid } from 'liquidjs';

import type { ShopifySectionConfig, ShopifyTemplateConfig } from '@/lib/shopify-layout';
import { mapPreviewLayoutToDawnTheme } from '@/lib/shopify-theme-deploy';
import { BOILERPLATE_THEME_SECTIONS } from '@/lib/theme-boilerplate-sections';

const BOILERPLATE_SECTION_LIQUID = new Map(
  BOILERPLATE_THEME_SECTIONS.map((asset) => [
    asset.key.replace('sections/', '').replace('.liquid', ''),
    asset.value,
  ]),
);

type LinkList = {
  links: Array<{ title: string; url: string; size?: number }> & { size?: number };
  size: number;
};

function withSizedLinks(
  links: Array<{ title: string; url: string }>,
): LinkList['links'] {
  const sizedLinks = [...links] as LinkList['links'];
  sizedLinks.size = links.length;
  return sizedLinks;
}

function withLinkListSize(
  links: Array<{ title: string; url: string }>,
): LinkList {
  return {
    links: withSizedLinks(links),
    size: links.length,
  };
}

function buildMockLinklists(shopDomain: string): Record<string, LinkList> {
  const base = `https://${shopDomain}`;
  const defaultLinks = [
    { title: 'Home', url: `${base}/` },
    { title: 'Catalog', url: `${base}/collections/all` },
    { title: 'Contact', url: `${base}/pages/contact` },
  ];

  return {
    'main-menu': withLinkListSize(defaultLinks),
    footer: withLinkListSize([
      { title: 'Search', url: `${base}/search` },
      { title: 'Privacy', url: `${base}/policies/privacy-policy` },
    ]),
  };
}

function buildBaseShopifyContext(params: {
  shopDomain: string;
  themeId: number;
  shopName: string;
}) {
  const shopUrl = `https://${params.shopDomain}`;

  return {
    shop: {
      name: params.shopName,
      url: shopUrl,
      domain: params.shopDomain,
      enabled_payment_types: ['visa', 'master', 'american_express', 'paypal'],
    },
    routes: {
      root_url: `${shopUrl}/`,
      all_products_collection_url: `${shopUrl}/collections/all`,
      cart_url: `${shopUrl}/cart`,
      account_url: `${shopUrl}/account`,
      search_url: `${shopUrl}/search`,
    },
    request: {
      locale: { iso_code: 'en' },
      design_mode: false,
    },
    page_title: params.shopName,
    template: { name: 'index' },
    linklists: buildMockLinklists(params.shopDomain),
    content_for_header: '',
    now: new Date().toISOString(),
  };
}

function createPreviewLiquidEngine(params: {
  shopDomain: string;
  themeId: number;
}) {
  const assetBaseUrl = `https://${params.shopDomain}/cdn/shop/t/${params.themeId}/assets`;
  const engine = new Liquid({
    strictFilters: false,
    strictVariables: false,
    greedy: true,
  });

  engine.registerFilter('asset_url', (input: unknown) => {
    const path = String(input ?? '')
      .trim()
      .replace(/^\/+/, '');
    return path ? `${assetBaseUrl}/${path}` : assetBaseUrl;
  });

  engine.registerFilter('stylesheet_tag', (input: unknown) => {
    const href =
      typeof input === 'string' && input.startsWith('http')
        ? input
        : `${assetBaseUrl}/${String(input ?? '')
            .trim()
            .replace(/^\/+/, '')}`;
    return `<link href="${href}" rel="stylesheet" type="text/css" media="all" />`;
  });

  engine.registerFilter('script_tag', (input: unknown) => {
    const src =
      typeof input === 'string' && input.startsWith('http')
        ? input
        : `${assetBaseUrl}/${String(input ?? '')
            .trim()
            .replace(/^\/+/, '')}`;
    return `<script src="${src}" defer></script>`;
  });

  engine.registerFilter('payment_type_svg_tag', (type: unknown) => {
    const label = String(type ?? 'card');
    return `<span class="payment-icon payment-icon--${label}" aria-label="${label}"></span>`;
  });

  engine.registerFilter('image_url', (input: unknown) => {
    if (typeof input === 'string') {
      return input;
    }
    return '';
  });

  engine.registerFilter('default', (value: unknown, fallback: unknown) => {
    if (value === null || value === undefined || value === false || value === '') {
      return fallback;
    }
    return value;
  });

  return engine;
}

export function preprocessShopifyLiquid(source: string): string {
  let output = source;

  output = output.replace(/\{%\s*schema\s*%\}[\s\S]*?\{%\s*endschema\s*%}/gi, '');
  output = output.replace(/\{%-?\s*render\s+[^%]+%\}/gi, '');
  output = output.replace(/\{%\s*render\s+[^%]+%\}/gi, '');
  output = output.replace(
    /\{%-?\s*form\s+['"][^'"]+['"]\s*-?%\}/gi,
    '<form class="shopify-form" method="post" action="#">',
  );
  output = output.replace(/\{%-?\s*endform\s*-?%\}/gi, '</form>');

  return output;
}

function prepareLayoutLiquid(layoutLiquid: string): string {
  let layout = preprocessShopifyLiquid(layoutLiquid);

  layout = layout.replace(
    /\{%-?\s*sections\s+['"]header-group['"]\s*-?%\}/gi,
    '{{ header_html }}',
  );
  layout = layout.replace(
    /\{%-?\s*sections\s+['"]footer-group['"]\s*-?%\}/gi,
    '{{ footer_html }}',
  );
  layout = layout.replace(/\{\{\s*content_for_header\s*\}\}/g, '');

  return layout;
}

function buildSectionScope(
  sectionId: string,
  sectionConfig: ShopifySectionConfig,
): Record<string, unknown> {
  const blocksRecord = sectionConfig.blocks ?? {};
  const blockOrder =
    sectionConfig.block_order && sectionConfig.block_order.length > 0
      ? sectionConfig.block_order
      : Object.keys(blocksRecord);

  const blocks = blockOrder
    .map((blockId) => {
      const block = blocksRecord[blockId];
      if (!block) {
        return null;
      }

      return {
        id: blockId,
        type: block.type,
        settings: block.settings ?? {},
      };
    })
    .filter((block): block is NonNullable<typeof block> => block !== null);

  return {
    section: {
      id: sectionId,
      type: sectionConfig.type,
      settings: sectionConfig.settings ?? {},
      blocks,
      block_order: blockOrder,
    },
  };
}

function parseGroupSectionSettings(
  groupJson: string | null,
  preferredSectionId: string,
): Record<string, unknown> {
  if (!groupJson?.trim()) {
    return {};
  }

  try {
    const parsed = JSON.parse(groupJson) as {
      sections?: Record<string, { settings?: Record<string, unknown> }>;
    };
    const sections = parsed.sections;
    if (!sections || typeof sections !== 'object') {
      return {};
    }

    const preferred = sections[preferredSectionId];
    if (preferred?.settings) {
      return preferred.settings;
    }

    const firstSection = Object.values(sections).find(
      (section) => section && typeof section === 'object',
    );
    return firstSection?.settings ?? {};
  } catch {
    return {};
  }
}

function resolveSectionLiquid(
  sectionType: string,
  themeAssets: Map<string, string | null>,
): string {
  const assetKey = `sections/${sectionType}.liquid`;
  const fromTheme = themeAssets.get(assetKey);
  if (fromTheme?.trim()) {
    return fromTheme;
  }

  const fromBoilerplate = BOILERPLATE_SECTION_LIQUID.get(sectionType);
  if (fromBoilerplate?.trim()) {
    return fromBoilerplate;
  }

  return `<section data-section-type="${sectionType}" style="padding:2rem;text-align:center;border:1px dashed #ccc;">
  <p>Preview section: ${sectionType}</p>
</section>`;
}

async function renderLiquidTemplate(
  engine: Liquid,
  template: string,
  scope: Record<string, unknown>,
): Promise<string> {
  const sanitized = preprocessShopifyLiquid(template);
  return engine.parseAndRender(sanitized, scope);
}

export async function renderThemePreviewHtml(params: {
  shopDomain: string;
  themeId: number;
  shopName: string;
  layoutLiquid: string;
  headerLiquid: string;
  footerLiquid: string;
  themeAssets: Map<string, string | null>;
  indexConfig: ShopifyTemplateConfig;
  headerGroupJson?: string | null;
  footerGroupJson?: string | null;
}): Promise<string> {
  const engine = createPreviewLiquidEngine({
    shopDomain: params.shopDomain,
    themeId: params.themeId,
  });

  const baseContext = buildBaseShopifyContext({
    shopDomain: params.shopDomain,
    themeId: params.themeId,
    shopName: params.shopName,
  });

  const headerSettings = parseGroupSectionSettings(
    params.headerGroupJson ?? null,
    'header',
  );
  const footerSettings = parseGroupSectionSettings(
    params.footerGroupJson ?? null,
    'footer',
  );

  const headerHtml = await renderLiquidTemplate(engine, params.headerLiquid, {
    ...baseContext,
    ...buildSectionScope('header', {
      type: 'header',
      settings: headerSettings,
    }),
  });

  const footerHtml = await renderLiquidTemplate(engine, params.footerLiquid, {
    ...baseContext,
    ...buildSectionScope('footer', {
      type: 'footer',
      settings: footerSettings,
    }),
  });

  const dawnConfig = mapPreviewLayoutToDawnTheme(params.indexConfig);
  const sectionHtmlParts: string[] = [];

  for (const sectionId of dawnConfig.order) {
    const sectionConfig = dawnConfig.sections[sectionId];
    if (!sectionConfig) {
      continue;
    }

    const sectionLiquid = resolveSectionLiquid(
      sectionConfig.type,
      params.themeAssets,
    );

    const rendered = await renderLiquidTemplate(engine, sectionLiquid, {
      ...baseContext,
      ...buildSectionScope(sectionId, sectionConfig),
    });

    sectionHtmlParts.push(rendered);
  }

  const contentForLayout = sectionHtmlParts.join('\n');
  const layoutTemplate = prepareLayoutLiquid(params.layoutLiquid);

  return engine.parseAndRender(layoutTemplate, {
    ...baseContext,
    header_html: headerHtml,
    footer_html: footerHtml,
    content_for_layout: contentForLayout,
  });
}
