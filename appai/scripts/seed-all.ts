import "dotenv/config";

import { Pinecone, type IntegratedRecord, type RecordMetadata } from "@pinecone-database/pinecone";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";

interface SeedComponent {
  name: string;
  type: string;
  text: string;
  code: string;
}

interface ComponentRecordMetadata extends RecordMetadata {
  component_id: number;
  name: string;
  type: string;
  text: string;
}

type PineconeComponentRecord = IntegratedRecord<ComponentRecordMetadata> & {
  _id: string;
};

const PINECONE_INDEX_NAME = process.env.PINECONE_INDEX_NAME?.trim() || "theme-ai";
const SEED_AUTHOR = "seed-all";

const SEED_COMPONENTS: SeedComponent[] = [
  {
    name: "Luxury Hero Banner",
    type: "banner",
    text: "Premium dark mode full-width hero banner with dynamic overlay, title settings, and CTA buttons",
    code: `{% comment %} Luxury Hero Banner {% endcomment %}
<section
  class="luxury-hero color-{{ section.settings.color_scheme }}"
  style="--hero-overlay: {{ section.settings.overlay_opacity | divided_by: 100.0 }};"
>
  <div class="luxury-hero__media">
    {% if section.settings.image != blank %}
      {{
        section.settings.image
        | image_url: width: 2400
        | image_tag:
          class: 'luxury-hero__image',
          loading: 'eager',
          sizes: '100vw',
          widths: '750, 1100, 1500, 2000, 2400',
          alt: section.settings.image.alt | default: section.settings.heading
      }}
    {% else %}
      {{ 'lifestyle-2' | placeholder_svg_tag: 'luxury-hero__placeholder' }}
    {% endif %}
    <div class="luxury-hero__overlay"></div>
  </div>

  <div class="luxury-hero__content page-width">
    {% if section.settings.eyebrow != blank %}
      <p class="luxury-hero__eyebrow">{{ section.settings.eyebrow | escape }}</p>
    {% endif %}

    {% if section.settings.heading != blank %}
      <h1 class="luxury-hero__heading">{{ section.settings.heading | escape }}</h1>
    {% endif %}

    {% if section.settings.subheading != blank %}
      <p class="luxury-hero__subheading">{{ section.settings.subheading | escape }}</p>
    {% endif %}

    <div class="luxury-hero__actions">
      {% if section.settings.button_label != blank %}
        <a
          class="luxury-hero__button luxury-hero__button--primary"
          href="{{ section.settings.button_link | default: '#' }}"
        >
          {{ section.settings.button_label | escape }}
        </a>
      {% endif %}

      {% if section.settings.secondary_button_label != blank %}
        <a
          class="luxury-hero__button luxury-hero__button--secondary"
          href="{{ section.settings.secondary_button_link | default: '#' }}"
        >
          {{ section.settings.secondary_button_label | escape }}
        </a>
      {% endif %}
    </div>
  </div>
</section>

<style>
  .luxury-hero {
    position: relative;
    min-height: clamp(28rem, 70vh, 42rem);
    display: grid;
    place-items: center;
    overflow: hidden;
    background: #0b0b0f;
    color: #f7f7f8;
  }

  .luxury-hero__media,
  .luxury-hero__image,
  .luxury-hero__placeholder {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  .luxury-hero__overlay {
    position: absolute;
    inset: 0;
    background: linear-gradient(180deg, rgba(0, 0, 0, 0.15), rgba(0, 0, 0, var(--hero-overlay, 0.55)));
  }

  .luxury-hero__content {
    position: relative;
    z-index: 1;
    text-align: center;
    padding: 4rem 1.5rem;
    max-width: 52rem;
  }

  .luxury-hero__eyebrow {
    letter-spacing: 0.18em;
    text-transform: uppercase;
    font-size: 0.75rem;
    margin-bottom: 1rem;
    opacity: 0.8;
  }

  .luxury-hero__heading {
    font-size: clamp(2.5rem, 6vw, 4.5rem);
    line-height: 1.05;
    margin: 0 0 1rem;
  }

  .luxury-hero__subheading {
    font-size: 1.125rem;
    line-height: 1.6;
    margin: 0 auto 2rem;
    max-width: 38rem;
    opacity: 0.9;
  }

  .luxury-hero__actions {
    display: flex;
    flex-wrap: wrap;
    gap: 1rem;
    justify-content: center;
  }

  .luxury-hero__button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 11rem;
    padding: 0.95rem 1.5rem;
    border-radius: 999px;
    text-decoration: none;
    font-weight: 600;
    transition: transform 0.2s ease, opacity 0.2s ease;
  }

  .luxury-hero__button:hover {
    transform: translateY(-1px);
  }

  .luxury-hero__button--primary {
    background: #f7f7f8;
    color: #111118;
  }

  .luxury-hero__button--secondary {
    border: 1px solid rgba(255, 255, 255, 0.35);
    color: #f7f7f8;
    background: transparent;
  }
</style>

{% schema %}
{
  "name": "Luxury Hero Banner",
  "tag": "section",
  "class": "section-luxury-hero",
  "settings": [
    {
      "type": "image_picker",
      "id": "image",
      "label": "Background image"
    },
    {
      "type": "range",
      "id": "overlay_opacity",
      "label": "Overlay opacity",
      "min": 0,
      "max": 90,
      "step": 5,
      "default": 45,
      "unit": "%"
    },
    {
      "type": "text",
      "id": "eyebrow",
      "label": "Eyebrow",
      "default": "New Collection"
    },
    {
      "type": "text",
      "id": "heading",
      "label": "Heading",
      "default": "Crafted for the modern luxury buyer"
    },
    {
      "type": "textarea",
      "id": "subheading",
      "label": "Subheading",
      "default": "Elevate your storefront with a cinematic hero experience and conversion-focused calls to action."
    },
    {
      "type": "text",
      "id": "button_label",
      "label": "Primary button label",
      "default": "Shop the collection"
    },
    {
      "type": "url",
      "id": "button_link",
      "label": "Primary button link"
    },
    {
      "type": "text",
      "id": "secondary_button_label",
      "label": "Secondary button label",
      "default": "Explore lookbook"
    },
    {
      "type": "url",
      "id": "secondary_button_link",
      "label": "Secondary button link"
    },
    {
      "type": "color_scheme",
      "id": "color_scheme",
      "label": "Color scheme",
      "default": "scheme-1"
    }
  ],
  "presets": [
    {
      "name": "Luxury Hero Banner"
    }
  ]
}
{% endschema %}`,
  },
  {
    name: "Minimal Product Grid",
    type: "product_grid",
    text: "Clean grids layout to loop through featured collections, featuring product badges, card hover effects, and Polaris styling alignment",
    code: `{% comment %} Minimal Product Grid {% endcomment %}
{% assign collection = collections[section.settings.collection] %}
{% assign products_to_show = section.settings.products_to_show | default: 8 %}

<section class="minimal-grid page-width">
  {% if section.settings.heading != blank %}
    <div class="minimal-grid__header">
      <h2 class="minimal-grid__heading">{{ section.settings.heading | escape }}</h2>
      {% if section.settings.description != blank %}
        <p class="minimal-grid__description">{{ section.settings.description | escape }}</p>
      {% endif %}
    </div>
  {% endif %}

  {% if collection != blank and collection.products_count > 0 %}
    <ul class="minimal-grid__list" role="list">
      {% for product in collection.products limit: products_to_show %}
        <li class="minimal-grid__item">
          <article class="minimal-grid__card">
            <a href="{{ product.url }}" class="minimal-grid__media">
              {% if product.featured_image %}
                {{
                  product.featured_image
                  | image_url: width: 900
                  | image_tag:
                    loading: 'lazy',
                    class: 'minimal-grid__image',
                    widths: '300, 450, 600, 900',
                    sizes: '(min-width: 990px) 25vw, (min-width: 750px) 33vw, 50vw',
                    alt: product.featured_image.alt | default: product.title
                }}
              {% else %}
                {{ 'product-1' | placeholder_svg_tag: 'minimal-grid__placeholder' }}
              {% endif %}

              {% if product.compare_at_price > product.price %}
                <span class="minimal-grid__badge minimal-grid__badge--sale">Sale</span>
              {% elsif product.available == false %}
                <span class="minimal-grid__badge minimal-grid__badge--sold-out">Sold out</span>
              {% elsif section.settings.show_new_badge %}
                <span class="minimal-grid__badge minimal-grid__badge--new">New</span>
              {% endif %}
            </a>

            <div class="minimal-grid__content">
              <h3 class="minimal-grid__title">
                <a href="{{ product.url }}">{{ product.title | escape }}</a>
              </h3>

              <div class="minimal-grid__price">
                {% if product.compare_at_price > product.price %}
                  <span class="minimal-grid__price--sale">{{ product.price | money }}</span>
                  <s class="minimal-grid__price--compare">{{ product.compare_at_price | money }}</s>
                {% else %}
                  <span>{{ product.price | money }}</span>
                {% endif %}
              </div>

              {% if section.settings.show_vendor and product.vendor != blank %}
                <p class="minimal-grid__vendor">{{ product.vendor | escape }}</p>
              {% endif %}
            </div>
          </article>
        </li>
      {% endfor %}
    </ul>
  {% else %}
    <p class="minimal-grid__empty">{{ section.settings.empty_state | default: 'Select a collection to display products.' }}</p>
  {% endif %}
</section>

<style>
  .minimal-grid__header {
    margin-bottom: 2rem;
    text-align: center;
  }

  .minimal-grid__heading {
    margin: 0 0 0.5rem;
    font-size: clamp(1.75rem, 3vw, 2.25rem);
  }

  .minimal-grid__description {
    margin: 0;
    color: rgba(17, 17, 24, 0.72);
  }

  .minimal-grid__list {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 1.25rem;
    list-style: none;
    padding: 0;
    margin: 0;
  }

  @media screen and (min-width: 750px) {
    .minimal-grid__list {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
  }

  @media screen and (min-width: 990px) {
    .minimal-grid__list {
      grid-template-columns: repeat(4, minmax(0, 1fr));
    }
  }

  .minimal-grid__card {
    height: 100%;
    border: 1px solid rgba(17, 17, 24, 0.08);
    border-radius: 1rem;
    overflow: hidden;
    background: #fff;
    transition: transform 0.2s ease, box-shadow 0.2s ease;
  }

  .minimal-grid__card:hover {
    transform: translateY(-2px);
    box-shadow: 0 12px 30px rgba(17, 17, 24, 0.08);
  }

  .minimal-grid__media {
    position: relative;
    display: block;
    aspect-ratio: 4 / 5;
    overflow: hidden;
  }

  .minimal-grid__image,
  .minimal-grid__placeholder {
    width: 100%;
    height: 100%;
    object-fit: cover;
    transition: transform 0.35s ease;
  }

  .minimal-grid__card:hover .minimal-grid__image {
    transform: scale(1.04);
  }

  .minimal-grid__badge {
    position: absolute;
    top: 0.75rem;
    left: 0.75rem;
    padding: 0.25rem 0.6rem;
    border-radius: 999px;
    font-size: 0.75rem;
    font-weight: 600;
    background: #111118;
    color: #fff;
  }

  .minimal-grid__badge--sale {
    background: #b42318;
  }

  .minimal-grid__content {
    padding: 1rem;
  }

  .minimal-grid__title {
    margin: 0 0 0.5rem;
    font-size: 1rem;
  }

  .minimal-grid__title a {
    color: inherit;
    text-decoration: none;
  }

  .minimal-grid__price {
    display: flex;
    gap: 0.5rem;
    align-items: center;
    font-weight: 600;
  }

  .minimal-grid__price--compare {
    color: rgba(17, 17, 24, 0.55);
    font-weight: 400;
  }

  .minimal-grid__vendor {
    margin: 0.35rem 0 0;
    font-size: 0.875rem;
    color: rgba(17, 17, 24, 0.6);
  }

  .minimal-grid__empty {
    text-align: center;
    color: rgba(17, 17, 24, 0.65);
  }
</style>

{% schema %}
{
  "name": "Minimal Product Grid",
  "tag": "section",
  "class": "section-minimal-grid",
  "settings": [
    {
      "type": "text",
      "id": "heading",
      "label": "Heading",
      "default": "Featured products"
    },
    {
      "type": "textarea",
      "id": "description",
      "label": "Description",
      "default": "A clean, conversion-focused grid aligned with Polaris spacing and typography."
    },
    {
      "type": "collection",
      "id": "collection",
      "label": "Collection"
    },
    {
      "type": "range",
      "id": "products_to_show",
      "label": "Products to show",
      "min": 2,
      "max": 12,
      "step": 1,
      "default": 8
    },
    {
      "type": "checkbox",
      "id": "show_vendor",
      "label": "Show vendor",
      "default": true
    },
    {
      "type": "checkbox",
      "id": "show_new_badge",
      "label": "Show new badge when in stock",
      "default": false
    },
    {
      "type": "text",
      "id": "empty_state",
      "label": "Empty state message",
      "default": "Select a collection to display products."
    }
  ],
  "presets": [
    {
      "name": "Minimal Product Grid"
    }
  ]
}
{% endschema %}`,
  },
  {
    name: "Modern Clean Footer",
    type: "footer",
    text: "Responsive multi-column minimal footer with newsletter subscription form, social icons, and policy link parameters",
    code: `{% comment %} Modern Clean Footer {% endcomment %}
<footer class="modern-footer color-{{ section.settings.color_scheme }}">
  <div class="modern-footer__inner page-width">
    <div class="modern-footer__grid">
      <div class="modern-footer__brand">
        {% if section.settings.logo != blank %}
          {{
            section.settings.logo
            | image_url: width: 220
            | image_tag: class: 'modern-footer__logo', loading: 'lazy', alt: shop.name
          }}
        {% else %}
          <p class="modern-footer__shop-name">{{ shop.name }}</p>
        {% endif %}

        {% if section.settings.brand_text != blank %}
          <p class="modern-footer__brand-text">{{ section.settings.brand_text | escape }}</p>
        {% endif %}
      </div>

      {% for block in section.blocks %}
        {% case block.type %}
          {% when 'menu' %}
            <div class="modern-footer__column" {{ block.shopify_attributes }}>
              {% if block.settings.heading != blank %}
                <h3 class="modern-footer__heading">{{ block.settings.heading | escape }}</h3>
              {% endif %}
              {% if block.settings.menu != blank %}
                <ul class="modern-footer__links" role="list">
                  {% for link in linklists[block.settings.menu].links %}
                    <li>
                      <a href="{{ link.url }}">{{ link.title | escape }}</a>
                    </li>
                  {% endfor %}
                </ul>
              {% endif %}
            </div>
        {% endcase %}
      {% endfor %}

      <div class="modern-footer__newsletter">
        <h3 class="modern-footer__heading">{{ section.settings.newsletter_heading | escape }}</h3>
        <p class="modern-footer__newsletter-text">{{ section.settings.newsletter_text | escape }}</p>

        {% form 'customer', class: 'modern-footer__form' %}
          <input type="hidden" name="contact[tags]" value="newsletter">
          <label class="visually-hidden" for="FooterNewsletterEmail">Email</label>
          <div class="modern-footer__form-row">
            <input
              id="FooterNewsletterEmail"
              type="email"
              name="contact[email]"
              value="{{ form.email }}"
              placeholder="{{ section.settings.newsletter_placeholder | escape }}"
              required
            >
            <button type="submit">{{ section.settings.newsletter_button | escape }}</button>
          </div>
          {% if form.posted_successfully? %}
            <p class="modern-footer__success">{{ section.settings.newsletter_success | escape }}</p>
          {% endif %}
          {% if form.errors %}
            <p class="modern-footer__error">{{ form.errors | default_errors }}</p>
          {% endif %}
        {% endform %}

        {% if section.settings.show_social %}
          <ul class="modern-footer__social" role="list">
            {% if settings.social_instagram_link != blank %}
              <li><a href="{{ settings.social_instagram_link }}" aria-label="Instagram">Instagram</a></li>
            {% endif %}
            {% if settings.social_facebook_link != blank %}
              <li><a href="{{ settings.social_facebook_link }}" aria-label="Facebook">Facebook</a></li>
            {% endif %}
            {% if settings.social_tiktok_link != blank %}
              <li><a href="{{ settings.social_tiktok_link }}" aria-label="TikTok">TikTok</a></li>
            {% endif %}
          </ul>
        {% endif %}
      </div>
    </div>

    <div class="modern-footer__bottom">
      <p class="modern-footer__copyright">
        &copy; {{ 'now' | date: '%Y' }} {{ shop.name }}. {{ section.settings.copyright_text | escape }}
      </p>

      <ul class="modern-footer__policies" role="list">
        {% if section.settings.show_privacy_policy %}
          <li><a href="{{ shop.privacy_policy.url }}">Privacy policy</a></li>
        {% endif %}
        {% if section.settings.show_terms_of_service %}
          <li><a href="{{ shop.terms_of_service.url }}">Terms of service</a></li>
        {% endif %}
        {% if section.settings.show_refund_policy %}
          <li><a href="{{ shop.refund_policy.url }}">Refund policy</a></li>
        {% endif %}
      </ul>
    </div>
  </div>
</footer>

<style>
  .modern-footer {
    background: #f6f6f7;
    color: #111118;
    padding: 3rem 0 1.5rem;
  }

  .modern-footer__grid {
    display: grid;
    gap: 2rem;
    grid-template-columns: 1fr;
  }

  @media screen and (min-width: 750px) {
    .modern-footer__grid {
      grid-template-columns: 1.2fr repeat(3, minmax(0, 1fr));
    }
  }

  .modern-footer__shop-name,
  .modern-footer__heading {
    margin: 0 0 0.75rem;
    font-size: 1rem;
    font-weight: 600;
  }

  .modern-footer__brand-text,
  .modern-footer__newsletter-text {
    margin: 0;
    color: rgba(17, 17, 24, 0.72);
    line-height: 1.6;
  }

  .modern-footer__links,
  .modern-footer__social,
  .modern-footer__policies {
    list-style: none;
    padding: 0;
    margin: 0;
  }

  .modern-footer__links li + li,
  .modern-footer__policies li + li {
    margin-top: 0.5rem;
  }

  .modern-footer__links a,
  .modern-footer__policies a,
  .modern-footer__social a {
    color: inherit;
    text-decoration: none;
  }

  .modern-footer__form-row {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 0.5rem;
    margin-top: 1rem;
  }

  .modern-footer__form-row input,
  .modern-footer__form-row button {
    min-height: 2.75rem;
    border-radius: 0.75rem;
    border: 1px solid rgba(17, 17, 24, 0.15);
    padding: 0 1rem;
  }

  .modern-footer__form-row button {
    background: #111118;
    color: #fff;
    border-color: #111118;
    cursor: pointer;
  }

  .modern-footer__social {
    display: flex;
    gap: 1rem;
    margin-top: 1rem;
  }

  .modern-footer__bottom {
    display: flex;
    flex-direction: column;
    gap: 1rem;
    margin-top: 2rem;
    padding-top: 1.5rem;
    border-top: 1px solid rgba(17, 17, 24, 0.1);
  }

  @media screen and (min-width: 750px) {
    .modern-footer__bottom {
      flex-direction: row;
      justify-content: space-between;
      align-items: center;
    }
  }

  .modern-footer__copyright {
    margin: 0;
    color: rgba(17, 17, 24, 0.65);
    font-size: 0.875rem;
  }

  .modern-footer__policies {
    display: flex;
    flex-wrap: wrap;
    gap: 1rem;
    font-size: 0.875rem;
  }

  .visually-hidden {
    position: absolute !important;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    border: 0;
  }
</style>

{% schema %}
{
  "name": "Modern Clean Footer",
  "tag": "footer",
  "class": "section-modern-footer",
  "settings": [
    {
      "type": "image_picker",
      "id": "logo",
      "label": "Logo"
    },
    {
      "type": "textarea",
      "id": "brand_text",
      "label": "Brand text",
      "default": "Minimal, responsive footer with newsletter capture and policy links."
    },
    {
      "type": "text",
      "id": "newsletter_heading",
      "label": "Newsletter heading",
      "default": "Stay in the loop"
    },
    {
      "type": "textarea",
      "id": "newsletter_text",
      "label": "Newsletter text",
      "default": "Get product drops, styling tips, and exclusive offers."
    },
    {
      "type": "text",
      "id": "newsletter_placeholder",
      "label": "Email placeholder",
      "default": "you@example.com"
    },
    {
      "type": "text",
      "id": "newsletter_button",
      "label": "Subscribe button label",
      "default": "Subscribe"
    },
    {
      "type": "text",
      "id": "newsletter_success",
      "label": "Success message",
      "default": "Thanks for subscribing."
    },
    {
      "type": "checkbox",
      "id": "show_social",
      "label": "Show social links",
      "default": true
    },
    {
      "type": "text",
      "id": "copyright_text",
      "label": "Copyright suffix",
      "default": "All rights reserved."
    },
    {
      "type": "checkbox",
      "id": "show_privacy_policy",
      "label": "Show privacy policy link",
      "default": true
    },
    {
      "type": "checkbox",
      "id": "show_terms_of_service",
      "label": "Show terms of service link",
      "default": true
    },
    {
      "type": "checkbox",
      "id": "show_refund_policy",
      "label": "Show refund policy link",
      "default": false
    },
    {
      "type": "color_scheme",
      "id": "color_scheme",
      "label": "Color scheme",
      "default": "scheme-1"
    }
  ],
  "blocks": [
    {
      "type": "menu",
      "name": "Menu column",
      "settings": [
        {
          "type": "text",
          "id": "heading",
          "label": "Heading",
          "default": "Shop"
        },
        {
          "type": "link_list",
          "id": "menu",
          "label": "Menu"
        }
      ]
    }
  ],
  "presets": [
    {
      "name": "Modern Clean Footer",
      "blocks": [
        {
          "type": "menu",
          "settings": {
            "heading": "Shop"
          }
        },
        {
          "type": "menu",
          "settings": {
            "heading": "Support"
          }
        }
      ]
    }
  ]
}
{% endschema %}`,
  },
];

