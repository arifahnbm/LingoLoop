import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { supabaseAdmin } from '../config/supabase';
import { requestAIAutoFill } from '../services/aiClient';
import {
  checkAutoFillQuota,
  getOrResetProfile,
  getQuotaSummary,
  incrementAutoFillUsage,
} from '../services/quota';
import { logAiUsage, resolveAiRuntimeConfig } from '../utils/planGuard';

const router = Router();

const autoFillSchema = z.object({
  word: z.string().trim().min(1, 'Masukkan kata bahasa Inggris terlebih dahulu').max(80),
  context: z.enum(['daily', 'work', 'academic']).optional().default('daily'),
});

/**
 * POST /api/ai/auto-fill
 * 1. Cek AI Kill Switch, Lazy Expiry & Kuota Dinamis (Free / Pro FUP) dari `app_settings`.
 * 2. Cek Global Vocab Cache (`vocab_cache`) sebelum memanggil AI Service.
 * 3. Jika cache miss -> panggil service `AI/` dengan model & key dinamis -> simpan ke `vocab_cache`.
 * 4. Catat pemakaian ke `ai_usage_logs` & increment counter harian.
 */
export async function handleAutoFillRequest(
  req: Request,
  res: Response
): Promise<void> {
  const parsed = autoFillSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: 'Input tidak valid',
      details: parsed.error.flatten().fieldErrors,
    });
    return;
  }

  const userId = req.user!.id;
  const { word, context } = parsed.data;
  const normalizedKey = word.trim().toLowerCase();

  try {
    // 1. Cek AI Kill Switch & kuota dinamis
    const quotaCheck = await checkAutoFillQuota(userId);
    if (!quotaCheck.allowed) {
      res.status(quotaCheck.status || 429).json({
        error: quotaCheck.message,
        code: quotaCheck.code || 'QUOTA_EXCEEDED',
        quota: quotaCheck.quota,
      });
      return;
    }

    // 2. Cek Global Vocab Cache (untuk konteks daily) — abaikan jika entry cache lama berisi teks mock pratinjau
    const { data: cachedEntry } = await supabaseAdmin
      .from('vocab_cache')
      .select('*')
      .eq('word', normalizedKey)
      .maybeSingle();

    const isPoisonedMockCache = Boolean(
      cachedEntry?.meaning_id &&
        (cachedEntry.meaning_id.includes('mode pratinjau') ||
          cachedEntry.meaning_id.includes('GEMINI_API_KEY'))
    );

    if (cachedEntry && !isPoisonedMockCache && context === 'daily') {
      await Promise.all([
        incrementAutoFillUsage(userId),
        logAiUsage(userId, 'auto_fill', true),
      ]);
      const updatedQuota = await getQuotaSummary(userId, quotaCheck.settings);

      res.json({
        word: cachedEntry.word.charAt(0).toUpperCase() + cachedEntry.word.slice(1),
        phonetic: cachedEntry.phonetic,
        part_of_speech: cachedEntry.part_of_speech,
        meaning_id: cachedEntry.meaning_id,
        accepted_meanings_id: Array.isArray(cachedEntry.accepted_meanings_id)
          ? cachedEntry.accepted_meanings_id
          : [],
        synonyms: cachedEntry.synonyms || [],
        examples: cachedEntry.examples || [],
        cached: true,
        source: 'cache',
        quota: updatedQuota,
      });
      return;
    }

    // 3. Cache miss -> panggil AI Microservice dengan model & key dinamis (prioritas key user -> global)
    const userProfile = await getOrResetProfile(userId);
    const runtimeConfig = resolveAiRuntimeConfig(
      quotaCheck.settings,
      userProfile.encrypted_gemini_api_key
    );
    const aiResult = await requestAIAutoFill(word, context, runtimeConfig);

    // 4. Simpan ke global vocab_cache HANYA jika benar-benar dari Gemini (bukan mock fallback)
    const tasks: Array<Promise<unknown>> = [
      incrementAutoFillUsage(userId),
      logAiUsage(userId, 'auto_fill', false),
    ];

    if (context === 'daily' && aiResult.source === 'gemini' && aiResult.meaning_id) {
      const cachePayload = {
        word: normalizedKey,
        phonetic: aiResult.phonetic,
        part_of_speech: aiResult.part_of_speech,
        meaning_id: aiResult.meaning_id,
        accepted_meanings_id: Array.isArray(aiResult.accepted_meanings_id)
          ? aiResult.accepted_meanings_id
          : [],
        synonyms: aiResult.synonyms,
        examples: aiResult.examples,
      };

      tasks.push(
        (async () => {
          const upsertRes = await supabaseAdmin
            .from('vocab_cache')
            .upsert(cachePayload, { onConflict: 'word' });

          if (
            upsertRes.error &&
            upsertRes.error.message.includes('accepted_meanings_id')
          ) {
            const { accepted_meanings_id: _ignored, ...fallbackCache } = cachePayload;
            await supabaseAdmin
              .from('vocab_cache')
              .upsert(fallbackCache, { onConflict: 'word' });
          }
        })()
      );
    }

    await Promise.all(tasks);
    const updatedQuota = await getQuotaSummary(userId, quotaCheck.settings);

    res.json({
      ...aiResult,
      accepted_meanings_id: Array.isArray(aiResult.accepted_meanings_id)
        ? aiResult.accepted_meanings_id
        : [],
      cached: false,
      quota: updatedQuota,
    });
  } catch (error) {
    console.error(
      '[POST /api/ai/auto-fill] Error:',
      error instanceof Error ? error.message : 'Unknown error'
    );
    res.status(502).json({
      error:
        'Tidak dapat terhubung ke LingoLoop AI Service. Pastikan service AI berjalan di port 5000.',
    });
  }
}

router.post('/auto-fill', handleAutoFillRequest);

export default router;
