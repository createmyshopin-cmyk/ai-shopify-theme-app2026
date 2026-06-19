/**
 * sync-horizon-to-pinecone.ts
 *
 * Parses every Liquid section in the Horizon Pro base theme, extracts its
 * {% schema %} block, categorises the section, builds rich embedding text,
 * and upserts the records to the Pinecone `horizon-catalog` namespace using
 * integrated inference (no external embedding API required).
 *
 * Run with:
 *   npx tsx scripts/sync-horizon-to-pinecone.ts
 * or:
 *   npx ts-node -r dotenv/config scripts/sync-horizon-to-pinecone.ts
 */

import 'dotenv/config';
import { readdir, readFile } from 'fs/promises';
import { join, resolve } from 'path';
import { Pinecone, type IntegratedRecord, type RecordMetadata } from '@pinecone-database/pinecone';

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------

/** Absolute path to the Horizon Pro base theme directory */
const BASE_THEME_DIR = resolve(__dirname, '../../base theme');

const PINECONE_INDEX_NAME = process.env.PINECONE_INDEX_NAME?.trim() || 'theme-ai';
const HORIZON_NAMESPACE = 'horizon-catalog';
const BATCH_SIZE = 50;

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface SchemaSettingItem {
  id?: string;
  type?: string;
  label?: string;
  default?: unknown;
}

interface SchemaBlockDefinition {
  type: string;
  name?: string;
  limit?: number;
  settings?: SchemaSettingItem[];
}

interface SchemaPreset {
  name?: string;
}

interface HorizonSectionSchema {
  name?: string;
  tag?: string;
  class?: string;
  max_blocks?: number;
  blocks?: SchemaBlockDefinition[];
  settings?: SchemaSettingItem[];
  presets?: SchemaPreset[];
  enabled_on?: Record<string, unknown>;
  disabled_on?: Record<string, unknown>;
}

interface HorizonSectionRecord extends RecordMetadata {
  text: string;
  source: string;
  asset_type: string;
  file_name: string;
  section_type: string;
  schema_name: string;
  category: string;
  setting_keys: string;
  block_types: string;
  max_blocks: number;
  preset_names: string;
  /** Compact JSON string of the schema (name + top-20 settings + blocks).
   *  Enables production LLM context without filesystem access. */
  schema_compact: string;
}

type HorizonPineconeRecord = IntegratedRecord<HorizonSectionRecord> & { _id: string };

// ---------------------------------------------------------------------------
// Section category mapping
// ---------------------------------------------------------------------------

