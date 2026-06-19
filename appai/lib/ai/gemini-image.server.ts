import { GoogleGenAI } from '@google/genai';

import { requireGeminiApiKey, isRetryableGeminiModelError } from '@/lib/ai/gemini-client.server';
import { getGeminiImageModelCandidates } from '@/lib/ai/models';
import type { ImageGenerationMode } from '@/lib/store-builder-draft';

const IMAGE_REQUEST_TIMEOUT_MS = 90_000;

export interface GeneratedGeminiImage {
  data: string;
  mimeType: string;
}

function extractInlineImage(
  response: Awaited<ReturnType<GoogleGenAI['models']['generateContent']>>,
): GeneratedGeminiImage | null {
  const parts = response.candidates?.[0]?.content?.parts ?? [];

  for (const part of parts) {
    const inlineData = part.inlineData;
    if (inlineData?.data?.trim()) {
      return {
        data: inlineData.data.trim(),
        mimeType: inlineData.mimeType?.trim() || 'image/png',
      };
    }
  }

  return null;
}

export async function generateGeminiImage(
  prompt: string,
  mode: ImageGenerationMode,
): Promise<GeneratedGeminiImage> {
  const ai = new GoogleGenAI({ apiKey: requireGeminiApiKey() });
  const models = getGeminiImageModelCandidates(mode);
  let lastError: unknown;

  for (const model of models) {
    try {
      const response = await Promise.race([
        ai.models.generateContent({
          model,
          contents: prompt,
          config: {
            responseModalities: ['IMAGE'],
          },
        }),
        new Promise<never>((_, reject) => {
          setTimeout(() => {
            reject(new Error(`Gemini image generation timed out after ${IMAGE_REQUEST_TIMEOUT_MS / 1000}s.`));
          }, IMAGE_REQUEST_TIMEOUT_MS);
        }),
      ]);

      const image = extractInlineImage(response);
      if (!image) {
        throw new Error(`Gemini image model '${model}' returned no image data.`);
      }

      return image;
    } catch (error) {
      lastError = error;
      if (!isRetryableGeminiModelError(error)) {
        throw error;
      }
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('All configured Gemini image models failed.');
}
