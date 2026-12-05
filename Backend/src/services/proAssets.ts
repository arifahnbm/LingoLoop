import { supabaseAdmin } from '../config/supabase';
import { AppSettingsRow, ProAssetType, ProAssetsMetadata } from '../types/models';

export const PRO_ASSETS_BUCKET = 'pro-assets';
export const MAX_EXTENSION_BYTES = 50 * 1024 * 1024; // 50 MB
export const MAX_VIDEO_BYTES = 200 * 1024 * 1024; // 200 MB

const ALLOWED_EXTENSION_MIMES = new Set([
  'application/zip',
  'application/x-zip-compressed',
  'application/x-zip',
  'multipart/x-zip',
  'application/octet-stream',
]);

const ALLOWED_VIDEO_MIMES = new Set([
  'video/mp4',
  'video/webm',
  'video/quicktime',
]);

export function sanitizeFileName(rawName: string): string {
  const base = rawName.split(/[/\\]/).pop() || 'file';
  const cleaned = base
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return cleaned || 'asset';
}

export function validateAssetUploadInput(params: {
  assetType: ProAssetType;
  fileName: string;
  contentType?: string;
  fileSize: number;
}): { ok: true; resolvedMime: string; safeName: string } | { ok: false; error: string } {
  const safeName = sanitizeFileName(params.fileName);
  const lowerName = safeName.toLowerCase();
  const normalizedMime = (params.contentType || '').trim().toLowerCase();

  if (params.assetType === 'extension') {
    if (!lowerName.endsWith('.zip')) {
      return { ok: false, error: 'File browser extension wajib berformat .zip.' };
    }
    if (params.fileSize <= 0 || params.fileSize > MAX_EXTENSION_BYTES) {
      return { ok: false, error: 'Ukuran file .zip harus antara 1 byte hingga 50 MB.' };
    }
    if (normalizedMime && !ALLOWED_EXTENSION_MIMES.has(normalizedMime)) {
      return { ok: false, error: 'Tipe MIME file extension harus berupa ZIP.' };
    }
    return {
      ok: true,
      resolvedMime: 'application/zip',
      safeName,
    };
  }

  // tutorial_video
  const hasValidExt =
    lowerName.endsWith('.mp4') || lowerName.endsWith('.webm') || lowerName.endsWith('.mov');
  if (!hasValidExt) {
    return {
      ok: false,
      error: 'Video tutorial wajib berformat .mp4, .webm, atau .mov.',
    };
  }
  if (params.fileSize <= 0 || params.fileSize > MAX_VIDEO_BYTES) {
    return { ok: false, error: 'Ukuran video tutorial harus antara 1 byte hingga 200 MB.' };
  }
  if (normalizedMime && !ALLOWED_VIDEO_MIMES.has(normalizedMime)) {
    return {
      ok: false,
      error: 'Tipe MIME video harus video/mp4, video/webm, atau video/quicktime.',
    };
  }

  let resolvedMime = normalizedMime;
  if (!resolvedMime) {
    if (lowerName.endsWith('.webm')) resolvedMime = 'video/webm';
    else if (lowerName.endsWith('.mov')) resolvedMime = 'video/quicktime';
    else resolvedMime = 'video/mp4';
  }

  return {
    ok: true,
    resolvedMime,
    safeName,
  };
}

export function getAssetObjectPrefix(assetType: ProAssetType): string {
  return assetType === 'extension' ? 'extension/' : 'tutorial-video/';
}

export function isValidAssetPath(assetType: ProAssetType, objectPath: string): boolean {
  if (!objectPath || objectPath.includes('..') || objectPath.startsWith('/')) {
    return false;
  }
  return objectPath.startsWith(getAssetObjectPrefix(assetType));
}

export async function ensureProAssetsBucket(): Promise<void> {
  const { data: existing, error: getErr } = await supabaseAdmin.storage.getBucket(PRO_ASSETS_BUCKET);
  if (existing && !getErr) {
    if (existing.public) {
      await supabaseAdmin.storage.updateBucket(PRO_ASSETS_BUCKET, { public: false });
    }
    return;
  }

  const { error: createErr } = await supabaseAdmin.storage.createBucket(PRO_ASSETS_BUCKET, {
    public: false,
    fileSizeLimit: MAX_VIDEO_BYTES,
  });

  if (createErr && !createErr.message.toLowerCase().includes('already exists')) {
    throw new Error(`Gagal menyiapkan bucket storage: ${createErr.message}`);
  }
}

export async function removeStorageObjectSafely(objectPath: string | null | undefined): Promise<void> {
  if (!objectPath) return;
  try {
    await supabaseAdmin.storage.from(PRO_ASSETS_BUCKET).remove([objectPath]);
  } catch (err) {
    console.warn('[proAssets] Gagal menghapus file lama di storage:', err);
  }
}

export function toProAssetsMetadata(settings: AppSettingsRow): ProAssetsMetadata {
  return {
    has_extension: Boolean(settings.extension_file_path),
    extension_file_name: settings.extension_file_name ?? null,
    extension_file_size: settings.extension_file_size ?? null,
    extension_updated_at: settings.extension_updated_at ?? null,
    has_tutorial_video: Boolean(settings.tutorial_video_path),
    tutorial_video_name: settings.tutorial_video_name ?? null,
    tutorial_video_size: settings.tutorial_video_size ?? null,
    tutorial_video_mime: settings.tutorial_video_mime ?? null,
    tutorial_video_updated_at: settings.tutorial_video_updated_at ?? null,
  };
}
