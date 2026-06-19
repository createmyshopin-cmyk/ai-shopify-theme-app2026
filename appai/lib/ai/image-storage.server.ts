import { supabaseAdmin } from '@/lib/supabase-admin';

const DEFAULT_THEME_IMAGES_BUCKET = 'theme-builder-images';
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

function getThemeImagesBucket(): string {
  return process.env.SUPABASE_THEME_IMAGES_BUCKET?.trim() || DEFAULT_THEME_IMAGES_BUCKET;
}

function extensionForMimeType(mimeType: string): string {
  if (mimeType.includes('jpeg') || mimeType.includes('jpg')) {
    return 'jpg';
  }

  if (mimeType.includes('webp')) {
    return 'webp';
  }

  return 'png';
}

async function ensureThemeImagesBucket(bucket: string): Promise<void> {
  const { data: buckets, error: listError } = await supabaseAdmin.storage.listBuckets();

  if (listError) {
    throw new Error(`Unable to list Supabase storage buckets: ${listError.message}`);
  }

  if (buckets?.some((entry) => entry.name === bucket)) {
    return;
  }

  const { error: createError } = await supabaseAdmin.storage.createBucket(bucket, {
    public: true,
    fileSizeLimit: MAX_IMAGE_BYTES,
  });

  if (createError && !createError.message.toLowerCase().includes('already exists')) {
    throw new Error(`Unable to create Supabase storage bucket '${bucket}': ${createError.message}`);
  }
}

export async function uploadThemeBuilderImage(params: {
  objectKey: string;
  base64Data: string;
  mimeType: string;
}): Promise<string> {
  const bucket = getThemeImagesBucket();
  const bytes = Buffer.from(params.base64Data, 'base64');

  if (bytes.byteLength > MAX_IMAGE_BYTES) {
    throw new Error(
      `Generated image exceeds ${MAX_IMAGE_BYTES} byte upload limit (${bytes.byteLength} bytes).`,
    );
  }

  await ensureThemeImagesBucket(bucket);

  const objectPath = params.objectKey.replace(/^\/+/, '');
  const { error } = await supabaseAdmin.storage.from(bucket).upload(objectPath, bytes, {
    contentType: params.mimeType,
    upsert: true,
  });

  if (error) {
    throw new Error(`Supabase image upload failed: ${error.message}`);
  }

  const { data } = supabaseAdmin.storage.from(bucket).getPublicUrl(objectPath);
  const publicUrl = data.publicUrl?.trim();

  if (!publicUrl) {
    throw new Error('Supabase image upload succeeded but no public URL was returned.');
  }

  return publicUrl;
}

export function buildThemeBuilderImageObjectKey(params: {
  sectionType: string;
  sectionIndex: number;
  mimeType: string;
}): string {
  const extension = extensionForMimeType(params.mimeType);
  const stamp = Date.now().toString(36);
  const hash = Math.abs(
    params.sectionType.split('').reduce((acc, char) => acc + char.charCodeAt(0), 0) +
      params.sectionIndex,
  ).toString(36);

  return `generated/${params.sectionType}-${params.sectionIndex}-${stamp}-${hash}.${extension}`;
}
