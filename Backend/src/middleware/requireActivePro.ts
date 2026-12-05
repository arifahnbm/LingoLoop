import { Request, Response, NextFunction } from 'express';
import { getOrResetProfile } from '../services/quota';
import { getEffectivePlan } from '../utils/planGuard';
import { UserPlan } from '../types/models';

export type ProAccessCode = 'PRO_ACTIVE' | 'PRO_REQUIRED' | 'SUBSCRIPTION_EXPIRED';

export interface ProAccessStatus {
  is_pro: boolean;
  plan: UserPlan;
  plan_expires_at: string | null;
  code: ProAccessCode;
  message: string;
}

/**
 * Mengevaluasi status langganan Pro user langsung dari database (termasuk lazy auto-expiry).
 * Membedakan user yang belum pernah Pro (`PRO_REQUIRED`) dan user yang masa Pro-nya habis (`SUBSCRIPTION_EXPIRED`).
 */
export async function evaluateProAccess(userId: string): Promise<ProAccessStatus> {
  const profile = await getOrResetProfile(userId);
  const effectivePlan = getEffectivePlan(profile);

  if (effectivePlan === 'pro') {
    return {
      is_pro: true,
      plan: 'pro',
      plan_expires_at: profile.plan_expires_at || null,
      code: 'PRO_ACTIVE',
      message: 'Langganan LingoLoop Pro aktif.',
    };
  }

  const expiresMs = profile.plan_expires_at
    ? new Date(profile.plan_expires_at).getTime()
    : NaN;
  const isExpired = !Number.isNaN(expiresMs) && expiresMs <= Date.now();

  if (isExpired) {
    return {
      is_pro: false,
      plan: 'free',
      plan_expires_at: profile.plan_expires_at || null,
      code: 'SUBSCRIPTION_EXPIRED',
      message:
        'Masa aktif LingoLoop Pro Anda telah berakhir. Perpanjang paket Pro di dashboard untuk kembali menggunakan fitur ini.',
    };
  }

  return {
    is_pro: false,
    plan: 'free',
    plan_expires_at: null,
    code: 'PRO_REQUIRED',
    message:
      'Fitur ini khusus pengguna LingoLoop Pro. Silakan upgrade paket Anda di dashboard.',
  };
}

/**
 * Middleware Express untuk mengunci endpoint khusus pengguna Pro aktif.
 * Mengembalikan HTTP 403 Forbidden dengan kode error `PRO_REQUIRED` atau `SUBSCRIPTION_EXPIRED`.
 */
export async function requireActivePro(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  if (!req.user?.id) {
    res.status(401).json({ error: 'Token autentikasi tidak ditemukan.' });
    return;
  }

  try {
    const access = await evaluateProAccess(req.user.id);
    if (!access.is_pro) {
      res.status(403).json({
        error: access.message,
        code: access.code,
        plan: access.plan,
        plan_expires_at: access.plan_expires_at,
      });
      return;
    }

    next();
  } catch (error) {
    console.error('[requireActivePro] Error:', error);
    res.status(500).json({ error: 'Gagal memverifikasi status langganan Pro.' });
  }
}
