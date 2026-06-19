/**
 * PreviewRenderer.test.tsx
 *
 * Tests for the spec-driven Horizon Pro theme emulator.
 * Covers: happy-path ordering, CSS variable injection, category dispatch,
 * fallback resilience for unknown types, and edge cases (null / undefined).
 */

import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { PreviewRenderer, type LayoutConfig, type ThemeSettings } from '../PreviewRenderer';

// ---------------------------------------------------------------------------
// Test fixtures
// ---------------------------------------------------------------------------

const HERO_SECTION = {
  type: 'editorial-hero',
  settings: {
    heading: 'Luxury for Every Day',
    subheading: 'Crafted with intention.',
    button_label_1: 'Shop Now',
    button_label_2: 'Discover More',
  },
};

const COLLECTION_SECTION = {
  type: 'bestsellers-row',
  settings: {
    heading: 'Bestsellers',
    subheading: 'Our most loved pieces.',
  },
};

const EDITORIAL_SECTION = {
  type: 'brand-story',
  settings: {
    heading: 'Our Story',
    text: 'We believe beauty starts with quality.',
    button_label: 'Learn More',
  },
};

const TESTIMONIALS_SECTION = {
  type: 'editorial-testimonials',
  settings: { heading: 'What Our Customers Say' },
  blocks: {
    b1: {
      type: 'testimonial',
      settings: { text: 'Life-changing product!', author: 'Alice W.' },
    },
    b2: {
      type: 'testimonial',
      settings: { text: 'Absolutely stunning.', author: 'Bob K.' },
    },
    b3: {
      type: 'testimonial',
      settings: { text: 'Highly recommend.', author: 'Carol P.' },
    },
  },
  block_order: ['b1', 'b2', 'b3'],
};

const TRUST_SECTION = {
  type: 'editorial-trust-bar',
  settings: {},
  blocks: {
    t1: { type: 'trust', settings: { title: 'Free Shipping', icon: '🚚' } },
    t2: { type: 'trust', settings: { title: 'Easy Returns', icon: '↩️' } },
  },
  block_order: ['t1', 't2'],
};

const NEWSLETTER_SECTION = {
  type: 'editorial-newsletter',
  settings: {
    heading: 'Join the Club',
    subheading: 'Be first for new drops.',
    button_label: 'Subscribe',
  },
};

const MARQUEE_SECTION = {
  type: 'editorial-marquee',
  settings: {},
  blocks: {
    m1: { type: '_announcement', settings: { text: 'Free Shipping over £50' } },
    m2: { type: '_announcement', settings: { text: 'New Arrivals Live' } },
  },
  block_order: ['m1', 'm2'],
};

const UGC_SECTION = {
  type: 'editorial-ugc-strip',
  settings: { heading: 'Tag Us @brand' },
};

const EIGHT_SECTION_LAYOUT: LayoutConfig = {
  sections: {
    s1: HERO_SECTION,
    s2: MARQUEE_SECTION,
    s3: COLLECTION_SECTION,
    s4: EDITORIAL_SECTION,
    s5: UGC_SECTION,
    s6: TESTIMONIALS_SECTION,
    s7: TRUST_SECTION,
    s8: NEWSLETTER_SECTION,
  },
  order: ['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8'],
};

const THEME_SETTINGS: ThemeSettings = {
  colors: {
    brand_primary: '#1A1A2E',
    brand_secondary: '#F0EBE3',
    background: '#FAFAFA',
    text: '#1A1A2E',
    button_background: '#C9A84C',
    button_text: '#FFFFFF',
  },
  typography: {
    heading_font: 'playfair_display_n4',
    body_font: 'inter_n4',
  },
};

// ---------------------------------------------------------------------------
// TEST 1 — Happy Path: all 8 staged sections render in correct DOM order
// ---------------------------------------------------------------------------

