import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { supabaseAdmin } from '../config/supabase';
import { calculateSM2 } from '../services/sm2';
import { getOrResetProfile, getTodayIsoDate } from '../services/quota';
import { requestAIEvaluateAnswer } from '../services/aiClient';
import { getAppSettings, logAiUsage, resolveAiRuntimeConfig } from '../utils/planGuard';
import { Card } from '../types/models';
import { resolveIsMastered } from './dictionaryRoutes';
import { evaluateProAccess } from '../middleware/requireActivePro';

const router = Router();

const exampleSchema = z.object({
  en: z.string().trim().min(1),
  id: z.string().trim().min(1),
});

const createCardSchema = z.object({
  deck_id: z.string().uuid('ID Deck tidak valid'),
  word: z.string().trim().min(1, 'Kata bahasa Inggris wajib diisi').max(100),
  phonetic: z.string().trim().max(100).optional().default(''),
  part_of_speech: z.string().trim().max(50).optional().default(''),
  meaning_id: z.string().trim().min(1, 'Arti bahasa Indonesia wajib diisi').max(300),
  accepted_meanings_id: z
    .array(z.string().trim().min(1).max(120))
    .max(25)
    .optional()
    .default([]),
  synonyms: z.array(z.string().trim().min(1)).max(8).optional().default([]),
  examples: z.array(exampleSchema).max(4).optional().default([]),
  audio_url: z.string().url().nullable().optional().default(null),
  source_sentence: z.string().trim().max(500).nullable().optional(),
  source_url: z.string().url().max(1000).nullable().optional(),
  source_type: z.enum(['web', 'extension']).optional(),
});

const updateCardSchema = createCardSchema.omit({ deck_id: true }).partial();

export async function handleCreateCardRequest(
  req: Request,
  res: Response,
  options?: { forceSourceType?: 'extension' }
): Promise<void> {
  const parsed = createCardSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: 'Input flashcard tidak valid',
      details: parsed.error.flatten().fieldErrors,
    });
    return;
  }

  const userId = req.user!.id;
  const effectiveSourceType =
    options?.forceSourceType || parsed.data.source_type || 'web';

  try {
    // Jika pembuatan kartu berasal dari Browser Extension, wajib berstatus Pro aktif
    if (effectiveSourceType === 'extension') {
      const access = await evaluateProAccess(userId);
      if (!access.is_pro) {
        res.status(403).json({
          error: access.message,
          code: access.code,
          plan: access.plan,
          plan_expires_at: access.plan_expires_at,
        });
        return;
      }
    }

    // Pastikan deck dimiliki oleh user
    const { data: deck, error: deckError } = await supabaseAdmin
      .from('decks')
      .select('id')
      .eq('id', parsed.data.deck_id)
      .eq('user_id', userId)
      .single();

    if (deckError || !deck) {
      res.status(404).json({ error: 'Deck tujuan tidak ditemukan.' });
      return;
    }

    const insertPayload = {
      ...parsed.data,
      source_type: effectiveSourceType,
      accepted_meanings_id: (parsed.data.accepted_meanings_id || []).map((m) =>
        m.trim().toLowerCase()
      ),
      user_id: userId,
      next_review_date: new Date().toISOString(),
    };

    let insertRes = await supabaseAdmin
      .from('cards')
      .insert(insertPayload)
      .select('*')
      .single();

    if (
      insertRes.error &&
      insertRes.error.message.includes('accepted_meanings_id')
    ) {
      const { accepted_meanings_id: _ignored, ...fallbackInsert } = insertPayload;
      insertRes = await supabaseAdmin
        .from('cards')
        .insert(fallbackInsert)
        .select('*')
        .single();
    }

    const { data: card, error } = insertRes;

    if (error || !card) {
      res.status(400).json({ error: error?.message || 'Gagal menyimpan flashcard.' });
      return;
    }

    res.status(201).json({ card });
  } catch (error) {
    console.error('[POST /api/cards] Error:', error);
    res.status(500).json({ error: 'Terjadi kesalahan saat menyimpan kartu.' });
  }
}

/**
 * CRUD Flashcards — Unlimited basic text cards untuk pengguna Free maupun Pro (web).
 */
router.post('/', (req: Request, res: Response) => handleCreateCardRequest(req, res));

router.patch('/:id', async (req: Request, res: Response) => {
  const parsed = updateCardSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Data pembaruan kartu tidak valid.' });
    return;
  }

  try {
    const { data, error } = await supabaseAdmin
      .from('cards')
      .update(parsed.data)
      .eq('id', req.params.id)
      .eq('user_id', req.user!.id)
      .select('*')
      .single();

    if (error || !data) {
      res.status(404).json({ error: 'Kartu tidak ditemukan.' });
      return;
    }

    res.json({ card: data });
  } catch (error) {
    console.error('[PATCH /api/cards/:id] Error:', error);
    res.status(500).json({ error: 'Gagal memperbarui kartu.' });
  }
});

