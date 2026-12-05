-- ============================================================================
-- LingoLoop — Migrasi Pengaturan Aset Pro (Browser Extension .zip & Video Tutorial)
-- Aman dijalankan berulang (Idempotent)
-- ============================================================================

-- 1. Tambahkan kolom metadata file Extension (.zip) & Video Tutorial pada `app_settings`
ALTER TABLE public.app_settings
  ADD COLUMN IF NOT EXISTS extension_file_path TEXT NULL,
  ADD COLUMN IF NOT EXISTS extension_file_name TEXT NULL,
  ADD COLUMN IF NOT EXISTS extension_file_size BIGINT NULL,
  ADD COLUMN IF NOT EXISTS extension_updated_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS tutorial_video_path TEXT NULL,
  ADD COLUMN IF NOT EXISTS tutorial_video_name TEXT NULL,
  ADD COLUMN IF NOT EXISTS tutorial_video_size BIGINT NULL,
  ADD COLUMN IF NOT EXISTS tutorial_video_mime TEXT NULL,
  ADD COLUMN IF NOT EXISTS tutorial_video_updated_at TIMESTAMPTZ NULL;

-- 2. Pastikan bucket private `pro-assets` tersedia di Supabase Storage
-- public = FALSE memastikan file tidak pernah bisa diakses secara publik tanpa Signed URL dari Backend.
INSERT INTO storage.buckets (id, name, public)
VALUES ('pro-assets', 'pro-assets', FALSE)
ON CONFLICT (id) DO UPDATE SET public = FALSE;

-- 3. Reload schema cache PostgREST Supabase
NOTIFY pgrst, 'reload schema';
