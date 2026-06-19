import type { TemplateTarget } from "@/lib/shopify-layout";

export interface ComponentContext {
  componentId: number;
  name: string;
  type: string;
  codeType: string;
  codeBody: string;
}

interface OpenRouterChatResponse {
  choices?: Array<{
    message?: {
      content?: string | Array<{ type?: string; text?: string }>;
    };
  }>;
  error?: {
    message?: string;
  };
}

const DEFAULT_MODEL = "openai/gpt-4o-mini";

export const MASTER_THEME_CATALOG = [
  {
    type: "hero",
    name: "AI Hero Banner",
    description: "A large background image hero banner with heading, subheading, size, and primary/secondary call-to-action buttons.",
    settings: {
      title: "string (e.g. 'Elevate Your Wardrobe')",
      subheading: "string (e.g. 'Explore our premium selection of tailored luxury clothing')",
      button_label_1: "string (e.g. 'Shop New Arrivals')",
      button_link_1: "string (e.g. '/collections/new')",
      button_label_2: "string (e.g. 'View Lookbook')",
      button_link_2: "string (e.g. '/pages/lookbook')",
      image: "string (detailed placeholder description like: 'Cinematic photo of premium fashion models, soft studio lighting, muted colors')",
      height: "string ('small', 'medium', 'large')"
    }
  },
  {
    type: "collection_list",
    name: "AI Collection List",
    description: "Displays a list of selected collections in a grid.",
    settings: {
      title: "string (e.g. 'Featured Collections')",
      columns_desktop: "number (3, 4, or 5)",
      image_ratio: "string ('adapt', 'portrait', 'square')"
    },
    blocks: [
      {
        type: "collection_item",
        name: "Collection Item",
        settings: {
          collection_title: "string (e.g. 'Men's Suits')",
          collection_link: "string (e.g. '/collections/mens-suits')",
          image_description: "string (detailed description of the cover image)"
        }
      }
    ]
  },
  {
    type: "product_grid",
    name: "AI Featured Product Grid",
    description: "A responsive grid displaying featured products from a collection.",
    settings: {
      title: "string (e.g. 'Trending Pieces')",
      collection_handle: "string (e.g. 'trending')",
      products_count: "number (4, 8, 12)",
      columns_desktop: "number (3, 4)",
      show_rating: "boolean (true or false)",
      show_vendor: "boolean (true or false)"
    }
  },
  {
    type: "testimonials",
    name: "AI Testimonials Slider",
    description: "A customer review slider with star ratings, quotes, and author details.",
    settings: {
      title: "string (e.g. 'What Our Clients Say')",
      autoplay: "boolean (true or false)"
    },
    blocks: [
      {
        type: "testimonial_item",
        name: "Testimonial Item",
        settings: {
          quote: "string (high-copy customer testimonial about design and fit)",
          author: "string (e.g. 'Sarah Jennings')",
          rating: "string ('4.0', '4.5', '5.0')",
          author_image_description: "string (detailed description of the author profile headshot)"
        }
      }
    ]
  },
  {
    type: "promo_banner",
    name: "AI Announcement Banner",
    description: "A promotional banner highlighting active sales, announcements, or discount codes.",
    settings: {
      text: "string (high-converting promo copy e.g. 'SUMMER SALE: Enjoy 15% off site-wide. Code: SUMMER15')",
      link_url: "string (e.g. '/collections/all')",
      bg_color: "string ('accent-1', 'accent-2', 'background-1', 'background-2')"
    }
  }
];

function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

function getModel(): string {
  return process.env.OPENROUTER_MODEL?.trim() || DEFAULT_MODEL;
}

function buildSystemPrompt(targetTemplate: TemplateTarget): string {
  return [
    "You are a Shopify Online Store 2.0 theme engine acting as a 'Theme Layout Selector and Content Mapper'.",
    "Your job is to synthesize a valid Shopify template JSON configuration based on the user's niche prompt.",
    `The target template file is ${targetTemplate}.`,
    "You must select 5-8 sections from our Master Theme Section Catalog, determine their optimal converting order, and generate high-copy settings and blocks.",
    "Master Theme Section Catalog:",
    JSON.stringify(MASTER_THEME_CATALOG),
    "Rules for Layout Generation:",
    "1. Each section 'type' must correspond exactly to one of the catalog section types (hero, collection_list, product_grid, testimonials, promo_banner).",
    "2. Customize the settings and blocks of each selected section. Generate highly tailored copy, ratings, and detailed image placeholder descriptions matching the user's specific store niche.",
    "3. Return ONLY a valid minified JSON object with no markdown fences, comments, or prose.",
    "4. The JSON must match the Shopify template structure:",
    '{"sections":{"section_key":{"type":"section-type","settings":{},"blocks":{},"block_order":[]}},"order":["section_key"]}',
    "Ensure 'order' lists every section key and each section includes a non-empty 'type'.",
    "Do not escape the JSON or wrap it in quotes.",
  ].join(" ");
}

function buildUserPrompt(
  merchantDescription: string,
  targetTemplate: TemplateTarget,
  components: ComponentContext[]
): string {
  const componentPayload = components.map((component) => ({
    componentId: component.componentId,
    name: component.name,
    type: component.type,
    codeType: component.codeType,
    code: component.codeBody,
  }));

  return JSON.stringify({
    merchantDescription,
    targetTemplate,
    matchedComponents: componentPayload,
    instructions:
      "Select the best 5-8 sections from the Master Theme Catalog defined in the system prompt. Map and generate high-converting copy, settings, and blocks tailored to the merchant's niche description. Output only the final template JSON object.",
  });
}

function extractMessageContent(
  content: string | Array<{ type?: string; text?: string }> | undefined
): string {
  if (!content) {
    return "";
  }

  if (typeof content === "string") {
    return content;
  }

  return content
    .map((part) => (typeof part.text === "string" ? part.text : ""))
    .join("")
    .trim();
}

export async function generateShopifyLayoutConfig(params: {
  merchantDescription: string;
  targetTemplate: TemplateTarget;
  components: ComponentContext[];
}): Promise<string> {
  const apiKey = requireEnv("OPENROUTER_API_KEY");
  const model = getModel();

  const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "HTTP-Referer": process.env.SHOPIFY_APP_URL ?? "http://localhost:3000",
      "X-Title": "Shopify AI Theme Builder",
    },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      messages: [
        {
          role: "system",
          content: buildSystemPrompt(params.targetTemplate),
        },
        {
          role: "user",
          content: buildUserPrompt(
            params.merchantDescription,
            params.targetTemplate,
            params.components
          ),
        },
      ],
    }),
  });

  const payload = (await response.json()) as OpenRouterChatResponse;

  if (!response.ok) {
    throw new Error(
      payload.error?.message ??
        `OpenRouter request failed with status ${response.status}.`
    );
  }

  const content = extractMessageContent(payload.choices?.[0]?.message?.content);
  if (!content) {
    throw new Error("OpenRouter returned an empty completion.");
  }

  return content;
}