const CATEGORY_MAP: Record<string, string> = {
  // --- Hero / Banner ---
  hero: 'hero',
  'editorial-hero': 'hero',
  'hero-split': 'hero',
  'hero-wave': 'hero',
  'premium-hero-banner': 'hero',
  'media-slideshow-banner': 'hero',
  'slideshow': 'hero',
  'slideshow-image-only': 'hero',
  'slideshow-with-card': 'hero',
  'hero-collection-grid': 'hero',
  'hero-product-features': 'hero',
  'luxury-product-showcase': 'hero',
  'pastel-hero': 'hero',
  'pastel-hero-2': 'hero',
  'premium-split-layout': 'hero',
  // --- Collection / Product Grid ---
  'editorial-collection-grid': 'collection',
  'editorial-product-grid': 'collection',
  'editorial-product-row': 'collection',
  'bestsellers-row': 'collection',
  'featured-products-grid': 'collection',
  'featured-product-grid-v2': 'collection',
  'ai-featured-products-grid': 'collection',
  'trending-products': 'collection',
  'simple-product-grid': 'collection',
  'product-list': 'collection',
  'collection-cards': 'collection',
  'collection-fancy': 'collection',
  'collection-links': 'collection',
  'collection-list': 'collection',
  'collection-showcase-v2': 'collection',
  'collections-carousel': 'collection',
  'collections-slider-v2': 'collection',
  'category-navigation': 'collection',
  'shop-by-age': 'collection',
  'shop-by-categories': 'collection',
  'homepage-product': 'collection',
  'neeloos-you-may-also-like': 'collection',
  'pastel-product-grid': 'collection',
  'pastel-related-products': 'collection',
  'product-recommendations': 'collection',
  'recent-purchases': 'collection',
  // --- Editorial / Brand Story ---
  'brand-story': 'editorial',
  'editorial-brand-story': 'editorial',
  'editorial-headline': 'editorial',
  'simple-text': 'editorial',
  'photo-with-text': 'editorial',
  'media-with-content': 'editorial',
  'image-split': 'editorial',
  'image-feature-split': 'editorial',
  'product-storytelling': 'editorial',
  'product-storytelling-v2': 'editorial',
  'product-benefits-center': 'editorial',
  'product-bubbles': 'editorial',
  'luxury-lifestyle': 'editorial',
  'luxury-product-features': 'editorial',
  'how-to-use': 'editorial',
  'key-ingredients': 'editorial',
  'lifestyle-with-waves': 'editorial',
  'wave-product-features': 'editorial',
  'benefits': 'editorial',
  'benefits-swap': 'editorial',
  'pastel-brand-story': 'editorial',
  'pastel-editorial': 'editorial',
  'pastel-mission': 'editorial',
  'pastel-ingredients': 'editorial',
  'pastel-is-this-for-you': 'editorial',
  'pastel-rest-and-recover': 'editorial',
  'pastel-pure-ingredients': 'editorial',
  'neeloos': 'editorial',
  'neeloos-ingredients': 'editorial',
  'neeloos-strip': 'editorial',
  'skincare-media-carousel': 'editorial',
  // --- Testimonials / Reviews ---
  'editorial-testimonials': 'testimonials',
  'reviews-carousel': 'testimonials',
  'customer-reviews-v2': 'testimonials',
  'testimonials-slider': 'testimonials',
  'premium-reviews': 'testimonials',
  'luxury-testimonials': 'testimonials',
  'focus-product-review': 'testimonials',
  'forge-reviews': 'testimonials',
  'rotating-quotes': 'testimonials',
  'reviews-with-image': 'testimonials',
  'quote-wide': 'testimonials',
  'neeloos-reviews': 'testimonials',
  'pastel-testimonials': 'testimonials',
  // --- Trust / Social Proof ---
  'editorial-trust-bar': 'trust',
  'editorial-used-by': 'trust',
  'trust-icons-row': 'trust',
  'trust-badges-v4': 'trust',
  'trust-v2': 'trust',
  'social-proof': 'trust',
  'social-proof-with-results': 'trust',
  'guarantee': 'trust',
  'guarantee-banner': 'trust',
  'shipping-info': 'trust',
  'pastel-trust-strip': 'trust',
  'pastel-guarantee': 'trust',
  'neeloos-strip': 'trust',
  'neeloss-help': 'trust',
  'as-seen-in': 'trust',
  // --- Newsletter / Email ---
  'editorial-newsletter': 'newsletter',
  'newsletter-signup-v2': 'newsletter',
  'newsletter-signup': 'newsletter',
  'pastel-product-faq': 'newsletter',
  // --- Marquee / Scrolling ---
  'editorial-marquee': 'marquee',
  'marquee': 'marquee',
  'horizontal-scrolling-text': 'marquee',
  // --- UGC / Media Gallery ---
  'editorial-ugc-strip': 'ugc',
  'ugc-gallery': 'ugc',
  'ugc-with-product': 'ugc',
  'ugc-media-strip': 'ugc',
  'vertical-photo-grid': 'ugc',
  'pastel-product-social-ugc': 'ugc',
  'pastel-ugc': 'ugc',
  'neeloos-video': 'ugc',
  // --- FAQ / Accordion ---
  'faq-v2': 'faq',
  'faq-v3': 'faq',
  'faq-waves': 'faq',
  'faq-with-image': 'faq',
  'faq-product': 'faq',
  'editorial-accordion': 'faq',
  // --- Video ---
  'editorial-video': 'video',
  'video-with-overlay': 'video',
  'shoppable-video': 'video',
  // --- Blog ---
  'featured-blog-posts': 'blog',
  'featured-posts': 'blog',
  // --- Stats / Numbers ---
  'product-stats': 'stats',
  'brand-comparison': 'comparison',
  'comparison-v2': 'comparison',
  'comparison-v3': 'comparison',
  'comparison-waves': 'comparison',
  'product-comparison': 'comparison',
  'before-after-slider': 'comparison',
  // --- Countdown / Urgency ---
  'urgency-countdown': 'countdown',
  'discount-countdown': 'countdown',
  // --- Promo / Banner ---
  'editorial-promo-banner': 'promo',
  'promotional-banners': 'promo',
  'service-promo-banner': 'promo',
  // --- Product Tabs ---
  'product-tabs': 'tabs',
  'product-tabs-v2': 'tabs',
  // --- Divider ---
  'divider': 'divider',
  'wave-divider-down': 'divider',
  'wave-divider-up': 'divider',
  'wave-gradient': 'divider',
  'luxury-waves': 'divider',
  // --- Header / Footer (managed by groups) ---
  'header': 'header',
  'header-announcements': 'header',
  'footer': 'footer',
  'footer-utilities': 'footer',
  // --- Simple image ---
  'simple-image': 'image',
  'logo': 'image',
};

