/**
 * horizon-catalog.ts
 *
 * Central registry for the Horizon Pro v2.7.0 theme section catalog.
 *
 * Provides:
 *  - HORIZON_SECTION_CATEGORIES — maps every Horizon section type to a
 *    rendering category so PreviewRenderer can pick the right visual block.
 *  - HORIZON_CATEGORY_DESCRIPTIONS — human-readable purpose for each category.
 *  - HORIZON_HOMEPAGE_SECTIONS — the curated section types that form a strong
 *    e-commerce homepage flow, used when building the LLM prompt.
 *  - HorizonSectionSpec — the shape returned from a Pinecone search
 *    (see horizon-catalog-search.ts for searchHorizonSections()).
 */

// ---------------------------------------------------------------------------
// Section category map  (covers all 172 Horizon Pro liquid sections)
// ---------------------------------------------------------------------------

export type HorizonCategory =
  | 'hero'
  | 'collection'
  | 'editorial'
  | 'testimonials'
  | 'trust'
  | 'newsletter'
  | 'marquee'
  | 'ugc'
  | 'faq'
  | 'video'
  | 'blog'
  | 'stats'
  | 'comparison'
  | 'countdown'
  | 'promo'
  | 'tabs'
  | 'divider'
  | 'header'
  | 'footer'
  | 'image'
  | 'generic';

export const HORIZON_SECTION_CATEGORIES: Record<string, HorizonCategory> = {
  // Hero / Banner
  'hero': 'hero',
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
  // Aliases the LLM may generate
  'image-banner': 'hero',
  'hero-banner': 'hero',

  // Collection / Product Grid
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
  // Aliases
  'featured-collection': 'collection',
  'featured-products': 'collection',

  // Editorial / Brand Story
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
  'skincare-media-carousel': 'editorial',
  'image-with-text': 'editorial',
  // Alias
  'rich-text': 'editorial',

  // Testimonials / Reviews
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

  // Trust / Social Proof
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
  'as-seen-in': 'trust',
  'neeloos-strip': 'trust',
  'neeloss-help': 'trust',

  // Newsletter / Email
  'editorial-newsletter': 'newsletter',
  'newsletter-signup-v2': 'newsletter',
  'newsletter-signup': 'newsletter',

  // Marquee / Scrolling text
  'editorial-marquee': 'marquee',
  'marquee': 'marquee',
  'horizontal-scrolling-text': 'marquee',

  // UGC / Media Gallery
  'editorial-ugc-strip': 'ugc',
  'ugc-gallery': 'ugc',
  'ugc-with-product': 'ugc',
  'ugc-media-strip': 'ugc',
  'vertical-photo-grid': 'ugc',
  'pastel-product-social-ugc': 'ugc',
  'pastel-ugc': 'ugc',
  'neeloos-video': 'ugc',

  // FAQ / Accordion
  'faq-v2': 'faq',
  'faq-v3': 'faq',
  'faq-waves': 'faq',
  'faq-with-image': 'faq',
  'faq-product': 'faq',
  'editorial-accordion': 'faq',
  'pastel-product-faq': 'faq',

  // Video
  'editorial-video': 'video',
  'video-with-overlay': 'video',
  'shoppable-video': 'video',

  // Blog
  'featured-blog-posts': 'blog',
  'featured-posts': 'blog',

  // Stats / Numbers
  'product-stats': 'stats',

  // Comparison
  'brand-comparison': 'comparison',
  'comparison-v2': 'comparison',
  'comparison-v3': 'comparison',
  'comparison-waves': 'comparison',
  'product-comparison': 'comparison',
  'before-after-slider': 'comparison',

  // Countdown / Urgency
  'urgency-countdown': 'countdown',
  'discount-countdown': 'countdown',

  // Promo / Banner Strip
  'editorial-promo-banner': 'promo',
  'promotional-banners': 'promo',
  'service-promo-banner': 'promo',
  'guarantee-banner-promo': 'promo',

  // Product Tabs
  'product-tabs': 'tabs',
  'product-tabs-v2': 'tabs',

  // Divider / Wave
  'divider': 'divider',
  'wave-divider-down': 'divider',
  'wave-divider-up': 'divider',
  'wave-gradient': 'divider',
  'luxury-waves': 'divider',

  // Header / Footer (rendered by section groups, not by PreviewRenderer)
  'header': 'header',
  'header-announcements': 'header',
  'footer': 'footer',
  'footer-utilities': 'footer',

  // Image
  'simple-image': 'image',
  'logo': 'image',
};

export function getHorizonCategory(sectionType: string): HorizonCategory {
  return HORIZON_SECTION_CATEGORIES[sectionType] ?? 'generic';
}

// ---------------------------------------------------------------------------
// Category human-readable descriptions (used for LLM context)
// ---------------------------------------------------------------------------

