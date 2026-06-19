export function requireGeminiApiKey(): string {
  const apiKey =
    process.env.GEMINI_API_KEY?.trim() ||
    process.env.GOOGLE_GENERATIVE_AI_API_KEY?.trim() ||
    process.env.GOOGLE_API_KEY?.trim();

  if (!apiKey) {
    throw new Error(
      'Missing GEMINI_API_KEY (or GOOGLE_GENERATIVE_AI_API_KEY) environment variable.',
    );
  }

  return apiKey;
}

export function isRetryableGeminiModelError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return (
    message.includes('"code":404') ||
    message.includes('"code":503') ||
    message.includes('NOT_FOUND') ||
    message.includes('high demand')
  );
}
