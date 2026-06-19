export const BOILERPLATE_THEME_SECTIONS = [
  {
    key: "sections/header.liquid",
    value: `<header
  class="ai-header"
  style="border-bottom:{% if section.settings.show_line_separator %}1px solid #e5e7eb{% else %}none{% endif %};padding:1rem 1.5rem;background:#fff;"
>
  <div style="max-width:75rem;margin:0 auto;display:flex;align-items:center;justify-content:space-between;gap:1.5rem;flex-wrap:wrap;">
    <a href="{{ routes.root_url }}" style="font-size:1.25rem;font-weight:700;color:#111827;text-decoration:none;">
      {{ shop.name }}
    </a>
    {%- assign menu_handle = section.settings.menu | default: 'main-menu' -%}
    {%- if linklists[menu_handle].links.size > 0 -%}
      <nav aria-label="Main">
        <ul style="display:flex;gap:1.25rem;list-style:none;margin:0;padding:0;flex-wrap:wrap;">
          {%- for link in linklists[menu_handle].links -%}
            <li>
              <a href="{{ link.url }}" style="color:#374151;text-decoration:none;font-weight:500;">{{ link.title }}</a>
            </li>
          {%- endfor -%}
        </ul>
      </nav>
    {%- endif -%}
  </div>
</header>

{% schema %}
{
  "name": "Header",
  "class": "section-header",
  "settings": [
    {
      "type": "select",
      "id": "logo_position",
      "label": "Logo position",
      "options": [
        { "value": "middle-left", "label": "Middle left" },
        { "value": "top-left", "label": "Top left" },
        { "value": "top-center", "label": "Top center" }
      ],
      "default": "middle-left"
    },
    {
      "type": "link_list",
      "id": "menu",
      "label": "Menu",
      "default": "main-menu"
    },
    {
      "type": "checkbox",
      "id": "show_line_separator",
      "label": "Show line separator",
      "default": true
    },
    {
      "type": "select",
      "id": "sticky_header_type",
      "label": "Sticky header",
      "options": [
        { "value": "none", "label": "None" },
        { "value": "on-scroll-up", "label": "On scroll up" },
        { "value": "always", "label": "Always" }
      ],
      "default": "on-scroll-up"
    }
  ]
}
{% endschema %}
`,
  },
  {
    key: "sections/footer.liquid",
    value: `<footer class="ai-footer" style="margin-top:3rem;padding:2.5rem 1.5rem;background:#111827;color:#f9fafb;">
  <div style="max-width:75rem;margin:0 auto;display:grid;gap:2rem;">
    {%- if section.settings.newsletter_enable -%}
      <div>
        <h2 style="margin:0 0 0.75rem;font-size:1.25rem;">{{ section.settings.newsletter_heading }}</h2>
        {% form 'customer' %}
          <div style="display:flex;gap:0.5rem;flex-wrap:wrap;">
            <input type="email" name="contact[email]" placeholder="Email" required style="flex:1;min-width:12rem;padding:0.625rem 0.875rem;border-radius:0.375rem;border:1px solid #374151;background:#1f2937;color:#fff;">
            <button type="submit" style="padding:0.625rem 1.25rem;border:none;border-radius:0.375rem;background:#fff;color:#111827;font-weight:600;cursor:pointer;">Subscribe</button>
          </div>
        {% endform %}
      </div>
    {%- endif -%}
    {%- if section.settings.show_payment_icons -%}
      <div style="display:flex;gap:0.5rem;flex-wrap:wrap;opacity:0.85;">
        {%- for type in shop.enabled_payment_types -%}
          {{ type | payment_type_svg_tag }}
        {%- endfor -%}
      </div>
    {%- endif -%}
    <p style="margin:0;font-size:0.875rem;opacity:0.75;">&copy; {{ 'now' | date: '%Y' }} {{ shop.name }}</p>
  </div>
</footer>

{% schema %}
{
  "name": "Footer",
  "class": "section-footer",
  "settings": [
    {
      "type": "checkbox",
      "id": "newsletter_enable",
      "label": "Show newsletter signup",
      "default": true
    },
    {
      "type": "text",
      "id": "newsletter_heading",
      "label": "Newsletter heading",
      "default": "Subscribe to our emails"
    },
    {
      "type": "checkbox",
      "id": "show_payment_icons",
      "label": "Show payment icons",
      "default": true
    }
  ]
}
{% endschema %}
`,
  },
  {
    key: "sections/image-banner.liquid",
    value: `<section class="ai-image-banner" style="padding:4rem 1.5rem;text-align:center;background:#1e293b;color:#fff;">
  <div style="max-width:48rem;margin:0 auto;">
    {%- for block in section.blocks -%}
      {%- case block.type -%}
        {%- when 'heading' -%}
          <h1 style="font-size:clamp(2rem,5vw,3rem);margin:0 0 1rem;line-height:1.1;">{{ block.settings.heading }}</h1>
        {%- when 'text' -%}
          <p style="font-size:1.125rem;margin:0 0 1.5rem;opacity:0.92;line-height:1.6;">{{ block.settings.text }}</p>
        {%- when 'buttons' -%}
          <div style="display:flex;gap:0.75rem;justify-content:center;flex-wrap:wrap;">
            {%- if block.settings.button_label_1 != blank -%}
              <a href="{{ block.settings.button_link_1 | default: routes.all_products_collection_url }}" style="padding:0.75rem 1.5rem;background:#fff;color:#1e293b;border-radius:9999px;text-decoration:none;font-weight:600;">{{ block.settings.button_label_1 }}</a>
            {%- endif -%}
            {%- if block.settings.button_label_2 != blank -%}
              <a href="{{ block.settings.button_link_2 }}" style="padding:0.75rem 1.5rem;border:1px solid #fff;color:#fff;border-radius:9999px;text-decoration:none;font-weight:600;">{{ block.settings.button_label_2 }}</a>
            {%- endif -%}
          </div>
      {%- endcase -%}
    {%- endfor -%}
  </div>
</section>

{% schema %}
{
  "name": "Image banner",
  "tag": "section",
  "class": "section",
  "settings": [
    {
      "type": "range",
      "id": "image_overlay_opacity",
      "min": 0,
      "max": 100,
      "step": 10,
      "unit": "%",
      "label": "Overlay opacity",
      "default": 40
    },
    {
      "type": "select",
      "id": "image_height",
      "label": "Banner height",
      "options": [
        { "value": "small", "label": "Small" },
        { "value": "medium", "label": "Medium" },
        { "value": "large", "label": "Large" }
      ],
      "default": "large"
    }
  ],
  "blocks": [
    {
      "type": "heading",
      "name": "Heading",
      "limit": 1,
      "settings": [
        {
          "type": "inline_richtext",
          "id": "heading",
          "label": "Heading",
          "default": "Welcome to our store"
        },
        {
          "type": "select",
          "id": "heading_size",
          "label": "Heading size",
          "options": [
            { "value": "h1", "label": "H1" },
            { "value": "h0", "label": "H0" }
          ],
          "default": "h0"
        }
      ]
    },
    {
      "type": "text",
      "name": "Text",
      "limit": 1,
      "settings": [
        {
          "type": "inline_richtext",
          "id": "text",
          "label": "Text",
          "default": "Share your brand story with customers."
        }
      ]
    },
    {
      "type": "buttons",
      "name": "Buttons",
      "limit": 1,
      "settings": [
        { "type": "text", "id": "button_label_1", "label": "Button 1 label", "default": "Shop now" },
        { "type": "url", "id": "button_link_1", "label": "Button 1 link" },
        { "type": "text", "id": "button_label_2", "label": "Button 2 label", "default": "Learn more" },
        { "type": "url", "id": "button_link_2", "label": "Button 2 link" }
      ]
    }
  ],
  "presets": [
    {
      "name": "Image banner",
      "blocks": [
        { "type": "heading" },
        { "type": "text" },
        { "type": "buttons" }
      ]
    }
  ]
}
{% endschema %}
`,
  },
  {
    key: "sections/featured-collection.liquid",
    value: `{%- liquid
  assign featured_collection = collections[section.settings.collection]
  assign products_limit = section.settings.products_to_show | default: 4
-%}

<section class="ai-featured-collection" style="padding:3rem 1.5rem;background:#f8fafc;">
  <div style="max-width:72rem;margin:0 auto;">
    {%- if section.settings.title != blank -%}
      <h2 style="text-align:center;margin:0 0 2rem;font-size:clamp(1.5rem,4vw,2rem);">{{ section.settings.title }}</h2>
    {%- endif -%}

    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:1rem;">
      {%- if featured_collection != blank and featured_collection.products_count > 0 -%}
        {%- for product in featured_collection.products limit: products_limit -%}
          <article style="border:1px solid #e5e7eb;border-radius:1rem;overflow:hidden;background:#fff;">
            <a href="{{ product.url }}" style="color:inherit;text-decoration:none;">
              {%- if product.featured_image -%}
                <img
                  src="{{ product.featured_image | image_url: width: 600 }}"
                  alt="{{ product.featured_image.alt | default: product.title | escape }}"
                  width="600"
                  height="750"
                  loading="lazy"
                  style="width:100%;aspect-ratio:4/5;object-fit:cover;display:block;"
                >
              {%- else -%}
                <div style="width:100%;aspect-ratio:4/5;background:#e5e7eb;"></div>
              {%- endif -%}
              <div style="padding:1rem;">
                <h3 style="font-size:0.95rem;margin:0 0 0.5rem;">{{ product.title }}</h3>
                <p style="margin:0;font-weight:600;">{{ product.price | money }}</p>
              </div>
            </a>
          </article>
        {%- endfor -%}
      {%- else -%}
        {%- for i in (1..products_limit) -%}
          <article style="border:1px solid #e5e7eb;border-radius:1rem;overflow:hidden;background:#fff;">
            <div style="width:100%;aspect-ratio:4/5;background:linear-gradient(135deg,#e2e8f0,#cbd5e1);"></div>
            <div style="padding:1rem;">
              <h3 style="font-size:0.95rem;margin:0 0 0.5rem;">Featured product {{ i }}</h3>
              <p style="margin:0;font-weight:600;">{{ 1999 | money }}</p>
            </div>
          </article>
        {%- endfor -%}
      {%- endif -%}
    </div>
  </div>
</section>

{% schema %}
{
  "name": "Featured collection",
  "tag": "section",
  "class": "section",
  "settings": [
    { "type": "text", "id": "title", "label": "Heading", "default": "Featured products" },
    { "type": "collection", "id": "collection", "label": "Collection" },
    {
      "type": "range",
      "id": "products_to_show",
      "min": 2,
      "max": 12,
      "step": 1,
      "label": "Products to show",
      "default": 4
    },
    {
      "type": "range",
      "id": "columns_desktop",
      "min": 2,
      "max": 4,
      "step": 1,
      "label": "Columns on desktop",
      "default": 4
    },
    {
      "type": "select",
      "id": "columns_mobile",
      "label": "Columns on mobile",
      "options": [
        { "value": "1", "label": "1" },
        { "value": "2", "label": "2" }
      ],
      "default": "2"
    }
  ],
  "presets": [{ "name": "Featured collection" }]
}
{% endschema %}
`,
  },
  {
    key: "sections/rich-text.liquid",
    value: `<section class="ai-rich-text" style="padding:3rem 1.5rem;">
  <div style="max-width:42rem;margin:0 auto;text-align:center;">
    {%- for block in section.blocks -%}
      {%- case block.type -%}
        {%- when 'heading' -%}
          <h2 style="font-size:clamp(1.5rem,4vw,2rem);margin:0 0 1rem;line-height:1.2;">{{ block.settings.heading }}</h2>
        {%- when 'text' -%}
          <div style="font-size:1.05rem;line-height:1.7;color:#475569;">{{ block.settings.text }}</div>
      {%- endcase -%}
    {%- endfor -%}
  </div>
</section>

{% schema %}
{
  "name": "Rich text",
  "tag": "section",
  "class": "section",
  "settings": [
  ],
  "blocks": [
    {
      "type": "heading",
      "name": "Heading",
      "limit": 1,
      "settings": [
        {
          "type": "inline_richtext",
          "id": "heading",
          "label": "Heading",
          "default": "Talk about your brand"
        },
        {
          "type": "select",
          "id": "heading_size",
          "label": "Heading size",
          "options": [
            { "value": "h1", "label": "H1" },
            { "value": "h2", "label": "H2" }
          ],
          "default": "h1"
        }
      ]
    },
    {
      "type": "text",
      "name": "Text",
      "limit": 1,
      "settings": [
        {
          "type": "richtext",
          "id": "text",
          "label": "Text",
          "default": "<p>Share information about your brand with your customers.</p>"
        }
      ]
    }
  ],
  "presets": [
    {
      "name": "Rich text",
      "blocks": [
        { "type": "heading" },
        { "type": "text" }
      ]
    }
  ]
}
{% endschema %}
`,
  },
] as const;

export const PUBLISHABLE_SECTION_TYPES = new Set([
  "image-banner",
  "featured-collection",
  "rich-text",
]);

export const AI_PREVIEW_THEME_NAME = "AI-Generated Draft Preview";

export const FORGE_AI_DRAFT_THEME_NAME = "Forge AI Draft";

export const PREVIEW_THEME_LAYOUT_ASSETS = [
  {
    key: "layout/theme.liquid",
    value: `<!doctype html>
<html lang="{{ request.locale.iso_code }}">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <title>{{ page_title }}</title>
    {{ content_for_header }}
  </head>
  <body>
    {% sections 'header-group' %}
    <main id="MainContent" role="main">
      {{ content_for_layout }}
    </main>
    {% sections 'footer-group' %}
  </body>
</html>
`,
  },
  {
    key: "config/settings_schema.json",
    value: "[]",
  },
] as const;

export const PREVIEW_THEME_BOOTSTRAP_ASSETS = [
  ...PREVIEW_THEME_LAYOUT_ASSETS,
  ...BOILERPLATE_THEME_SECTIONS,
] as const;