describe('TEST 1 – Happy Path: 8 Horizon staged sections render in order', () => {
  it('renders the preview-renderer root', () => {
    render(<PreviewRenderer layoutConfig={EIGHT_SECTION_LAYOUT} />);
    expect(screen.getByTestId('preview-renderer')).toBeDefined();
  });

  it('renders all 8 section containers', () => {
    render(<PreviewRenderer layoutConfig={EIGHT_SECTION_LAYOUT} />);
    const sections = document.querySelectorAll('[data-section-id]');
    expect(sections.length).toBe(8);
  });

  it('preserves exact DOM order from layout.order', () => {
    render(<PreviewRenderer layoutConfig={EIGHT_SECTION_LAYOUT} />);
    const root = screen.getByTestId('preview-renderer');
    const ids = Array.from(root.querySelectorAll('[data-section-id]')).map(
      (el) => el.getAttribute('data-section-id'),
    );
    expect(ids).toEqual(['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8']);
  });

  it('assigns correct data-section-category for hero', () => {
    render(<PreviewRenderer layoutConfig={EIGHT_SECTION_LAYOUT} />);
    const heroEl = document.querySelector('[data-section-id="s1"]');
    expect(heroEl?.getAttribute('data-section-category')).toBe('hero');
  });

  it('assigns correct data-section-category for collection', () => {
    render(<PreviewRenderer layoutConfig={EIGHT_SECTION_LAYOUT} />);
    const el = document.querySelector('[data-section-id="s3"]');
    expect(el?.getAttribute('data-section-category')).toBe('collection');
  });

  it('assigns correct data-section-category for editorial', () => {
    render(<PreviewRenderer layoutConfig={EIGHT_SECTION_LAYOUT} />);
    const el = document.querySelector('[data-section-id="s4"]');
    expect(el?.getAttribute('data-section-category')).toBe('editorial');
  });

  it('renders hero heading text', () => {
    render(<PreviewRenderer layoutConfig={EIGHT_SECTION_LAYOUT} />);
    expect(screen.getByText('Luxury for Every Day')).toBeDefined();
  });

  it('renders collection heading text', () => {
    render(<PreviewRenderer layoutConfig={EIGHT_SECTION_LAYOUT} />);
    expect(screen.getByText('Bestsellers')).toBeDefined();
  });

  it('renders editorial heading text', () => {
    render(<PreviewRenderer layoutConfig={EIGHT_SECTION_LAYOUT} />);
    expect(screen.getByText('Our Story')).toBeDefined();
  });

  it('renders testimonials heading text', () => {
    render(<PreviewRenderer layoutConfig={EIGHT_SECTION_LAYOUT} />);
    expect(screen.getByText('What Our Customers Say')).toBeDefined();
  });

  it('renders newsletter heading text', () => {
    render(<PreviewRenderer layoutConfig={EIGHT_SECTION_LAYOUT} />);
    expect(screen.getByText('Join the Club')).toBeDefined();
  });
});

// ---------------------------------------------------------------------------
// TEST 2 — Color / Font Injection via CSS custom properties
// ---------------------------------------------------------------------------

