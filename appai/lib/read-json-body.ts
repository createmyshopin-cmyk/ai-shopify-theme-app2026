import type { NextRequest } from 'next/server';

export async function readJsonBody<T = unknown>(
  request: NextRequest,
): Promise<T | null> {
  try {
    const text = await request.text();
    if (!text.trim()) {
      return null;
    }

    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}