function createPrismaClient(): PrismaClient {
  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (!databaseUrl) {
    throw new Error("Missing required environment variable: DATABASE_URL");
  }

  const pool = new Pool({ connectionString: databaseUrl });
  const adapter = new PrismaPg(pool);

  return new PrismaClient({
    adapter,
    log: ["error", "warn"],
  });
}

function createPineconeClient(): Pinecone {
  const apiKey = process.env.PINECONE_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("Missing required environment variable: PINECONE_API_KEY");
  }

  return new Pinecone({ apiKey });
}

function toPineconeRecord(
  componentId: number,
  seed: SeedComponent
): PineconeComponentRecord {
  return {
    _id: `component-${componentId}`,
    component_id: componentId,
    name: seed.name,
    type: seed.type,
    text: seed.text,
  };
}

async function upsertPostgresComponent(
  prisma: PrismaClient,
  seed: SeedComponent
): Promise<number> {
  const existing = await prisma.components.findFirst({
    where: {
      name: seed.name,
      type: seed.type,
    },
  });

  const component = existing
    ? await prisma.components.update({
        where: { component_id: existing.component_id },
        data: {
          created_by: SEED_AUTHOR,
          last_modified: new Date(),
        },
      })
    : await prisma.components.create({
        data: {
          name: seed.name,
          type: seed.type,
          created_by: SEED_AUTHOR,
        },
      });

  await prisma.componentCode.upsert({
    where: { component_id: component.component_id },
    create: {
      component_id: component.component_id,
      type: "liquid",
      code_body: seed.code,
    },
    update: {
      type: "liquid",
      code_body: seed.code,
    },
  });

  return component.component_id;
}