describe('TEST 2 – Color & Font Injection: CSS variables on root', () => {
  it('applies --pr-primary from themeSettings.colors.brand_primary', () => {
    render(
      <PreviewRenderer
        layoutConfig={EIGHT_SECTION_LAYOUT}
        themeSettings={THEME_SETTINGS}
      />,
    );
    const root = screen.getByTestId('preview-renderer') as HTMLElement;
    const style = root.style.getPropertyValue('--pr-primary');
    expect(style).toBe('#1A1A2E');
  });

  it('applies --pr-secondary from brand_secondary', () => {
    render(
      <PreviewRenderer
        layoutConfig={EIGHT_SECTION_LAYOUT}
        themeSettings={THEME_SETTINGS}
      />,
    );
    const root = screen.getByTestId('preview-renderer') as HTMLElement;
    expect(root.style.getPropertyValue('--pr-secondary')).toBe('#F0EBE3');
  });

  it('applies --pr-bg from background', () => {
    render(
      <PreviewRenderer
        layoutConfig={EIGHT_SECTION_LAYOUT}
        themeSettings={THEME_SETTINGS}
      />,
    );
    const root = screen.getByTestId('preview-renderer') as HTMLElement;
    expect(root.style.getPropertyValue('--pr-bg')).toBe('#FAFAFA');
  });

  it('applies --pr-btn-bg from button_background', () => {
    render(
      <PreviewRenderer
        layoutConfig={EIGHT_SECTION_LAYOUT}
        themeSettings={THEME_SETTINGS}
      />,
    );
    const root = screen.getByTestId('preview-renderer') as HTMLElement;
    expect(root.style.getPropertyValue('--pr-btn-bg')).toBe('#C9A84C');
  });

  it('applies --pr-btn-text from button_text', () => {
    render(
      <PreviewRenderer
        layoutConfig={EIGHT_SECTION_LAYOUT}
        themeSettings={THEME_SETTINGS}
      />,
    );
    const root = screen.getByTestId('preview-renderer') as HTMLElement;
    expect(root.style.getPropertyValue('--pr-btn-text')).toBe('#FFFFFF');
  });

  it('converts heading_font handle to CSS font-family string for --pr-font-heading', () => {
    render(
      <PreviewRenderer
        layoutConfig={EIGHT_SECTION_LAYOUT}
        themeSettings={THEME_SETTINGS}
      />,
    );
    const root = screen.getByTestId('preview-renderer') as HTMLElement;
    const val = root.style.getPropertyValue('--pr-font-heading');
    // playfair_display_n4 → 'Playfair Display', serif
    expect(val).toContain('Playfair Display');
  });

  it('converts body_font handle for --pr-font-body', () => {
    render(
      <PreviewRenderer
        layoutConfig={EIGHT_SECTION_LAYOUT}
        themeSettings={THEME_SETTINGS}
      />,
    );
    const root = screen.getByTestId('preview-renderer') as HTMLElement;
    const val = root.style.getPropertyValue('--pr-font-body');
    expect(val).toContain('Inter');
  });

  it('falls back to default colors when themeSettings is omitted', () => {
    render(<PreviewRenderer layoutConfig={EIGHT_SECTION_LAYOUT} />);
    const root = screen.getByTestId('preview-renderer') as HTMLElement;
    expect(root.style.getPropertyValue('--pr-primary')).toBe('#111827');
    expect(root.style.getPropertyValue('--pr-bg')).toBe('#FFFFFF');
  });

  it('falls back to default fonts when typography is omitted', () => {
    render(
      <PreviewRenderer
        layoutConfig={EIGHT_SECTION_LAYOUT}
        themeSettings={{ colors: THEME_SETTINGS.colors }}
      />,
    );
    const root = screen.getByTestId('preview-renderer') as HTMLElement;
    expect(root.style.getPropertyValue('--pr-font-heading')).toBe('inherit');
  });
});

// ---------------------------------------------------------------------------
// TEST 3 — Category dispatch: each Horizon category renders correctly
// ---------------------------------------------------------------------------

describe('TEST 3 – Category Dispatch: every supported Horizon category', () => {
  function makeLayout(type: string, settings: Record<string, unknown> = {}): LayoutConfig {
    return { sections: { sec: { type, settings } }, order: ['sec'] };
  }

  const categories: Array<[string, string]> = [
    ['hero', 'editorial-hero'],
    ['collection', 'bestsellers-row'],
    ['editorial', 'brand-story'],
    ['testimonials', 'editorial-testimonials'],
    ['trust', 'editorial-trust-bar'],
    ['newsletter', 'editorial-newsletter'],
    ['marquee', 'editorial-marquee'],
    ['ugc', 'editorial-ugc-strip'],
    ['faq', 'faq-v2'],
    ['video', 'editorial-video'],
    ['blog', 'featured-blog-posts'],
    ['stats', 'product-stats'],
    ['comparison', 'brand-comparison'],
    ['countdown', 'urgency-countdown'],
    ['promo', 'editorial-promo-banner'],
    ['tabs', 'product-tabs'],
    ['divider', 'wave-divider-down'],
  ];

  categories.forEach(([category, type]) => {
    it(`renders category "${category}" for type "${type}" without crashing`, () => {
      render(<PreviewRenderer layoutConfig={makeLayout(type)} />);
      const el = document.querySelector('[data-section-category]');
      expect(el?.getAttribute('data-section-category')).toBe(category);
    });
  });
});

