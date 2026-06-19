'use client';

/**
 * PreviewRenderer.tsx
 *
 * Spec-driven Horizon Pro v2.7.0 theme emulator.
 *
 * Instead of three hard-coded JSX blocks, this renderer:
 *  1. Looks up the section's category from HORIZON_SECTION_CATEGORIES.
 *  2. Calls the matching category renderer with the raw settings object.
 *  3. Injects brand colors & typography as CSS custom properties on the root.
 *
 * Adding a new Horizon section type requires only one line in horizon-catalog.ts.
 */

import React, { useMemo } from 'react';
import { getHorizonCategory, type HorizonCategory } from '@/lib/horizon-catalog';

// ---------------------------------------------------------------------------
// Types mirroring the shape coming from the LLM / save-preview route
// ---------------------------------------------------------------------------

export interface SectionDefinition {
  type: string;
  settings?: Record<string, unknown>;
  blocks?: Record<string, { type: string; settings?: Record<string, unknown> }>;
  block_order?: string[];
}

export interface LayoutConfig {
  sections?: Record<string, SectionDefinition>;
  order?: string[];
}

export interface ThemeColors {
  brand_primary?: string;
  brand_secondary?: string;
  background?: string;
  text?: string;
  button_background?: string;
  button_text?: string;
}

export interface ThemeTypography {
  heading_font?: string;
  body_font?: string;
}

export interface ThemeSettings {
  colors?: ThemeColors;
  typography?: ThemeTypography;
}

export interface PreviewRendererProps {
  layoutConfig?: LayoutConfig | null;
  themeSettings?: ThemeSettings | null;
}

// ---------------------------------------------------------------------------
// Settings helpers
// ---------------------------------------------------------------------------

function str(
  settings: Record<string, unknown> | undefined,
  ...keys: string[]
): string {
  if (!settings) return '';
  for (const key of keys) {
    const v = settings[key];
    if (typeof v === 'string' && v.trim()) return v.trim();
  }
  return '';
}

function num(
  settings: Record<string, unknown> | undefined,
  key: string,
  fallback: number,
): number {
  const v = settings?.[key];
  return typeof v === 'number' ? v : fallback;
}

/** Collect ordered block definitions from a section */
function orderedBlocks(
  section: SectionDefinition,
): Array<{ id: string; type: string; settings: Record<string, unknown> }> {
  if (!section.blocks) return [];
  const order = Array.isArray(section.block_order)
    ? section.block_order
    : Object.keys(section.blocks);
  return order
    .map((id) => {
      const block = section.blocks?.[id];
      if (!block) return null;
      return { id, type: block.type, settings: block.settings ?? {} };
    })
    .filter((b): b is NonNullable<typeof b> => b !== null);
}

/** Resolve Google Font family from a font handle or raw string */
function fontFamily(handle: string | undefined): string {
  if (!handle) return 'inherit';
  // handles like "playfair_display_n4" → "Playfair Display"
  const cleaned = handle
    .replace(/_n\d+$/, '')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
  return `'${cleaned}', serif`;
}

// ---------------------------------------------------------------------------
// Shared sub-components
// ---------------------------------------------------------------------------

function SectionWrapper({
  id,
  category,
  children,
  className = '',
  'data-testid': testId,
}: {
  id: string;
  category: string;
  children: React.ReactNode;
  className?: string;
  'data-testid'?: string;
}) {
  return (
    <div
      data-section-id={id}
      data-section-type={id}
      data-section-category={category}
      data-testid={testId ?? `preview-section-${id}`}
      className={`w-full overflow-hidden ${className}`}
    >
      {children}
    </div>
  );
}

function Btn({
  label,
  variant = 'primary',
}: {
  label: string;
  variant?: 'primary' | 'secondary';
}) {
  if (!label) return null;
  return (
    <span
      className={
        variant === 'primary'
          ? 'inline-block rounded px-5 py-2.5 text-sm font-semibold tracking-wide cursor-pointer'
          : 'inline-block rounded border px-5 py-2.5 text-sm font-semibold tracking-wide cursor-pointer opacity-80'
      }
      style={
        variant === 'primary'
          ? {
              backgroundColor: 'var(--pr-btn-bg)',
              color: 'var(--pr-btn-text)',
            }
          : {
              borderColor: 'var(--pr-btn-bg)',
              color: 'var(--pr-btn-bg)',
            }
      }
    >
      {label}
    </span>
  );
}

function SectionLabel({ label }: { label: string }) {
  return (
    <p
      className="text-[10px] uppercase tracking-widest font-medium mb-2 opacity-50"
      style={{ color: 'var(--pr-text)' }}
    >
      {label}
    </p>
  );
}

