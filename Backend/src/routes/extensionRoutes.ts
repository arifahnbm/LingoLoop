import { Router, Request, Response } from 'express';
import { evaluateProAccess, requireActivePro } from '../middleware/requireActivePro';
import { handleListDecks } from './deckRoutes';
import { handleAutoFillRequest } from './aiProxyRoutes';
import { handleCreateCardRequest } from './cardRoutes';

const router = Router();

/**
 * GET /api/extension/status
 * Endpoint ringan untuk verifikasi status Pro aktif oleh Browser Extension.
 */
router.get('/status', async (req: Request, res: Response) => {
  try {
    const status = await evaluateProAccess(req.user!.id);
    res.json(status);
  } catch (error) {
    console.error('[GET /api/extension/status] Error:', error);
    res.status(500).json({ error: 'Gagal memverifikasi status langganan Pro.' });
  }
});

// Semua endpoint operasional Browser Extension wajib melewati guard Pro aktif (HTTP 403 jika Free/Expired)
router.use(requireActivePro);

router.get('/decks', handleListDecks);
router.post('/auto-fill', handleAutoFillRequest);
router.post('/cards', (req: Request, res: Response) =>
  handleCreateCardRequest(req, res, { forceSourceType: 'extension' })
);

export default router;