// ---------------------------------------------------------------------------
// TEST 4 — Fallback Resilience: unknown section types
// ---------------------------------------------------------------------------

describe('TEST 4 – Fallback Resilience: unknown or malformed section types', () => {
  it('renders fallback placeholder for a completely unknown type', () => {
    const layout: LayoutConfig = {
      sections: { sec: { type: 'custom-hacks-section', settings: {} } },
      order: ['sec'],
    };
    render(<PreviewRenderer layoutConfig={layout} />);
    expect(screen.getByText('custom-hacks-section')).toBeDefined();
    expect(screen.getByText('Section ready to publish')).toBeDefined();
  });

  it('renders valid sections alongside unknown ones without crashing', () => {
    const layout: LayoutConfig = {
      sections: {
        good: { type: 'editorial-hero', settings: { heading: 'Valid Hero' } },
        bad: { type: 'mystery-section-xyz', settings: {} },
      },
      order: ['good', 'bad'],
    };
    render(<PreviewRenderer layoutConfig={layout} />);
    expect(screen.getByText('Valid Hero')).toBeDefined();
    expect(screen.getByText('mystery-section-xyz')).toBeDefined();
  });

  it('shows the raw type string inside the fallback placeholder', () => {
    const layout: LayoutConfig = {
      sections: { s: { type: 'neeloos-exclusive-v9', settings: {} } },
      order: ['s'],
    };
    render(<PreviewRenderer layoutConfig={layout} />);
    expect(screen.getByText('neeloos-exclusive-v9')).toBeDefined();
  });

  it('skips sections whose type is an empty string', () => {
    const layout: LayoutConfig = {
      sections: {
        empty: { type: '', settings: {} },
        valid: { type: 'editorial-hero', settings: { heading: 'Hello' } },
      },
      order: ['empty', 'valid'],
    };
    render(<PreviewRenderer layoutConfig={layout} />);
    // Only the valid section should render
    const sectionEls = document.querySelectorAll('[data-section-id]');
    expect(sectionEls.length).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// TEST 5 — Edge Cases: null / undefined / empty inputs
// ---------------------------------------------------------------------------

describe('TEST 5 – Edge Cases: null / undefined / empty inputs', () => {
  it('renders an empty state when layoutConfig is null', () => {
    render(<PreviewRenderer layoutConfig={null} />);
    expect(screen.getByTestId('preview-renderer')).toBeDefined();
    expect(screen.getByText('No layout sections to preview yet.')).toBeDefined();
  });

  it('renders an empty state when layoutConfig is undefined', () => {
    render(<PreviewRenderer />);
    expect(screen.getByTestId('preview-renderer')).toBeDefined();
    expect(screen.getByText('No layout sections to preview yet.')).toBeDefined();
  });

  it('renders an empty state for an object without sections', () => {
    render(<PreviewRenderer layoutConfig={{}} />);
    expect(screen.getByText('No layout sections to preview yet.')).toBeDefined();
  });

  it('renders an empty state when sections is an empty object', () => {
    render(<PreviewRenderer layoutConfig={{ sections: {}, order: [] }} />);
    // Empty but renders the root without crashing
    expect(screen.getByTestId('preview-renderer')).toBeDefined();
  });

  it('does not crash when themeSettings is null', () => {
    render(<PreviewRenderer layoutConfig={EIGHT_SECTION_LAYOUT} themeSettings={null} />);
    expect(screen.getByTestId('preview-renderer')).toBeDefined();
  });

  it('does not crash when themeSettings.colors is partially defined', () => {
    const partial: ThemeSettings = { colors: { brand_primary: '#FF0000' } };
    render(<PreviewRenderer layoutConfig={EIGHT_SECTION_LAYOUT} themeSettings={partial} />);
    const root = screen.getByTestId('preview-renderer') as HTMLElement;
    expect(root.style.getPropertyValue('--pr-primary')).toBe('#FF0000');
    // Unspecified should use defaults
    expect(root.style.getPropertyValue('--pr-bg')).toBe('#FFFFFF');
  });

  it('does not crash when order references a key not in sections', () => {
    const layout: LayoutConfig = {
      sections: { s1: { type: 'editorial-hero', settings: { heading: 'Hi' } } },
      order: ['s1', 'missing_key'],
    };
    render(<PreviewRenderer layoutConfig={layout} />);
    expect(screen.getByText('Hi')).toBeDefined();
  });

  it('derives order from Object.keys(sections) when order is absent', () => {
    const layout: LayoutConfig = {
      sections: {
        hero: { type: 'editorial-hero', settings: { heading: 'Auto-ordered Hero' } },
      },
    };
    render(<PreviewRenderer layoutConfig={layout} />);
    expect(screen.getByText('Auto-ordered Hero')).toBeDefined();
  });
});

// ---------------------------------------------------------------------------
// TEST 6 — Section-specific content rendering
// ---------------------------------------------------------------------------

describe('TEST 6 – Section-specific content: blocks and settings extraction', () => {
  it('renders testimonial block quotes', () => {
    const layout: LayoutConfig = {
      sections: { t: TESTIMONIALS_SECTION },
      order: ['t'],
    };
    render(<PreviewRenderer layoutConfig={layout} />);
    // The quote characters are HTML entities rendered as separate text nodes,
    // so we match with a partial regex on the paragraph content.
    expect(screen.getByText(/Life-changing product!/)).toBeDefined();
  });

  it('renders testimonial block author names', () => {
    const layout: LayoutConfig = {
      sections: { t: TESTIMONIALS_SECTION },
      order: ['t'],
    };
    render(<PreviewRenderer layoutConfig={layout} />);
    expect(screen.getByText('— Alice W.')).toBeDefined();
  });

  it('renders trust section default points when no blocks', () => {
    const layout: LayoutConfig = {
      sections: { t: { type: 'editorial-trust-bar', settings: {} } },
      order: ['t'],
    };
    render(<PreviewRenderer layoutConfig={layout} />);
    expect(screen.getByText('Free Shipping')).toBeDefined();
  });

  it('renders newsletter subscribe CTA button', () => {
    const layout: LayoutConfig = {
      sections: { n: NEWSLETTER_SECTION },
      order: ['n'],
    };
    render(<PreviewRenderer layoutConfig={layout} />);
    expect(screen.getByText('Subscribe')).toBeDefined();
  });

  it('renders hero primary CTA button', () => {
    const layout: LayoutConfig = {
      sections: { h: HERO_SECTION },
      order: ['h'],
    };
    render(<PreviewRenderer layoutConfig={layout} />);
    expect(screen.getByText('Shop Now')).toBeDefined();
  });

  it('renders 4 mock product cards for a collection section', () => {
    const layout: LayoutConfig = {
      sections: { c: COLLECTION_SECTION },
      order: ['c'],
    };
    render(<PreviewRenderer layoutConfig={layout} />);
    // 4 price tags indicate 4 product cards
    const prices = screen.getAllByText('$49.00');
    expect(prices.length).toBe(4);
  });

  it('renders FAQ default items when no blocks', () => {
    const layout: LayoutConfig = {
      sections: { f: { type: 'faq-v2', settings: {} } },
      order: ['f'],
    };
    render(<PreviewRenderer layoutConfig={layout} />);
    expect(screen.getByText('What is your return policy?')).toBeDefined();
  });

  it('renders countdown timer values', () => {
    const layout: LayoutConfig = {
      sections: { cd: { type: 'urgency-countdown', settings: { heading: 'Sale Ends In' } } },
      order: ['cd'],
    };
    render(<PreviewRenderer layoutConfig={layout} />);
    expect(screen.getByText('Sale Ends In')).toBeDefined();
    expect(screen.getByText('12')).toBeDefined();
  });
});