function MockProductCard({
  title,
  index,
}: {
  title?: string;
  index: number;
}) {
  const fallbackTitles = [
    'Signature Collection Piece',
    'Limited Edition Essential',
    'Bestselling Classic',
    'New Arrival Favourite',
    'Premium Craft Item',
    'Seasonal Must-Have',
  ];
  const displayTitle = title || fallbackTitles[index % fallbackTitles.length];

  return (
    <div className="flex flex-col gap-2">
      <div
        className="rounded-lg aspect-[3/4] flex items-end p-3"
        style={{ backgroundColor: 'var(--pr-secondary)' }}
      >
        <div className="w-full">
          <div
            className="h-2 rounded w-3/4 mb-1 opacity-30"
            style={{ backgroundColor: 'var(--pr-text)' }}
          />
          <div
            className="h-2 rounded w-1/2 opacity-20"
            style={{ backgroundColor: 'var(--pr-text)' }}
          />
        </div>
      </div>
      <p className="text-xs font-medium leading-snug" style={{ color: 'var(--pr-text)' }}>
        {displayTitle}
      </p>
      <p className="text-xs opacity-60" style={{ color: 'var(--pr-text)' }}>
        $49.00
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Category renderers
// ---------------------------------------------------------------------------

function HeroSection({ sectionKey, section }: { sectionKey: string; section: SectionDefinition }) {
  const s = section.settings;
  const heading = str(s, 'heading', 'headline', 'title');
  const subheading = str(s, 'subheading', 'subtitle', 'description', 'text');
  const eyebrow = str(s, 'eyebrow', 'eyebrow_text', 'label');
  const cta1 = str(s, 'button_label', 'button_label_1', 'cta_label', 'primary_button_label');
  const cta2 = str(s, 'button_label_2', 'secondary_button_label', 'secondary_cta_label');

  return (
    <SectionWrapper id={sectionKey} category="hero" data-testid={`preview-section-${sectionKey}`}>
      <div
        className="relative flex min-h-[340px] flex-col items-center justify-center gap-6 px-8 py-16 text-center"
        style={{ backgroundColor: 'var(--pr-primary)' }}
      >
        {/* Decorative gradient blob */}
        <div
          className="pointer-events-none absolute inset-0 opacity-20"
          style={{
            backgroundImage:
              'radial-gradient(ellipse 80% 60% at 50% 50%, var(--pr-secondary) 0%, transparent 70%)',
          }}
        />
        <div className="relative z-10 flex flex-col items-center gap-4 max-w-2xl">
          {eyebrow && (
            <p
              className="text-xs uppercase tracking-[0.2em] font-medium opacity-70"
              style={{ color: 'var(--pr-btn-text)' }}
            >
              {eyebrow}
            </p>
          )}
          <h1
            className="text-3xl font-bold leading-tight md:text-4xl"
            style={{
              fontFamily: 'var(--pr-font-heading)',
              color: 'var(--pr-btn-text)',
            }}
          >
            {heading || 'Your brand headline here'}
          </h1>
          {subheading && (
            <p
              className="text-sm leading-relaxed opacity-80 max-w-md"
              style={{
                fontFamily: 'var(--pr-font-body)',
                color: 'var(--pr-btn-text)',
              }}
            >
              {subheading}
            </p>
          )}
          {(cta1 || cta2) && (
            <div className="flex flex-wrap justify-center gap-3 mt-2">
              {cta1 && <Btn label={cta1} variant="primary" />}
              {cta2 && (
                <span
                  className="inline-block rounded border px-5 py-2.5 text-sm font-semibold tracking-wide cursor-pointer"
                  style={{
                    borderColor: 'var(--pr-btn-text)',
                    color: 'var(--pr-btn-text)',
                    opacity: 0.8,
                  }}
                >
                  {cta2}
                </span>
              )}
            </div>
          )}
        </div>
      </div>
    </SectionWrapper>
  );
}

function CollectionSection({
  sectionKey,
  section,
}: {
  sectionKey: string;
  section: SectionDefinition;
}) {
  const s = section.settings;
  const heading = str(s, 'heading', 'title', 'section_title');
  const subheading = str(s, 'subheading', 'subtitle', 'description');

  // Gather product titles from blocks or settings
  const blocks = orderedBlocks(section);
  const productTitles: Array<string | undefined> = [];

  if (blocks.length > 0) {
    blocks.slice(0, 4).forEach((b) => {
      productTitles.push(str(b.settings, 'label', 'title', 'name') || undefined);
    });
  }

  // Fallback to settings.product_titles if present
  const settingsTitles = s?.product_titles;
  if (Array.isArray(settingsTitles) && productTitles.length === 0) {
    settingsTitles.slice(0, 4).forEach((t: unknown) => {
      productTitles.push(typeof t === 'string' ? t : undefined);
    });
  }

  while (productTitles.length < 4) productTitles.push(undefined);

  return (
    <SectionWrapper id={sectionKey} category="collection" data-testid={`preview-section-${sectionKey}`}>
      <div className="px-6 py-12" style={{ backgroundColor: 'var(--pr-bg)' }}>
        <SectionLabel label={section.type} />
        {heading && (
          <h2
            className="text-2xl font-bold mb-2"
            style={{
              fontFamily: 'var(--pr-font-heading)',
              color: 'var(--pr-text)',
            }}
          >
            {heading}
          </h2>
        )}
        {subheading && (
          <p
            className="text-sm mb-6 opacity-60"
            style={{ fontFamily: 'var(--pr-font-body)', color: 'var(--pr-text)' }}
          >
            {subheading}
          </p>
        )}
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          {productTitles.map((title, i) => (
            <MockProductCard key={i} title={title} index={i} />
          ))}
        </div>
      </div>
    </SectionWrapper>
  );
}

function EditorialSection({
  sectionKey,
  section,
}: {
  sectionKey: string;
  section: SectionDefinition;
}) {
  const s = section.settings;
  const heading = str(s, 'heading', 'title', 'headline', 'section_title');
  const body = str(s, 'text', 'description', 'body', 'content', 'story_text', 'subheading');
  const cta = str(s, 'button_label', 'cta_label', 'button_text');

  return (
    <SectionWrapper id={sectionKey} category="editorial" data-testid={`preview-section-${sectionKey}`}>
      <div
        className="flex flex-col md:flex-row items-center gap-8 px-8 py-14"
        style={{ backgroundColor: 'var(--pr-secondary)' }}
      >
        {/* Mock image side */}
        <div
          className="w-full md:w-2/5 aspect-[4/3] rounded-xl flex-shrink-0"
          style={{ backgroundColor: 'var(--pr-primary)', opacity: 0.2 }}
        />
        {/* Text side */}
        <div className="flex flex-col gap-4 flex-1">
          <SectionLabel label={section.type} />
          {heading && (
            <h2
              className="text-2xl font-bold leading-snug"
              style={{
                fontFamily: 'var(--pr-font-heading)',
                color: 'var(--pr-text)',
              }}
            >
              {heading}
            </h2>
          )}
          {body && (
            <p
              className="text-sm leading-relaxed opacity-70"
              style={{
                fontFamily: 'var(--pr-font-body)',
                color: 'var(--pr-text)',
              }}
            >
              {body}
            </p>
          )}
          {cta && (
            <div className="mt-2">
              <Btn label={cta} variant="primary" />
            </div>
          )}
        </div>
      </div>
    </SectionWrapper>
  );
}

function TestimonialsSection({
  sectionKey,
  section,
}: {
  sectionKey: string;
  section: SectionDefinition;
}) {
  const s = section.settings;
  const heading = str(s, 'heading', 'title', 'section_title');
  const blocks = orderedBlocks(section).slice(0, 3);

  const defaultTestimonials = [
    { quote: 'This product completely changed my routine. I love it!', author: 'Sarah M.' },
    { quote: 'Exceptional quality. Worth every penny.', author: 'James R.' },
    { quote: 'Fast delivery and beautiful packaging. 10/10.', author: 'Emma T.' },
  ];

  const cards = blocks.length > 0
    ? blocks.map((b) => ({
        quote: str(b.settings, 'text', 'quote', 'review', 'content'),
        author: str(b.settings, 'author', 'name', 'customer_name'),
      }))
    : defaultTestimonials;

  return (
    <SectionWrapper id={sectionKey} category="testimonials" data-testid={`preview-section-${sectionKey}`}>
      <div className="px-6 py-12" style={{ backgroundColor: 'var(--pr-bg)' }}>
        <SectionLabel label={section.type} />
        {heading && (
          <h2
            className="text-2xl font-bold mb-6 text-center"
            style={{
              fontFamily: 'var(--pr-font-heading)',
              color: 'var(--pr-text)',
            }}
          >
            {heading}
          </h2>
        )}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {cards.map((card, i) => (
            <div
              key={i}
              className="rounded-xl p-5 flex flex-col gap-3"
              style={{ backgroundColor: 'var(--pr-secondary)' }}
            >
              {/* Stars */}
              <div className="flex gap-0.5">
                {Array.from({ length: 5 }).map((_, si) => (
                  <span key={si} style={{ color: 'var(--pr-primary)' }} className="text-sm">
                    ★
                  </span>
                ))}
              </div>
              <p
                className="text-sm leading-relaxed italic"
                style={{ fontFamily: 'var(--pr-font-body)', color: 'var(--pr-text)' }}
              >
                &ldquo;{card.quote || 'Absolutely love this brand!'}&rdquo;
              </p>
              <p
                className="text-xs font-semibold"
                style={{ color: 'var(--pr-text)', opacity: 0.7 }}
              >
                — {card.author || 'Verified Customer'}
              </p>
            </div>
          ))}
        </div>
      </div>
    </SectionWrapper>
  );
}

function TrustSection({
  sectionKey,
  section,
}: {
  sectionKey: string;
  section: SectionDefinition;
}) {
  const blocks = orderedBlocks(section);
  const defaultPoints = [
    { icon: '🚚', label: 'Free Shipping' },
    { icon: '↩️', label: 'Easy Returns' },
    { icon: '🔒', label: 'Secure Checkout' },
    { icon: '🌿', label: 'Sustainably Made' },
  ];

  const points =
    blocks.length > 0
      ? blocks.slice(0, 6).map((b) => ({
          icon: str(b.settings, 'icon', 'emoji') || '✓',
          label: str(b.settings, 'title', 'label', 'text', 'heading') || b.type,
        }))
      : defaultPoints;

  return (
    <SectionWrapper id={sectionKey} category="trust" data-testid={`preview-section-${sectionKey}`}>
      <div
        className="px-6 py-8"
        style={{ backgroundColor: 'var(--pr-primary)', opacity: 0.95 }}
      >
        <div className="flex flex-wrap justify-center gap-6 md:gap-12">
          {points.map((p, i) => (
            <div key={i} className="flex items-center gap-2">
              <span className="text-xl">{p.icon}</span>
              <span
                className="text-xs font-semibold tracking-wide uppercase"
                style={{ color: 'var(--pr-btn-text)' }}
              >
                {p.label}
              </span>
            </div>
          ))}
        </div>
      </div>
    </SectionWrapper>
  );
}

function NewsletterSection({
  sectionKey,
  section,
}: {
  sectionKey: string;
  section: SectionDefinition;
}) {
  const s = section.settings;
  const heading = str(s, 'heading', 'title', 'newsletter_heading', 'section_title');
  const subheading = str(s, 'subheading', 'subtitle', 'description', 'text');
  const cta = str(s, 'button_label', 'submit_text', 'cta_label') || 'Subscribe';

  return (
    <SectionWrapper id={sectionKey} category="newsletter" data-testid={`preview-section-${sectionKey}`}>
      <div
        className="flex flex-col items-center gap-4 px-8 py-14 text-center"
        style={{ backgroundColor: 'var(--pr-secondary)' }}
      >
        <SectionLabel label={section.type} />
        <h2
          className="text-2xl font-bold"
          style={{
            fontFamily: 'var(--pr-font-heading)',
            color: 'var(--pr-text)',
          }}
        >
          {heading || 'Stay in the loop'}
        </h2>
        {subheading && (
          <p
            className="text-sm opacity-60 max-w-md"
            style={{ fontFamily: 'var(--pr-font-body)', color: 'var(--pr-text)' }}
          >
            {subheading}
          </p>
        )}
        <div className="flex gap-2 mt-2 w-full max-w-sm">
          <div
            className="flex-1 rounded border px-4 py-2 text-sm opacity-40"
            style={{
              borderColor: 'var(--pr-text)',
              color: 'var(--pr-text)',
            }}
          >
            you@example.com
          </div>
          <Btn label={cta} variant="primary" />
        </div>
      </div>
    </SectionWrapper>
  );
}

function MarqueeSection({
  sectionKey,
  section,
}: {
  sectionKey: string;
  section: SectionDefinition;
}) {
  const blocks = orderedBlocks(section);
  const defaultItems = ['Free Shipping', 'New Arrivals', 'Members-Only Deals', 'Handcrafted'];
  const items =
    blocks.length > 0
      ? blocks.map((b) => str(b.settings, 'text', 'label', 'announcement') || '●')
      : defaultItems;

  const repeated = [...items, ...items, ...items];

  return (
    <SectionWrapper id={sectionKey} category="marquee" data-testid={`preview-section-${sectionKey}`}>
      <div
        className="overflow-hidden py-3"
        style={{ backgroundColor: 'var(--pr-primary)' }}
      >
        <div className="flex gap-8 whitespace-nowrap">
          {repeated.map((item, i) => (
            <span
              key={i}
              className="text-xs font-semibold uppercase tracking-widest"
              style={{ color: 'var(--pr-btn-text)' }}
            >
              {item}
              {i < repeated.length - 1 && (
                <span className="mx-4 opacity-40">✦</span>
              )}
            </span>
          ))}
        </div>
      </div>
    </SectionWrapper>
  );
}

function UgcSection({
  sectionKey,
  section,
}: {
  sectionKey: string;
  section: SectionDefinition;
}) {
  const s = section.settings;
  const heading = str(s, 'heading', 'title', 'section_title');
  const count = Math.max(4, orderedBlocks(section).length || 6);

  return (
    <SectionWrapper id={sectionKey} category="ugc" data-testid={`preview-section-${sectionKey}`}>
      <div className="px-6 py-12" style={{ backgroundColor: 'var(--pr-bg)' }}>
        <SectionLabel label={section.type} />
        {heading && (
          <h2
            className="text-2xl font-bold mb-6 text-center"
            style={{
              fontFamily: 'var(--pr-font-heading)',
              color: 'var(--pr-text)',
            }}
          >
            {heading}
          </h2>
        )}
        <div className="grid grid-cols-3 gap-2 md:grid-cols-6">
          {Array.from({ length: Math.min(count, 6) }).map((_, i) => (
            <div
              key={i}
              className="aspect-square rounded-lg"
              style={{
                backgroundColor: 'var(--pr-secondary)',
                opacity: 0.6 + i * 0.06,
              }}
            />
          ))}
        </div>
      </div>
    </SectionWrapper>
  );
}

function FaqSection({
  sectionKey,
  section,
}: {
  sectionKey: string;
  section: SectionDefinition;
}) {
  const s = section.settings;
  const heading = str(s, 'heading', 'title', 'section_title');
  const blocks = orderedBlocks(section).slice(0, 5);
  const defaultFaqs = [
    { q: 'What is your return policy?', a: 'We offer hassle-free 30-day returns.' },
    { q: 'How long does shipping take?', a: 'Standard shipping: 3–5 business days.' },
    { q: 'Do you offer international delivery?', a: 'Yes, we ship to over 50 countries.' },
  ];

  const faqs =
    blocks.length > 0
      ? blocks.map((b) => ({
          q: str(b.settings, 'question', 'title', 'heading'),
          a: str(b.settings, 'answer', 'content', 'text', 'body'),
        }))
      : defaultFaqs;

  return (
    <SectionWrapper id={sectionKey} category="faq" data-testid={`preview-section-${sectionKey}`}>
      <div className="px-6 py-12" style={{ backgroundColor: 'var(--pr-bg)' }}>
        <SectionLabel label={section.type} />
        {heading && (
          <h2
            className="text-2xl font-bold mb-6"
            style={{
              fontFamily: 'var(--pr-font-heading)',
              color: 'var(--pr-text)',
            }}
          >
            {heading}
          </h2>
        )}
        <div className="flex flex-col divide-y" style={{ borderColor: 'var(--pr-text)', opacity: 1 }}>
          {faqs.map((faq, i) => (
            <div key={i} className="py-4">
              <p
                className="text-sm font-semibold mb-1"
                style={{ color: 'var(--pr-text)' }}
              >
                {faq.q || `FAQ ${i + 1}`}
              </p>
              {faq.a && (
                <p
                  className="text-xs opacity-60 leading-relaxed"
                  style={{ fontFamily: 'var(--pr-font-body)', color: 'var(--pr-text)' }}
                >
                  {faq.a}
                </p>
              )}
            </div>
          ))}
        </div>
      </div>
    </SectionWrapper>
  );
}

function VideoSection({
  sectionKey,
  section,
}: {
  sectionKey: string;
  section: SectionDefinition;
}) {
  const s = section.settings;
  const heading = str(s, 'heading', 'title', 'video_heading');
  return (
    <SectionWrapper id={sectionKey} category="video" data-testid={`preview-section-${sectionKey}`}>
      <div
        className="relative flex aspect-video w-full items-center justify-center"
        style={{ backgroundColor: 'var(--pr-primary)', opacity: 0.85 }}
      >
        <div className="flex flex-col items-center gap-4 text-center">
          <div
            className="h-16 w-16 rounded-full flex items-center justify-center"
            style={{ backgroundColor: 'var(--pr-btn-bg)', opacity: 0.9 }}
          >
            <span style={{ color: 'var(--pr-btn-text)', fontSize: 24 }}>▶</span>
          </div>
          {heading && (
            <p
              className="text-lg font-semibold"
              style={{
                fontFamily: 'var(--pr-font-heading)',
                color: 'var(--pr-btn-text)',
              }}
            >
              {heading}
            </p>
          )}
        </div>
        <SectionLabel label={section.type} />
      </div>
    </SectionWrapper>
  );
}

function BlogSection({
  sectionKey,
  section,
}: {
  sectionKey: string;
  section: SectionDefinition;
}) {
  const s = section.settings;
  const heading = str(s, 'heading', 'title', 'section_title');

  return (
    <SectionWrapper id={sectionKey} category="blog" data-testid={`preview-section-${sectionKey}`}>
      <div className="px-6 py-12" style={{ backgroundColor: 'var(--pr-bg)' }}>
        <SectionLabel label={section.type} />
        {heading && (
          <h2
            className="text-2xl font-bold mb-6"
            style={{ fontFamily: 'var(--pr-font-heading)', color: 'var(--pr-text)' }}
          >
            {heading}
          </h2>
        )}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {['The Art of Craft', 'Behind the Brand', 'New Season Edit'].map((title, i) => (
            <div
              key={i}
              className="rounded-xl overflow-hidden"
              style={{ backgroundColor: 'var(--pr-secondary)' }}
            >
              <div
                className="h-36"
                style={{ backgroundColor: 'var(--pr-primary)', opacity: 0.25 }}
              />
              <div className="p-4">
                <p className="text-xs uppercase tracking-wide mb-1 opacity-50" style={{ color: 'var(--pr-text)' }}>
                  Editorial
                </p>
                <p className="text-sm font-semibold" style={{ color: 'var(--pr-text)' }}>
                  {title}
                </p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </SectionWrapper>
  );
}

function StatsSection({
  sectionKey,
  section,
}: {
  sectionKey: string;
  section: SectionDefinition;
}) {
  const blocks = orderedBlocks(section);
  const defaultStats = [
    { value: '50K+', label: 'Happy Customers' },
    { value: '4.9★', label: 'Average Rating' },
    { value: '100%', label: 'Satisfaction Rate' },
    { value: '24h', label: 'Fast Dispatch' },
  ];

  const stats =
    blocks.length > 0
      ? blocks.slice(0, 4).map((b) => ({
          value: str(b.settings, 'value', 'stat', 'number'),
          label: str(b.settings, 'label', 'title', 'heading', 'text'),
        }))
      : defaultStats;

  return (
    <SectionWrapper id={sectionKey} category="stats" data-testid={`preview-section-${sectionKey}`}>
      <div
        className="px-6 py-10"
        style={{ backgroundColor: 'var(--pr-secondary)' }}
      >
        <SectionLabel label={section.type} />
        <div className="grid grid-cols-2 gap-6 md:grid-cols-4">
          {stats.map((stat, i) => (
            <div key={i} className="text-center">
              <p
                className="text-3xl font-bold"
                style={{
                  fontFamily: 'var(--pr-font-heading)',
                  color: 'var(--pr-primary)',
                }}
              >
                {stat.value || `${(i + 1) * 10}K+`}
              </p>
              <p className="text-xs mt-1 opacity-60" style={{ color: 'var(--pr-text)' }}>
                {stat.label || 'Metric'}
              </p>
            </div>
          ))}
        </div>
      </div>
    </SectionWrapper>
  );
}

function ComparisonSection({
  sectionKey,
  section,
}: {
  sectionKey: string;
  section: SectionDefinition;
}) {
  const s = section.settings;
  const heading = str(s, 'heading', 'title');

  return (
    <SectionWrapper id={sectionKey} category="comparison" data-testid={`preview-section-${sectionKey}`}>
      <div className="px-6 py-12" style={{ backgroundColor: 'var(--pr-bg)' }}>
        <SectionLabel label={section.type} />
        {heading && (
          <h2
            className="text-2xl font-bold mb-6 text-center"
            style={{ fontFamily: 'var(--pr-font-heading)', color: 'var(--pr-text)' }}
          >
            {heading}
          </h2>
        )}
        <div className="flex gap-2 rounded-xl overflow-hidden max-h-48">
          <div
            className="flex-1 rounded-l-xl flex items-center justify-center text-xs font-medium opacity-40"
            style={{ backgroundColor: 'var(--pr-secondary)', color: 'var(--pr-text)' }}
          >
            Before
          </div>
          <div
            className="flex-1 rounded-r-xl flex items-center justify-center text-xs font-medium opacity-80"
            style={{ backgroundColor: 'var(--pr-primary)', color: 'var(--pr-btn-text)' }}
          >
            After
          </div>
        </div>
      </div>
    </SectionWrapper>
  );
}

function CountdownSection({
  sectionKey,
  section,
}: {
  sectionKey: string;
  section: SectionDefinition;
}) {
  const s = section.settings;
  const heading = str(s, 'heading', 'title', 'sale_heading');

  return (
    <SectionWrapper id={sectionKey} category="countdown" data-testid={`preview-section-${sectionKey}`}>
      <div
        className="flex flex-col items-center gap-4 px-8 py-10 text-center"
        style={{ backgroundColor: 'var(--pr-primary)' }}
      >
        <SectionLabel label={section.type} />
        <h2
          className="text-xl font-bold"
          style={{ fontFamily: 'var(--pr-font-heading)', color: 'var(--pr-btn-text)' }}
        >
          {heading || 'Limited Time Offer'}
        </h2>
        <div className="flex gap-4">
          {['12', '34', '56', '07'].map((val, i) => (
            <div key={i} className="text-center">
              <div
                className="rounded-lg px-4 py-3 text-2xl font-bold tabular-nums"
                style={{
                  backgroundColor: 'var(--pr-btn-bg)',
                  color: 'var(--pr-btn-text)',
                }}
              >
                {val}
              </div>
              <p className="text-[10px] mt-1 uppercase tracking-wide opacity-60" style={{ color: 'var(--pr-btn-text)' }}>
                {['Hrs', 'Min', 'Sec', 'ms'][i]}
              </p>
            </div>
          ))}
        </div>
      </div>
    </SectionWrapper>
  );
}

function PromoSection({
  sectionKey,
  section,
}: {
  sectionKey: string;
  section: SectionDefinition;
}) {
  const s = section.settings;
  const heading = str(s, 'heading', 'title', 'promo_heading', 'text');
  const cta = str(s, 'button_label', 'cta_label') || 'Shop Now';

  return (
    <SectionWrapper id={sectionKey} category="promo" data-testid={`preview-section-${sectionKey}`}>
      <div
        className="flex items-center justify-between px-8 py-5 gap-4"
        style={{ backgroundColor: 'var(--pr-btn-bg)' }}
      >
        <p
          className="text-sm font-semibold"
          style={{ color: 'var(--pr-btn-text)', fontFamily: 'var(--pr-font-body)' }}
        >
          {heading || 'Special offer — today only!'}
        </p>
        <Btn label={cta} variant="secondary" />
      </div>
    </SectionWrapper>
  );
}

function TabsSection({
  sectionKey,
  section,
}: {
  sectionKey: string;
  section: SectionDefinition;
}) {
  const blocks = orderedBlocks(section);
  const tabs =
    blocks.length > 0
      ? blocks.slice(0, 4).map((b) => str(b.settings, 'label', 'title', 'tab_label') || b.type)
      : ['Description', 'Ingredients', 'How to Use', 'Reviews'];

  return (
    <SectionWrapper id={sectionKey} category="tabs" data-testid={`preview-section-${sectionKey}`}>
      <div className="px-6 py-8" style={{ backgroundColor: 'var(--pr-bg)' }}>
        <SectionLabel label={section.type} />
        <div className="flex gap-0 border-b mb-6" style={{ borderColor: 'var(--pr-text)', opacity: 1 }}>
          {tabs.map((tab, i) => (
            <button
              key={i}
              className={`px-5 py-2.5 text-xs font-semibold tracking-wide border-b-2 -mb-px ${i === 0 ? '' : 'opacity-40'}`}
              style={{
                color: 'var(--pr-text)',
                borderColor: i === 0 ? 'var(--pr-primary)' : 'transparent',
              }}
            >
              {tab}
            </button>
          ))}
        </div>
        <div
          className="h-16 rounded opacity-20"
          style={{ backgroundColor: 'var(--pr-text)' }}
        />
      </div>
    </SectionWrapper>
  );
}

function DividerSection({
  sectionKey,
  section,
}: {
  sectionKey: string;
  section: SectionDefinition;
}) {
  return (
    <SectionWrapper id={sectionKey} category="divider" data-testid={`preview-section-${sectionKey}`}>
      <div
        className="h-12 w-full"
        style={{ backgroundColor: 'var(--pr-secondary)', opacity: 0.5 }}
        title={section.type}
      />
    </SectionWrapper>
  );
}

function ImageSection({
  sectionKey,
  section,
}: {
  sectionKey: string;
  section: SectionDefinition;
}) {
  const s = section.settings;
  const heading = str(s, 'heading', 'caption', 'title');

  return (
    <SectionWrapper id={sectionKey} category="image" data-testid={`preview-section-${sectionKey}`}>
      <div
        className="flex items-center justify-center aspect-video w-full"
        style={{ backgroundColor: 'var(--pr-secondary)', opacity: 0.6 }}
      >
        {heading && (
          <p className="text-sm font-medium" style={{ color: 'var(--pr-text)' }}>
            {heading}
          </p>
        )}
      </div>
    </SectionWrapper>
  );
}

function FallbackSection({
  sectionKey,
  section,
}: {
  sectionKey: string;
  section: SectionDefinition;
}) {
  return (
    <SectionWrapper id={sectionKey} category="generic" data-testid={`preview-section-${sectionKey}`}>
      <div
        className="flex items-center justify-center px-6 py-10 border-2 border-dashed rounded-xl my-2 mx-4"
        style={{ borderColor: 'var(--pr-primary)', opacity: 0.4 }}
      >
        <div className="text-center">
          <p className="text-xs uppercase tracking-widest font-semibold mb-1" style={{ color: 'var(--pr-text)' }}>
            Section ready to publish
          </p>
          <code className="text-xs" style={{ color: 'var(--pr-primary)' }}>
            {section.type}
          </code>
        </div>
      </div>
    </SectionWrapper>
  );
}

// ---------------------------------------------------------------------------
// Category dispatcher
// ---------------------------------------------------------------------------

const CATEGORY_RENDERERS: Record<
  HorizonCategory,
  (props: { sectionKey: string; section: SectionDefinition }) => React.ReactElement
> = {
  hero: ({ sectionKey, section }) => <HeroSection sectionKey={sectionKey} section={section} />,
  collection: ({ sectionKey, section }) => <CollectionSection sectionKey={sectionKey} section={section} />,
  editorial: ({ sectionKey, section }) => <EditorialSection sectionKey={sectionKey} section={section} />,
  testimonials: ({ sectionKey, section }) => <TestimonialsSection sectionKey={sectionKey} section={section} />,
  trust: ({ sectionKey, section }) => <TrustSection sectionKey={sectionKey} section={section} />,
  newsletter: ({ sectionKey, section }) => <NewsletterSection sectionKey={sectionKey} section={section} />,
  marquee: ({ sectionKey, section }) => <MarqueeSection sectionKey={sectionKey} section={section} />,
  ugc: ({ sectionKey, section }) => <UgcSection sectionKey={sectionKey} section={section} />,
  faq: ({ sectionKey, section }) => <FaqSection sectionKey={sectionKey} section={section} />,
  video: ({ sectionKey, section }) => <VideoSection sectionKey={sectionKey} section={section} />,
  blog: ({ sectionKey, section }) => <BlogSection sectionKey={sectionKey} section={section} />,
  stats: ({ sectionKey, section }) => <StatsSection sectionKey={sectionKey} section={section} />,
  comparison: ({ sectionKey, section }) => <ComparisonSection sectionKey={sectionKey} section={section} />,
  countdown: ({ sectionKey, section }) => <CountdownSection sectionKey={sectionKey} section={section} />,
  promo: ({ sectionKey, section }) => <PromoSection sectionKey={sectionKey} section={section} />,
  tabs: ({ sectionKey, section }) => <TabsSection sectionKey={sectionKey} section={section} />,
  divider: ({ sectionKey, section }) => <DividerSection sectionKey={sectionKey} section={section} />,
  header: ({ sectionKey, section }) => <FallbackSection sectionKey={sectionKey} section={section} />,
  footer: ({ sectionKey, section }) => <FallbackSection sectionKey={sectionKey} section={section} />,
  image: ({ sectionKey, section }) => <ImageSection sectionKey={sectionKey} section={section} />,
  generic: ({ sectionKey, section }) => <FallbackSection sectionKey={sectionKey} section={section} />,
};

function renderSection(sectionKey: string, section: SectionDefinition): React.ReactElement {
  const category = getHorizonCategory(section.type);
  const Renderer = CATEGORY_RENDERERS[category] ?? CATEGORY_RENDERERS.generic;
  return <Renderer sectionKey={sectionKey} section={section} />;
}

// ---------------------------------------------------------------------------
// CSS variable injection
// ---------------------------------------------------------------------------

function buildCssVars(settings: ThemeSettings | null | undefined): React.CSSProperties {
  const colors = settings?.colors ?? {};
  const typography = settings?.typography ?? {};

  return {
    '--pr-primary': colors.brand_primary ?? '#111827',
    '--pr-secondary': colors.brand_secondary ?? '#F3F4F6',
    '--pr-bg': colors.background ?? '#FFFFFF',
    '--pr-text': colors.text ?? '#111827',
    '--pr-btn-bg': colors.button_background ?? '#111827',
    '--pr-btn-text': colors.button_text ?? '#FFFFFF',
    '--pr-font-heading': fontFamily(typography.heading_font),
    '--pr-font-body': fontFamily(typography.body_font),
  } as React.CSSProperties;
}

// ---------------------------------------------------------------------------
// Root component
// ---------------------------------------------------------------------------

function isValidLayoutConfig(val: unknown): val is LayoutConfig {
  if (!val || typeof val !== 'object' || Array.isArray(val)) return false;
  const lc = val as Record<string, unknown>;
  return (
    lc.sections != null &&
    typeof lc.sections === 'object' &&
    !Array.isArray(lc.sections)
  );
}

export function PreviewRenderer({ layoutConfig, themeSettings }: PreviewRendererProps) {
  const cssVars = useMemo(() => buildCssVars(themeSettings), [themeSettings]);

  if (!isValidLayoutConfig(layoutConfig)) {
    return (
      <div
        data-testid="preview-renderer"
        className="flex min-h-[320px] flex-col items-center justify-center gap-3 p-8 text-center"
        style={{ ...cssVars, backgroundColor: 'var(--pr-bg)', color: 'var(--pr-text)' }}
      >
        <div className="text-3xl opacity-30">🎨</div>
        <p className="text-sm opacity-50">
          No layout sections to preview yet.
        </p>
      </div>
    );
  }

  const order = Array.isArray(layoutConfig.order) && layoutConfig.order.length > 0
    ? layoutConfig.order
    : Object.keys(layoutConfig.sections!);

  const sections = layoutConfig.sections!;

  return (
    <div
      data-testid="preview-renderer"
      className="w-full"
      style={{ ...cssVars, backgroundColor: 'var(--pr-bg)' }}
    >
      {order.map((key) => {
        const section = sections[key];
        if (!section || !section.type) return null;
        return (
          <React.Fragment key={key}>
            {renderSection(key, section)}
          </React.Fragment>
        );
      })}
    </div>
  );
}