async function upsertPineconeRecord(
  pinecone: Pinecone,
  record: PineconeComponentRecord
): Promise<void> {
  const index = pinecone.index(PINECONE_INDEX_NAME);
  await index.upsertRecords({ records: [record] });
}

async function main(): Promise<void> {
  console.log("Starting unified seed for Postgres + Pinecone...\n");

  const prisma = createPrismaClient();
  const pinecone = createPineconeClient();

  try {
    const seeded: Array<{ componentId: number; name: string }> = [];

    for (const seed of SEED_COMPONENTS) {
      console.log(`→ Seeding component: ${seed.name} (${seed.type})`);

      let componentId: number;

      try {
        componentId = await upsertPostgresComponent(prisma, seed);
        console.log(
          `  ✓ Postgres: Components + ComponentCode saved (component_id=${componentId})`
        );
      } catch (error) {
        console.error(`  ✗ Postgres failed for "${seed.name}":`, error);
        throw error;
      }

      const pineconeRecord = toPineconeRecord(componentId, seed);

      try {
        await upsertPineconeRecord(pinecone, pineconeRecord);
        console.log(
          `  ✓ Pinecone: upserted record "${pineconeRecord._id}" into index "${PINECONE_INDEX_NAME}"`
        );
      } catch (error) {
        console.error(
          `  ✗ Pinecone failed for "${seed.name}" (component_id=${componentId}):`,
          error
        );
        throw error;
      }

      seeded.push({ componentId, name: seed.name });
      console.log("");
    }

    console.log("Seed complete.");
    console.log(`  Postgres components: ${seeded.length}`);
    console.log(`  Pinecone records: ${seeded.length}`);
    console.log(
      "  Note: allow ~10 seconds for Pinecone indexing before running vector search."
    );
    seeded.forEach((item) => {
      console.log(`    - [${item.componentId}] ${item.name}`);
    });
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error("\nSeed aborted:", error);
  process.exit(1);
});