export const HORIZON_CATEGORY_DESCRIPTIONS: Record<HorizonCategory, string> = {
  hero: 'Full-width hero banner or slideshow with background image/video, heading, subheading, and CTA buttons',
  collection: 'Product grid or collection showcase with product cards, images, titles, and prices',
  editorial: 'Brand story, media+text split, lifestyle content, or editorial copy block',
  testimonials: 'Customer reviews, star ratings, quote cards, and social proof text',
  trust: 'Trust badges, guarantee icons, used-by logos, and shipping assurances',
  newsletter: 'Email signup form with headline and input field',
  marquee: 'Scrolling ticker strip — brand names, offers, or announcement text',
  ugc: 'User-generated content gallery, Instagram-style photo grid',
  faq: 'Expandable FAQ accordion with questions and answers',
  video: 'Embedded video hero or shoppable video player',
  blog: 'Blog post cards and featured articles',
  stats: 'Key stat numbers — sales count, reviews, sustainability metrics',
  comparison: 'Before/after slider or comparison table',
  countdown: 'Urgency countdown timer tied to a sale or offer',
  promo: 'Promotional banner strip announcing a sale or offer',
  tabs: 'Tabbed content — ingredients, specifications, reviews',
  divider: 'Visual divider, wave separator, or gradient spacer',
  header: 'Store header and navigation (managed by section group)',
  footer: 'Store footer (managed by section group)',
  image: 'Standalone image or logo display',
  generic: 'Custom or utility section',
};

// ---------------------------------------------------------------------------
// Curated homepage section flow
// Grouped by conversion stage so the LLM can build a complete page.
// ---------------------------------------------------------------------------

export interface HorizonHomepageStage {
  stage: string;
  description: string;
  /** Preferred Horizon section types, in priority order */
  preferred: string[];
}

export const HORIZON_HOMEPAGE_STAGES: HorizonHomepageStage[] = [
  {
    stage: 'hero',
    description: 'Primary above-the-fold hero or slideshow',
    preferred: ['editorial-hero', 'hero', 'premium-hero-banner', 'slideshow', 'hero-split'],
  },
  {
    stage: 'marquee',
    description: 'Brief scrolling ticker strip below hero (trust phrases or categories)',
    preferred: ['editorial-marquee', 'marquee', 'horizontal-scrolling-text'],
  },
  {
    stage: 'collection',
    description: 'Bestselling or featured product grid',
    preferred: ['bestsellers-row', 'featured-products-grid', 'editorial-collection-grid', 'trending-products'],
  },
  {
    stage: 'editorial',
    description: 'Brand story or lifestyle split-image editorial',
    preferred: ['brand-story', 'editorial-brand-story', 'media-with-content', 'product-storytelling-v2'],
  },
  {
    stage: 'ugc',
    description: 'Social proof photo strip — customer photos or Instagram feed',
    preferred: ['editorial-ugc-strip', 'ugc-gallery', 'vertical-photo-grid'],
  },
  {
    stage: 'testimonials',
    description: 'Customer reviews or testimonials carousel',
    preferred: ['editorial-testimonials', 'reviews-carousel', 'customer-reviews-v2'],
  },
  {
    stage: 'trust',
    description: 'Trust bar — free shipping, guarantee, returns',
    preferred: ['editorial-trust-bar', 'trust-icons-row', 'guarantee'],
  },
  {
    stage: 'newsletter',
    description: 'Email capture section',
    preferred: ['editorial-newsletter', 'newsletter-signup-v2'],
  },
];

// ---------------------------------------------------------------------------
// Section spec (populated by horizon-catalog-search.ts)
// ---------------------------------------------------------------------------

export interface HorizonSectionSpec {
  id: string;
  sectionType: string;
  schemaName: string;
  category: HorizonCategory;
  settingKeys: string[];
  blockTypes: string[];
  maxBlocks: number;
  score: number;
  /** Compact JSON string of the schema — stored during sync v2+.
   *  Used for production RAG code generation without filesystem access. */
  schemaCompact?: string;
}

// ---------------------------------------------------------------------------
// LLM prompt helpers
// ---------------------------------------------------------------------------

/**
 * Builds a compact Horizon section catalog string for inclusion in the
 * LLM system prompt. Each entry shows the section type, category, and the
 * settings keys the LLM is allowed to use.
 */
export function buildHorizonCatalogPromptBlock(
  sections: HorizonSectionSpec[],
): string {
  const lines = sections.map((s) => {
    const settings = s.settingKeys.slice(0, 20).join(', ') || 'none';
    const blocks = s.blockTypes.length > 0 ? ` Blocks: ${s.blockTypes.join(', ')}.` : '';
    return `- type="${s.sectionType}" (${s.category}): settings [${settings}].${blocks}`;
  });
  return lines.join('\n');
}

/**
 * Given Pinecone results, selects the best section type for each homepage
 * stage (hero → marquee → collection → editorial → ugc → testimonials →
 * trust → newsletter).  Returns an ordered list of {stage, sectionType}.
 */
export function buildStagedHomepageLayout(
  hits: HorizonSectionSpec[],
): Array<{ stage: string; sectionType: string }> {
  const hitTypes = new Set(hits.map((h) => h.sectionType));
  const layout: Array<{ stage: string; sectionType: string }> = [];

  for (const { stage, preferred } of HORIZON_HOMEPAGE_STAGES) {
    // Pick first preferred that was actually returned by Pinecone,
    // otherwise pick the first preferred regardless (always include the stage).
    const match = preferred.find((t) => hitTypes.has(t)) ?? preferred[0];
    layout.push({ stage, sectionType: match });
  }

  return layout;
}
