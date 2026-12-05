import { Router, Request, Response } from 'express';
import { supabaseAdmin } from '../config/supabase';
import { getAppSettings } from '../utils/planGuard';
import { PRO_ASSETS_BUCKET, toProAssetsMetadata } from '../services/proAssets';
import { evaluateProAccess, requireActivePro } from '../middleware/requireActivePro';

const router = Router();

/**
 * GET /api/pro/subscription-status
 * Endpoint ringan untuk mengecek status langganan Pro user saat ini (dipakai oleh Extension/Web).
 */
router.get('/subscription-status', async (req: Request, res: Response) => {
  try {
    const status = await evaluateProAccess(req.user!.id);
    res.json(status);
  } catch (error) {
    console.error('[GET /api/pro/subscription-status] Error:', error);
    res.status(500).json({ error: 'Gagal memeriksa status langganan.' });
  }
});

// Semua endpoint aset Pro di bawah ini wajib memiliki status Pro aktif (403 jika Free/Expired)
router.use(requireActivePro);

/**
 * GET /api/pro/assets
 * Metadata aset Pro (extension .zip & video tutorial) — hanya dapat diakses user Pro aktif.
 */
router.get('/assets', async (_req: Request, res: Response) => {
  try {
    const settings = await getAppSettings();
    res.json(toProAssetsMetadata(settings));
  } catch (error) {
    console.error('[GET /api/pro/assets] Error:', error);
    res.status(500).json({ error: 'Gagal memuat informasi aset Pro.' });
  }
});

/**
 * GET /api/pro/extension/download
 * Menghasilkan signed URL sementara (60 detik) untuk mengunduh file .zip extension.
 * User Gratis/Expired ditolak dengan HTTP 403.
 */
router.get('/extension/download', async (_req: Request, res: Response) => {
  try {
    const settings = await getAppSettings();
    if (!settings.extension_file_path) {
      res.status(404).json({ error: 'File browser extension belum diunggah oleh admin.' });
      return;
    }

    const downloadFileName = settings.extension_file_name || 'lingoloop-extension.zip';
    const expiresInSeconds = 60;

    const { data, error } = await supabaseAdmin.storage
      .from(PRO_ASSETS_BUCKET)
      .createSignedUrl(settings.extension_file_path, expiresInSeconds, {
        download: downloadFileName,
      });

    if (error || !data?.signedUrl) {
      res.status(500).json({
        error: error?.message || 'Gagal membuat tautan unduhan extension.',
      });
      return;
    }

    res.json({
      download_url: data.signedUrl,
      file_name: downloadFileName,
      file_size: settings.extension_file_size ?? null,
      updated_at: settings.extension_updated_at ?? null,
      expires_in_seconds: expiresInSeconds,
    });
  } catch (error) {
    console.error('[GET /api/pro/extension/download] Error:', error);
    res.status(500).json({ error: 'Gagal memproses unduhan extension.' });
  }
});

/**
 * GET /api/pro/tutorial-video/url
 * Menghasilkan signed URL streaming (1 jam) untuk memutar video tutorial di dashboard Pro.
 * User Gratis/Expired ditolak dengan HTTP 403.
 */
router.get('/tutorial-video/url', async (_req: Request, res: Response) => {
  try {
    const settings = await getAppSettings();
    if (!settings.tutorial_video_path) {
      res.status(404).json({ error: 'Video tutorial belum diunggah oleh admin.' });
      return;
    }

    const expiresInSeconds = 3600;
    const { data, error } = await supabaseAdmin.storage
      .from(PRO_ASSETS_BUCKET)
      .createSignedUrl(settings.tutorial_video_path, expiresInSeconds);

    if (error || !data?.signedUrl) {
      res.status(500).json({
        error: error?.message || 'Gagal membuat tautan video tutorial.',
      });
      return;
    }

    res.json({
      video_url: data.signedUrl,
      file_name: settings.tutorial_video_name ?? null,
      mime_type: settings.tutorial_video_mime || 'video/mp4',
      file_size: settings.tutorial_video_size ?? null,
      updated_at: settings.tutorial_video_updated_at ?? null,
      expires_in_seconds: expiresInSeconds,
    });
  } catch (error) {
    console.error('[GET /api/pro/tutorial-video/url] Error:', error);
    res.status(500).json({ error: 'Gagal memuat video tutorial.' });
  }
});

export default router;