router.delete('/:id', async (req: Request, res: Response) => {
  try {
    const { error } = await supabaseAdmin
      .from('cards')
      .delete()
      .eq('id', req.params.id)
      .eq('user_id', req.user!.id);

    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }

    res.json({ deleted: true });
  } catch (error) {
    console.error('[DELETE /api/cards/:id] Error:', error);
    res.status(500).json({ error: 'Gagal menghapus kartu.' });
  }
});

const recallResultSchema = z.object({
  mode: z.enum(['daily_review', 'dictionary_review']),
  had_failed_in_session: z.boolean(),
  is_final_pass: z.boolean(),
});

async function updateStreakForRecall(userId: string): Promise<number> {
  const { data: profile } = await supabaseAdmin
    .from('profiles')
    .select('streak_count, last_study_date')
    .eq('id', userId)
    .single();

  if (!profile) return 0;

  const today = getTodayIsoDate();
  const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

  if (profile.last_study_date === today) {
    return profile.streak_count;
  }

  const nextStreak =
    profile.last_study_date === yesterday ? (profile.streak_count || 0) + 1 : 1;

  await supabaseAdmin
    .from('profiles')
    .update({
      streak_count: nextStreak,
      last_study_date: today,
    })
    .eq('id', userId);

  return nextStreak;
}

/**
 * POST /api/cards/:id/recall-result
 * Menyimpan hasil Typing Active Recall:
 * - Kasus A (Demotion): Kartu Mastered yang gagal / klik "Lihat Jawaban" langsung
 *   diturunkan (`is_mastered = false`, `interval_days = 0`, `repetitions = 0`,
 *   `lapses + 1`, `next_review_date = NOW()`) agar kembali masuk Review Harian.
 * - Kasus B (Lolos Tanpa Lupa): Jalankan SRS SM-2 normal & promosikan `is_mastered = true`
 *   bila lolos dictionary_review atau memenuhi syarat mastery di daily_review.
 * - Kasus C (Sempat Lupa Lalu Akhirnya Benar): `is_mastered = false`, jadwalkan besok
 *   (atau pertahankan di review harian jika baru saja didemosi).
 */
router.post('/:id/recall-result', async (req: Request, res: Response) => {
  const parsed = recallResultSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: 'Input hasil recall tidak valid.',
      details: parsed.error.flatten().fieldErrors,
    });
    return;
  }

  const userId = req.user!.id;
  const cardId = String(req.params.id);
  const { mode, had_failed_in_session, is_final_pass } = parsed.data;

  try {
    const { data: rawCard, error: cardError } = await supabaseAdmin
      .from('cards')
      .select('*')
      .eq('id', cardId)
      .eq('user_id', userId)
      .single();

    if (cardError || !rawCard) {
      res.status(404).json({ error: 'Kartu tidak ditemukan.' });
      return;
    }

    const card = rawCard as Card;
    const wasMastered = resolveIsMastered(card);
    const now = new Date();
    const nowIso = now.toISOString();

    let updatePayload: Record<string, unknown> = {};
    let logRating: 'again' | 'hard' | 'good' = 'good';
    let demoted = false;

    if (wasMastered && had_failed_in_session) {
      // Kasus A — Demotion: Kartu Mastered yang lupa langsung kembali ke Review Harian
      demoted = true;
      logRating = 'again';
      updatePayload = {
        is_mastered: false,
        interval_days: 0,
        repetitions: 0,
        lapses: (card.lapses || 0) + 1,
        ease_factor: Math.max(1.3, Number(((card.ease_factor || 2.5) - 0.2).toFixed(2))),
        next_review_date: nowIso,
      };
    } else if (!is_final_pass && had_failed_in_session) {
      // Kartu belum mastered yang baru gagal (akan diulang di akhir antrean sesi)
      logRating = 'again';
      updatePayload = {
        is_mastered: false,
        lapses: (card.lapses || 0) + 1,
      };
    } else if (!had_failed_in_session && is_final_pass) {
      // Kasus B — Lolos Tanpa Lupa
      const sm2 = calculateSM2(
        {
          interval_days: card.interval_days,
          ease_factor: card.ease_factor,
          repetitions: card.repetitions,
          lapses: card.lapses,
        },
        'good',
        now
      );

      const shouldMaster =
        mode === 'dictionary_review' ||
        wasMastered ||
        sm2.repetitions >= 2;

      logRating = 'good';
      updatePayload = {
        is_mastered: shouldMaster,
        interval_days: sm2.interval_days,
        ease_factor: sm2.ease_factor,
        repetitions: sm2.repetitions,
        lapses: sm2.lapses,
        next_review_date: sm2.next_review_date,
      };
    } else {
      // Kasus C — Sempat lupa di sesi ini, lalu akhirnya berhasil menjawab benar
      // Jika kartu baru saja didemosi (interval_days === 0 & next_review_date <= now),
      // biarkan tetap due hari ini agar muncul di Review Harian.
      const isAlreadyDueFromDemotion =
        mode === 'dictionary_review' &&
        (card.interval_days || 0) === 0 &&
        (card.repetitions || 0) === 0 &&
        new Date(card.next_review_date).getTime() <= now.getTime();

      const tomorrowIso = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();
      logRating = 'hard';
      updatePayload = {
        is_mastered: false,
        interval_days: isAlreadyDueFromDemotion ? 0 : 1,
        repetitions: 0,
        lapses: isAlreadyDueFromDemotion ? card.lapses || 0 : (card.lapses || 0) + 1,
        next_review_date: isAlreadyDueFromDemotion ? nowIso : tomorrowIso,
      };
    }

    let updateRes = await supabaseAdmin
      .from('cards')
      .update(updatePayload)
      .eq('id', cardId)
      .eq('user_id', userId)
      .select('*')
      .single();

    // Fallback aman jika kolom is_mastered belum dimigrasi di Supabase
    if (updateRes.error && updateRes.error.message.includes('is_mastered')) {
      const { is_mastered: _ignored, ...fallbackPayload } = updatePayload;
      updateRes = await supabaseAdmin
        .from('cards')
        .update(fallbackPayload)
        .eq('id', cardId)
        .eq('user_id', userId)
        .select('*')
        .single();
    }

    if (updateRes.error) {
      res.status(500).json({ error: updateRes.error.message });
      return;
    }

    const [, streakCount] = await Promise.all([
      supabaseAdmin.from('review_logs').insert({
        user_id: userId,
        card_id: cardId,
        rating: logRating,
      }),
      updateStreakForRecall(userId),
    ]);

    res.json({
      card: updateRes.data,
      demoted,
      streak_count: streakCount,
    });
  } catch (error) {
    console.error('[POST /api/cards/:id/recall-result] Error:', error);
    res.status(500).json({ error: 'Gagal menyimpan hasil Typing Recall.' });
  }
});

