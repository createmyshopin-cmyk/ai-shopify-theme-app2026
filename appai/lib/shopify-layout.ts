export type TemplateTarget = "index.json" | "product.json";

export interface ShopifySectionConfig {
  type: string;
  settings?: Record<string, unknown>;
  blocks?: Record<
    string,
    { type: string; settings?: Record<string, unknown> }
  >;
  block_order?: string[];
}

export interface ShopifyTemplateConfig {
  sections: Record<string, ShopifySectionConfig>;
  order: string[];
}

export function isTemplateTarget(value: string): value is TemplateTarget {
  return value === "index.json" || value === "product.json";
}

export function extractJsonFromLlmResponse(content: string): string {
  const trimmed = content.trim();
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch?.[1]) {
    return fenceMatch[1].trim();
  }
  return trimmed;
}

export function sanitizeLlmJsonString(content: string): string {
  let cleaned = extractJsonFromLlmResponse(content);
  cleaned = cleaned.replace(/^\uFEFF/, "");
  cleaned = cleaned.replace(/,(\s*[}\]])/g, "$1");
  return cleaned.trim();
}

export function parseLlmJsonPayload(content: string): unknown {
  return JSON.parse(sanitizeLlmJsonString(content));
}

export function extractLayoutConfigFromLlmPayload(parsed: unknown): unknown {
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return parsed;
  }

  const record = parsed as Record<string, unknown>;
  const indexTemplate = record["index.json"];
  if (indexTemplate && typeof indexTemplate === "object" && !Array.isArray(indexTemplate)) {
    return indexTemplate;
  }

  const nestedLayout = record.layout;
  if (nestedLayout && typeof nestedLayout === "object" && !Array.isArray(nestedLayout)) {
    return nestedLayout;
  }

  if (
    record.sections &&
    typeof record.sections === "object" &&
    !Array.isArray(record.sections) &&
    Array.isArray(record.order)
  ) {
    return {
      sections: record.sections,
      order: record.order,
    };
  }

  return parsed;
}

export function validateShopifyLayoutConfig(
  value: unknown,
  targetTemplate: TemplateTarget
): { valid: true; config: ShopifyTemplateConfig } | { valid: false; error: string } {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { valid: false, error: "Layout config must be a JSON object." };
  }

  const record = value as Record<string, unknown>;
  const sections = record.sections;
  const order = record.order;

  if (!sections || typeof sections !== "object" || Array.isArray(sections)) {
    return {
      valid: false,
      error: "Layout config must include a 'sections' object.",
    };
  }

  if (!Array.isArray(order) || order.length === 0) {
    return {
      valid: false,
      error: "Layout config must include a non-empty 'order' array.",
    };
  }

  const sectionKeys = Object.keys(sections as Record<string, unknown>);
  if (sectionKeys.length === 0) {
    return {
      valid: false,
      error: "Layout config must define at least one section.",
    };
  }

  for (const sectionId of order) {
    if (typeof sectionId !== "string" || sectionId.trim() === "") {
      return {
        valid: false,
        error: "Each entry in 'order' must be a non-empty string.",
      };
    }

    if (!(sectionId in (sections as Record<string, unknown>))) {
      return {
        valid: false,
        error: `Section '${sectionId}' listed in 'order' is missing from 'sections'.`,
      };
    }
  }

  for (const [sectionId, sectionValue] of Object.entries(
    sections as Record<string, unknown>
  )) {
    if (!sectionValue || typeof sectionValue !== "object" || Array.isArray(sectionValue)) {
      return {
        valid: false,
        error: `Section '${sectionId}' must be an object.`,
      };
    }

    const section = sectionValue as Record<string, unknown>;
    if (typeof section.type !== "string" || section.type.trim() === "") {
      return {
        valid: false,
        error: `Section '${sectionId}' must include a non-empty 'type' string.`,
      };
    }

    if (section.block_order !== undefined) {
      if (!Array.isArray(section.block_order)) {
        return {
          valid: false,
          error: `Section '${sectionId}' has an invalid 'block_order' array.`,
        };
      }
    }
  }

  void targetTemplate;

  return { valid: true, config: value as ShopifyTemplateConfig };
}

export function parseAndValidateLayoutConfig(
  raw: string,
  targetTemplate: TemplateTarget
): { valid: true; config: ShopifyTemplateConfig } | { valid: false; error: string } {
  let parsed: unknown;

  try {
    parsed = JSON.parse(sanitizeLlmJsonString(raw));
  } catch {
    return { valid: false, error: "LLM response is not valid JSON." };
  }

  return validateShopifyLayoutConfig(parsed, targetTemplate);
}
