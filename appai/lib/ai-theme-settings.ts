export interface AiThemeColorPalette {
  brand_primary: string;
  brand_secondary: string;
  background: string;
  text: string;
  button_background: string;
  button_text: string;
}

export interface AiThemeTypography {
  heading_font: string;
  body_font: string;
}

export interface AiThemeSettings {
  colors: AiThemeColorPalette;
  typography: AiThemeTypography;
}

const HEX_COLOR_REGEX = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

const FONT_HANDLE_ALIASES: Record<string, string> = {
  inter: 'inter_n4',
  'playfair display': 'playfair_display_n4',
  montserrat: 'montserrat_n4',
  lora: 'lora_n4',
  poppins: 'poppins_n4',
  raleway: 'raleway_n4',
  'open sans': 'open_sans_n4',
  merriweather: 'merriweather_n4',
  assistant: 'assistant_n4',
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeHexColor(value: unknown, fallback: string): string {
  if (typeof value !== 'string') {
    return fallback;
  }

  const trimmed = value.trim();
  if (!HEX_COLOR_REGEX.test(trimmed)) {
    return fallback;
  }

  if (trimmed.length === 4) {
    const [, r, g, b] = trimmed;
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }

  return trimmed.toUpperCase();
}

function readString(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim() ? value.trim() : fallback;
}

export function toShopifyFontHandle(fontFamily: string): string {
  const normalized = fontFamily.trim().toLowerCase();
  if (FONT_HANDLE_ALIASES[normalized]) {
    return FONT_HANDLE_ALIASES[normalized];
  }

  const slug = normalized.replace(/\s+/g, '_').replace(/[^a-z0-9_]/g, '');
  return slug ? `${slug}_n4` : 'inter_n4';
}

export function buildFallbackThemeSettings(prompt: string): AiThemeSettings {
  const niche = prompt.trim().toLowerCase();

  if (niche.includes('fashion') || niche.includes('luxury')) {
    return {
      colors: {
        brand_primary: '#1A1A1A',
        brand_secondary: '#F5F0EB',
        background: '#FFFFFF',
        text: '#1A1A1A',
        button_background: '#1A1A1A',
        button_text: '#FFFFFF',
      },
      typography: {
        heading_font: 'Playfair Display',
        body_font: 'Inter',
      },
    };
  }

  if (niche.includes('dropship') || niche.includes('trend')) {
    return {
      colors: {
        brand_primary: '#0F172A',
        brand_secondary: '#F8FAFC',
        background: '#FFFFFF',
        text: '#0F172A',
        button_background: '#2563EB',
        button_text: '#FFFFFF',
      },
      typography: {
        heading_font: 'Montserrat',
        body_font: 'Inter',
      },
    };
  }

  return {
    colors: {
      brand_primary: '#1E293B',
      brand_secondary: '#F1F5F9',
      background: '#FFFFFF',
      text: '#0F172A',
      button_background: '#0F172A',
      button_text: '#FFFFFF',
    },
    typography: {
      heading_font: 'Montserrat',
      body_font: 'Inter',
    },
  };
}

export function parseAiThemeSettings(
  value: unknown,
  prompt: string,
): AiThemeSettings {
  const fallback = buildFallbackThemeSettings(prompt);

  if (!isRecord(value)) {
    return fallback;
  }

  const colorsInput = isRecord(value.colors) ? value.colors : {};
  const typographyInput = isRecord(value.typography) ? value.typography : {};

  return {
    colors: {
      brand_primary: normalizeHexColor(
        colorsInput.brand_primary,
        fallback.colors.brand_primary,
      ),
      brand_secondary: normalizeHexColor(
        colorsInput.brand_secondary,
        fallback.colors.brand_secondary,
      ),
      background: normalizeHexColor(colorsInput.background, fallback.colors.background),
      text: normalizeHexColor(colorsInput.text, fallback.colors.text),
      button_background: normalizeHexColor(
        colorsInput.button_background,
        fallback.colors.button_background,
      ),
      button_text: normalizeHexColor(
        colorsInput.button_text,
        fallback.colors.button_text,
      ),
    },
    typography: {
      heading_font: readString(
        typographyInput.heading_font,
        fallback.typography.heading_font,
      ),
      body_font: readString(typographyInput.body_font, fallback.typography.body_font),
    },
  };
}

function isRecordObject(value: unknown): value is Record<string, unknown> {
  return isRecord(value);
}

function getActivePreset(
  settingsData: Record<string, unknown>,
): Record<string, unknown> {
  const currentKey =
    typeof settingsData.current === 'string' && settingsData.current.trim()
      ? settingsData.current.trim()
      : 'Default';

  const presets = settingsData.presets;
  if (!isRecordObject(presets)) {
    return {};
  }

  const preset = presets[currentKey];
  if (isRecordObject(preset)) {
    return preset;
  }

  const firstPreset = Object.values(presets).find(isRecordObject);
  return firstPreset ?? {};
}

function updateColorScheme(
  scheme: Record<string, unknown>,
  colors: AiThemeColorPalette,
  variant: 'primary' | 'secondary' | 'contrast',
): void {
  const settings = isRecordObject(scheme.settings) ? scheme.settings : {};
  scheme.settings = settings;

  if (variant === 'primary') {
    settings.background = colors.background;
    settings.text = colors.text;
    settings.button = colors.button_background;
    settings.button_label = colors.button_text;
    settings.secondary_button_label = colors.text;
    settings.shadow = colors.text;
    return;
  }

  if (variant === 'secondary') {
    settings.background = colors.brand_secondary;
    settings.text = colors.text;
    settings.button = colors.button_background;
    settings.button_label = colors.button_text;
    settings.secondary_button_label = colors.text;
    settings.shadow = colors.text;
    return;
  }

  settings.background = colors.brand_primary;
  settings.text = colors.button_text;
  settings.button = colors.button_text;
  settings.button_label = colors.brand_primary;
  settings.secondary_button_label = colors.button_text;
  settings.shadow = colors.brand_primary;
}

function applyColorSchemes(
  preset: Record<string, unknown>,
  colors: AiThemeColorPalette,
): void {
  const colorSchemes = preset.color_schemes;
  if (!isRecordObject(colorSchemes)) {
    return;
  }

  if (isRecordObject(colorSchemes['scheme-1'])) {
    updateColorScheme(colorSchemes['scheme-1'], colors, 'primary');
  }
  if (isRecordObject(colorSchemes['scheme-2'])) {
    updateColorScheme(colorSchemes['scheme-2'], colors, 'secondary');
  }
  if (isRecordObject(colorSchemes['scheme-3'])) {
    updateColorScheme(colorSchemes['scheme-3'], colors, 'contrast');
  }
}

function applyLegacyFlatColors(
  preset: Record<string, unknown>,
  colors: AiThemeColorPalette,
): void {
  const legacyMappings: Array<[string, string]> = [
    ['colors_background_1', colors.background],
    ['colors_background_2', colors.brand_secondary],
    ['colors_text', colors.text],
    ['colors_solid_button_background', colors.button_background],
    ['colors_solid_button_labels', colors.button_text],
    ['colors_accent_1', colors.brand_primary],
    ['colors_accent_2', colors.brand_secondary],
  ];

  for (const [key, value] of legacyMappings) {
    if (key in preset) {
      preset[key] = value;
    }
  }
}

export function createDefaultSettingsData(
  themeSettings: AiThemeSettings,
): Record<string, unknown> {
  const colors = themeSettings.colors;
  const headingFont = toShopifyFontHandle(themeSettings.typography.heading_font);
  const bodyFont = toShopifyFontHandle(themeSettings.typography.body_font);

  return {
    current: 'Default',
    presets: {
      Default: {
        color_schemes: {
          'scheme-1': {
            settings: {
              background: colors.background,
              background_gradient: '',
              text: colors.text,
              button: colors.button_background,
              button_label: colors.button_text,
              secondary_button_label: colors.text,
              shadow: colors.text,
            },
          },
          'scheme-2': {
            settings: {
              background: colors.brand_secondary,
              background_gradient: '',
              text: colors.text,
              button: colors.button_background,
              button_label: colors.button_text,
              secondary_button_label: colors.text,
              shadow: colors.text,
            },
          },
          'scheme-3': {
            settings: {
              background: colors.brand_primary,
              background_gradient: '',
              text: colors.button_text,
              button: colors.button_text,
              button_label: colors.brand_primary,
              secondary_button_label: colors.button_text,
              shadow: colors.brand_primary,
            },
          },
        },
        type_header_font: headingFont,
        type_body_font: bodyFont,
        heading_scale: 100,
        body_scale: 100,
      },
    },
  };
}

export function applyAiThemeSettingsToSettingsData(
  settingsData: Record<string, unknown>,
  themeSettings: AiThemeSettings,
): Record<string, unknown> {
  const cloned = JSON.parse(JSON.stringify(settingsData)) as Record<string, unknown>;
  const preset = getActivePreset(cloned);

  if (Object.keys(preset).length === 0) {
    return createDefaultSettingsData(themeSettings);
  }

  applyColorSchemes(preset, themeSettings.colors);
  applyLegacyFlatColors(preset, themeSettings.colors);

  preset.type_header_font = toShopifyFontHandle(themeSettings.typography.heading_font);
  preset.type_body_font = toShopifyFontHandle(themeSettings.typography.body_font);

  return cloned;
}

export function extractThemeSettingsFromThemeData(
  themeData: Record<string, unknown>,
  prompt = '',
): AiThemeSettings | null {
  const raw = themeData.theme_settings;
  if (!isRecord(raw)) {
    return null;
  }

  return parseAiThemeSettings(raw, prompt);
}