function mergeUniqueSynonyms(existing: unknown, additions: string[]): string[] {
  const set = new Set<string>();
  const list: string[] = [];

  if (Array.isArray(existing)) {
    for (const item of existing) {
      if (typeof item === 'string') {
        const norm = item.trim().toLowerCase();
        if (norm && !set.has(norm)) {
          set.add(norm);
          list.push(norm);
        }
      }
    }
  }

  for (const add of additions) {
    const norm = add.trim().toLowerCase();
    if (norm && !set.has(norm)) {
      set.add(norm);
      list.push(norm);
    }
  }

  return list.slice(0, 30);
}

async function appendSynonymToCardAndCache(
  cardId: string,
  userId: string,
  word: string,
  existingAccepted: unknown,
  newSynonym: string
): Promise<string[]> {
  const updatedList = mergeUniqueSynonyms(existingAccepted, [newSynonym]);

  const cardUpdate = await supabaseAdmin
    .from('cards')
    .update({ accepted_meanings_id: updatedList })
    .eq('id', cardId)
    .eq('user_id', userId);

  if (cardUpdate.error && !cardUpdate.error.message.includes('accepted_meanings_id')) {
    console.error('[Self-Learning] Gagal update cards.accepted_meanings_id:', cardUpdate.error);
  }

  // Self-Learning Global Cache: jika kata ada di vocab_cache, ikut perkaya accepted_meanings_id
  const normalizedWord = word.trim().toLowerCase();
  const { data: cacheRow } = await supabaseAdmin
    .from('vocab_cache')
    .select('word, accepted_meanings_id')
    .eq('word', normalizedWord)
    .maybeSingle();

  if (cacheRow) {
    const mergedCacheList = mergeUniqueSynonyms(cacheRow.accepted_meanings_id, [
      newSynonym,
    ]);
    await supabaseAdmin
      .from('vocab_cache')
      .update({ accepted_meanings_id: mergedCacheList })
      .eq('word', normalizedWord);
  }

  return updatedList;
}

const evaluateAnswerSchema = z.object({
  user_input: z.string().trim().min(1, 'Jawaban tidak boleh kosong').max(200),
});

/**
 * POST /api/cards/:id/evaluate-answer (Lapis 2 AI Semantic Judge + Self-Learning)
 */