function categorise(sectionType: string): string {
  return CATEGORY_MAP[sectionType] ?? 'generic';
}

// ---------------------------------------------------------------------------
// Schema extraction
// ---------------------------------------------------------------------------

const SCHEMA_REGEX = /\{%-?\s*schema\s*-?%\}([\s\S]*?)\{%-?\s*endschema\s*-?%\}/i;

function extractSchema(source: string): HorizonSectionSchema | null {
  const match = SCHEMA_REGEX.exec(source);
  if (!match?.[1]) return null;
  try {
    return JSON.parse(match[1].trim()) as HorizonSectionSchema;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Compact schema builder (for production LLM context)
// ---------------------------------------------------------------------------

function buildCompactSchema(schema: HorizonSectionSchema): string {
  try {
    const compact = {
      name: schema.name ?? '',
      settings: (schema.settings ?? [])
        .slice(0, 20)
        .filter((s): s is SchemaSettingItem & { id: string } => typeof s.id === 'string')
        .map((s) => ({
          id: s.id,
          type: s.type ?? 'text',
          ...(s.default !== undefined ? { default: s.default } : {}),
        })),
      blocks: (schema.blocks ?? [])
        .filter((b) => !b.type.startsWith('@') && !b.type.startsWith('_'))
        .map((b) => ({
          type: b.type,
          ...(b.limit ? { limit: b.limit } : {}),
        })),
      presets: (schema.presets ?? []).slice(0, 2).map((p) => ({
        name: p.name ?? '',
      })),
    };
    return JSON.stringify(compact);
  } catch {
    return '{}';
  }
}

// ---------------------------------------------------------------------------
// Embedding text builder
// ---------------------------------------------------------------------------

function resolveSchemaName(name: string | undefined, sectionType: string): string {
  if (!name) return sectionType;
  // t: locale keys → readable fallback
  if (name.startsWith('t:')) return sectionType.replace(/-/g, ' ');
  return name;
}

function settingIds(schema: HorizonSectionSchema): string[] {
  return (schema.settings ?? [])
    .map((s) => s.id)
    .filter((id): id is string => typeof id === 'string' && id.length > 0);
}

function publicBlockTypes(schema: HorizonSectionSchema): string[] {
  return (schema.blocks ?? [])
    .map((b) => b.type)
    .filter((t) => !t.startsWith('@') && !t.startsWith('_'));
}

function buildEmbeddingText(
  sectionType: string,
  schema: HorizonSectionSchema,
  category: string,
): string {
  const name = resolveSchemaName(schema.name, sectionType);
  const keys = settingIds(schema).slice(0, 30).join(', ');
  const blocks = publicBlockTypes(schema).join(', ');
  const presets = (schema.presets ?? [])
    .map((p) => resolveSchemaName(p.name, sectionType))
    .join(', ');

  const parts = [
    `Horizon Pro v2.7.0 theme section: "${name}" (type: ${sectionType}).`,
    `Category: ${category}.`,
  ];

  const categoryDescriptions: Record<string, string> = {
    hero: 'Full-width hero banner, slideshow, or split-screen with heading, subheading, CTA buttons, background image or video, and overlay.',
    collection: 'Product grid or collection showcase displaying product cards, images, titles, prices, and add-to-cart options.',
    editorial: 'Brand story, editorial content, media with text, split-image layout, lifestyle imagery with copy.',
    testimonials: 'Customer reviews, testimonials, quotes, star ratings, and social proof text.',
    trust: 'Trust badges, guarantee seals, social proof metrics, shipping assurances, used-by logos.',
    newsletter: 'Email signup form, newsletter subscription with headline and input field.',
    marquee: 'Scrolling ticker, announcement bar, horizontal scrolling text strip.',
    ugc: 'User-generated content gallery, photo grid, shoppable social feed.',
    faq: 'Frequently asked questions accordion, expandable answers, help text.',
    video: 'Video hero, embedded video section, shoppable video player.',
    blog: 'Blog post cards, featured articles, editorial blog grid.',
    stats: 'Key statistics, product metrics, benefit numbers.',
    comparison: 'Before/after slider, product comparison table, brand comparison.',
    countdown: 'Urgency countdown timer, discount countdown, sale deadline.',
    promo: 'Promotional banner, sale strip, offer announcement.',
    tabs: 'Product tabs with ingredients, specifications, reviews.',
    divider: 'Visual divider, wave separator, gradient spacer.',
    header: 'Store header, navigation bar, announcement bar.',
    footer: 'Store footer, links, copyright, social icons.',
    image: 'Simple image section, logo display.',
    generic: 'Utility or custom section.',
  };

  if (categoryDescriptions[category]) {
    parts.push(`Purpose: ${categoryDescriptions[category]}`);
  }

  if (keys) parts.push(`Available settings: ${keys}.`);
  if (blocks) parts.push(`Supported blocks: ${blocks}.`);
  if (presets) parts.push(`Presets: ${presets}.`);

  return parts.join(' ');
}

// ---------------------------------------------------------------------------
// Pinecone helpers
// ---------------------------------------------------------------------------

function getPineconeClient(): Pinecone {
  const apiKey = process.env.PINECONE_API_KEY?.trim();
  if (!apiKey) throw new Error('Missing PINECONE_API_KEY environment variable');
  return new Pinecone({ apiKey });
}

async function upsertBatch(
  index: ReturnType<InstanceType<typeof Pinecone>['index']>,
  batch: HorizonPineconeRecord[],
): Promise<void> {
  await index.upsertRecords({ records: batch } as Parameters<typeof index.upsertRecords>[0]);
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  console.log('[sync-horizon] Starting Horizon Pro → Pinecone sync');
  console.log(`[sync-horizon] Base theme path: ${BASE_THEME_DIR}`);

  const pc = getPineconeClient();
  const index = pc.index(PINECONE_INDEX_NAME).namespace(HORIZON_NAMESPACE);

  const sectionsDir = join(BASE_THEME_DIR, 'sections');

  let files: string[];
  try {
    files = await readdir(sectionsDir);
  } catch (err) {
    console.error('[sync-horizon] Failed to read sections directory:', err);
    process.exit(1);
  }

  const liquidFiles = files.filter(
    (f) => f.endsWith('.liquid') && !f.startsWith('_'),
  );

  console.log(`[sync-horizon] Found ${liquidFiles.length} section liquid files`);

  const records: HorizonPineconeRecord[] = [];
  let skipped = 0;

  for (const file of liquidFiles) {
    const filePath = join(sectionsDir, file);
    let source: string;
    try {
      source = await readFile(filePath, 'utf-8');
    } catch {
      console.warn(`[sync-horizon] Could not read ${file} — skipping`);
      skipped++;
      continue;
    }

    const schema = extractSchema(source);
    if (!schema) {
      console.warn(`[sync-horizon] No schema in ${file} — skipping`);
      skipped++;
      continue;
    }

    const sectionType = file.replace('.liquid', '');
    const category = categorise(sectionType);
    const text = buildEmbeddingText(sectionType, schema, category);

    const keys = settingIds(schema);
    const blocks = publicBlockTypes(schema);
    const presetNames = (schema.presets ?? [])
      .map((p) => resolveSchemaName(p.name, sectionType))
      .join(',');

    records.push({
      _id: `section_${sectionType}`,
      text,
      source: 'horizon-pro',
      asset_type: 'section',
      file_name: file,
      section_type: sectionType,
      schema_name: resolveSchemaName(schema.name, sectionType),
      category,
      setting_keys: keys.join(','),
      block_types: blocks.join(','),
      max_blocks: typeof schema.max_blocks === 'number' ? schema.max_blocks : -1,
      preset_names: presetNames,
      schema_compact: buildCompactSchema(schema),
    });
  }

  console.log(
    `[sync-horizon] Parsed ${records.length} sections (${skipped} skipped — no schema)`,
  );

  // Upsert in batches
  const totalBatches = Math.ceil(records.length / BATCH_SIZE);
  for (let i = 0; i < records.length; i += BATCH_SIZE) {
    const batch = records.slice(i, i + BATCH_SIZE);
    const batchNum = Math.floor(i / BATCH_SIZE) + 1;
    try {
      await upsertBatch(index, batch);
      console.log(
        `[sync-horizon] Upserted batch ${batchNum}/${totalBatches} (${batch.length} records)`,
      );
    } catch (err) {
      console.error(`[sync-horizon] Batch ${batchNum} failed:`, err);
      throw err;
    }
  }

  console.log(
    `\n[sync-horizon] ✅ Done! ${records.length} Horizon sections upserted to Pinecone index "${PINECONE_INDEX_NAME}" namespace "${HORIZON_NAMESPACE}"`,
  );
}

main().catch((err) => {
  console.error('[sync-horizon] Fatal error:', err);
  process.exit(1);
});