router.post('/:id/evaluate-answer', async (req: Request, res: Response) => {
  const parsed = evaluateAnswerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Input jawaban tidak valid.' });
    return;
  }

  const userId = req.user!.id;
  const cardId = String(req.params.id);
  const { user_input } = parsed.data;

  try {
    const [cardRes, settings] = await Promise.all([
      supabaseAdmin
        .from('cards')
        .select('id, word, meaning_id, accepted_meanings_id')
        .eq('id', cardId)
        .eq('user_id', userId)
        .single(),
      getAppSettings(),
    ]);

    let cardData: {
      id: string;
      word: string;
      meaning_id: string;
      accepted_meanings_id?: unknown;
    } | null = cardRes.data;

    if (
      cardRes.error &&
      cardRes.error.message.includes('accepted_meanings_id')
    ) {
      const fallbackCard = await supabaseAdmin
        .from('cards')
        .select('id, word, meaning_id')
        .eq('id', cardId)
        .eq('user_id', userId)
        .single();
      cardData = fallbackCard.data;
    }

    if (!cardData) {
      res.status(404).json({ error: 'Kartu tidak ditemukan.' });
      return;
    }

    // Hormati AI Kill Switch
    if (!settings.ai_enabled) {
      res.json({
        verdict: 'wrong',
        correction: cardData.meaning_id,
        reason_id: 'Fitur AI sedang dalam pemeliharaan sementara.',
        ai_unavailable: true,
        updated_accepted_meanings: Array.isArray(cardData.accepted_meanings_id)
          ? cardData.accepted_meanings_id
          : [],
      });
      return;
    }

    const userProfile = await getOrResetProfile(userId);
    const runtimeConfig = resolveAiRuntimeConfig(
      settings,
      userProfile.encrypted_gemini_api_key
    );

    const evaluation = await requestAIEvaluateAnswer(
      cardData.word,
      cardData.meaning_id,
      user_input,
      runtimeConfig
    );

    let updatedAcceptedMeanings = mergeUniqueSynonyms(
      cardData.accepted_meanings_id,
      []
    );

    // Self-Learning: jika AI menyatakan synonym -> simpan permanen ke cards & vocab_cache
    if (evaluation.verdict === 'synonym') {
      updatedAcceptedMeanings = await appendSynonymToCardAndCache(
        cardId,
        userId,
        cardData.word,
        cardData.accepted_meanings_id,
        user_input
      );
    }

    await logAiUsage(userId, 'evaluate_answer', false);

    res.json({
      verdict: evaluation.verdict,
      correction: evaluation.correction,
      reason_id: evaluation.reason_id,
      updated_accepted_meanings: updatedAcceptedMeanings,
    });
  } catch (error) {
    console.error(
      '[POST /api/cards/:id/evaluate-answer] Error:',
      error instanceof Error ? error.message : 'Unknown error'
    );
    res.json({
      verdict: 'wrong',
      correction: null,
      reason_id: 'AI evaluator tidak dapat dihubungi saat ini.',
      ai_unavailable: true,
      updated_accepted_meanings: [],
    });
  }
});

const addSynonymSchema = z.object({
  synonym: z.string().trim().min(1, 'Sinonim tidak boleh kosong').max(120),
});

/**
 * POST /api/cards/:id/add-synonym (User Override — "Jawaban saya benar")
 */
router.post('/:id/add-synonym', async (req: Request, res: Response) => {
  const parsed = addSynonymSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Input sinonim tidak valid.' });
    return;
  }

  const userId = req.user!.id;
  const cardId = String(req.params.id);

  try {
    let cardRes = await supabaseAdmin
      .from('cards')
      .select('id, word, accepted_meanings_id')
      .eq('id', cardId)
      .eq('user_id', userId)
      .single();

    if (
      cardRes.error &&
      cardRes.error.message.includes('accepted_meanings_id')
    ) {
      const fallbackCard = await supabaseAdmin
        .from('cards')
        .select('id, word')
        .eq('id', cardId)
        .eq('user_id', userId)
        .single();
      cardRes = {
        ...fallbackCard,
        data: fallbackCard.data
          ? { ...fallbackCard.data, accepted_meanings_id: [] }
          : null,
      } as typeof cardRes;
    }

    if (cardRes.error || !cardRes.data) {
      res.status(404).json({ error: 'Kartu tidak ditemukan.' });
      return;
    }

    const updatedAcceptedMeanings = await appendSynonymToCardAndCache(
      cardId,
      userId,
      cardRes.data.word,
      cardRes.data.accepted_meanings_id,
      parsed.data.synonym
    );

    res.json({
      updated_accepted_meanings: updatedAcceptedMeanings,
    });
  } catch (error) {
    console.error('[POST /api/cards/:id/add-synonym] Error:', error);
    res.status(500).json({ error: 'Gagal menyimpan sinonim ke kartu.' });
  }
});

export default router;
