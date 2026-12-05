'use client';

import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Check,
  Chrome,
  Crown,
  ExternalLink,
  MessageCircle,
  Sparkles,
  Video,
  X,
  Zap,
} from 'lucide-react';
import { PublicAppConfig } from '@/types/lingoloop';

interface ProUpgradeSectionProps {
  userName: string;
  userEmail: string;
  publicConfig: PublicAppConfig | null;
}

function formatRupiah(amount: number): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(amount || 0);
}

export function ProUpgradeSection({
  userName,
  userEmail,
  publicConfig,
}: ProUpgradeSectionProps) {
  const [isModalOpen, setIsModalOpen] = useState(false);

  useEffect(() => {
    if (!isModalOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsModalOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isModalOpen]);

  const proPrice = publicConfig?.pro_price_idr ?? 29000;
  const waNumber = (publicConfig?.whatsapp_admin_number || '6281234567890').replace(/\D/g, '');
  const freeAutofillLimit = publicConfig?.free_autofill_daily_limit ?? 5;
  const freeStoryLimit = publicConfig?.free_story_weekly_limit ?? 1;

  const cleanName = userName?.trim() || 'Pengguna LingoLoop';
  const cleanEmail = userEmail?.trim() || '-';

  const whatsappMessage = [
    'Halo Admin LingoLoop, saya ingin berlangganan paket *LingoLoop Pro*.',
    '',
    'Berikut detail akun saya untuk verifikasi:',
    `- Nama: ${cleanName}`,
    `- Email: ${cleanEmail}`,
    '',
    'Mohon informasi pembayaran dan aktivasi akun Pro. Terima kasih!',
  ].join('\n');

  const whatsappUrl = `https://wa.me/${waNumber}?text=${encodeURIComponent(whatsappMessage)}`;

  const proBenefits = [
    {
      icon: Zap,
      title: 'Akses AI Jauh Lebih Tinggi',
      desc: `Nikmati batas wajar harian AI Auto-Fill & Contextual Micro-Stories jauh di atas kuota Gratis (${freeAutofillLimit}x/hari & ${freeStoryLimit} cerita/minggu).`,
    },
    {
      icon: Chrome,
      title: 'Akses Eksklusif Browser Extension (.zip)',
      desc: 'Tangkap dan simpan kosa kata bahasa Inggris beserta konteks kalimat langsung dari artikel, berita, atau website favoritmu.',
    },
    {
      icon: Video,
      title: 'Video Tutorial Pemasangan Lengkap',
      desc: 'Panduan video langkah demi langkah memasang dan memaksimalkan Browser Extension langsung dari dashboard Pro.',
    },
  ];

  return (
    <>
      {/* Card Promosi Menarik (Kuning Keemasan) di Dashboard User Gratis */}
      <section className="relative overflow-hidden rounded-2xl border border-amber-300/90 bg-gradient-to-r from-amber-50 via-yellow-50/80 to-amber-100/70 p-5 shadow-[0_8px_28px_-12px_rgba(245,158,11,0.4)] sm:p-6">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-10 -top-10 h-36 w-36 rounded-full bg-amber-300/25 blur-2xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-10 left-1/3 h-28 w-28 rounded-full bg-yellow-300/20 blur-2xl"
        />

        <div className="relative flex flex-col justify-between gap-4 md:flex-row md:items-center">
          <div className="flex items-start gap-3.5 sm:items-center">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-amber-400 via-amber-500 to-orange-500 text-white shadow-md shadow-amber-500/30 ring-2 ring-amber-200/80">
              <Crown className="h-6 w-6" />
            </div>

            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-100/90 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-amber-900">
                  <Sparkles className="h-3 w-3 text-amber-600" />
                  LingoLoop Pro
                </span>
                <span className="rounded-full bg-white/80 px-2.5 py-0.5 text-xs font-bold text-amber-800 ring-1 ring-amber-200/80">
                  Mulai {formatRupiah(proPrice)} / bulan
                </span>
              </div>
              <h2 className="mt-1.5 text-base font-extrabold tracking-tight text-slate-900 sm:text-lg">
                Belajar lebih cepat dengan kuota AI tinggi & Browser Extension
              </h2>
              <p className="mt-0.5 text-xs font-medium text-slate-700 sm:text-sm">
                Simpan kosa kata langsung saat browsing + akses AI Auto-Fill dan Micro-Stories
                lebih leluasa.
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center">
            <button
              type="button"
              onClick={() => setIsModalOpen(true)}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-amber-500 via-amber-600 to-orange-500 px-5 py-3 text-sm font-bold text-white shadow-md shadow-amber-500/30 transition-all duration-150 hover:from-amber-600 hover:via-orange-500 hover:to-orange-600 hover:shadow-lg hover:shadow-amber-500/35 active:scale-[0.99] focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 focus-visible:ring-offset-2 md:w-auto"
            >
              <Crown className="h-4 w-4" />
              Langganan Pro
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </section>

      {/* Modal Detail Paket Pro & CTA WhatsApp */}
      {isModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="pro-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm"
          onClick={() => setIsModalOpen(false)}
        >
          <div
            className="tactile-card relative max-h-[92vh] w-full max-w-lg overflow-y-auto p-6 sm:p-7"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setIsModalOpen(false)}
              aria-label="Tutup modal paket Pro"
              className="absolute right-4 top-4 rounded-xl p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-5 w-5" />
            </button>

            <div className="flex items-center gap-3">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-violet-600 via-indigo-600 to-blue-600 text-white shadow-md shadow-indigo-500/25">
                <Crown className="h-6 w-6" />
              </div>
              <div>
                <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-indigo-700">
                  Upgrade Akun
                </span>
                <h3
                  id="pro-modal-title"
                  className="mt-0.5 text-xl font-extrabold tracking-tight text-slate-900"
                >
                  Paket LingoLoop Pro
                </h3>
              </div>
            </div>

            {/* Price Box */}
            <div className="mt-5 rounded-2xl border border-indigo-200/80 bg-gradient-to-br from-indigo-50/70 via-white to-blue-50/70 p-4 sm:p-5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <span className="text-3xl font-extrabold tracking-tight text-slate-900">
                    {formatRupiah(proPrice)}
                  </span>
                  <span className="ml-1.5 text-sm font-semibold text-slate-500">/ bulan</span>
                </div>
                <span className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-700">
                  Aktivasi Instan via Admin
                </span>
              </div>
              <p className="mt-1.5 text-xs font-medium text-slate-600">
                Tersedia juga pilihan durasi 1 Tahun dan Lifetime saat konfirmasi dengan Admin.
              </p>
            </div>

            {/* Benefits */}
            <div className="mt-5 space-y-3.5">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Keuntungan yang Anda Dapatkan
              </p>
              {proBenefits.map((benefit) => {
                const Icon = benefit.icon;
                return (
                  <div
                    key={benefit.title}
                    className="flex items-start gap-3 rounded-xl border border-slate-100 bg-slate-50/70 p-3.5"
                  >
                    <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-indigo-100 text-indigo-700">
                      <Icon className="h-4 w-4" />
                    </span>
                    <div>
                      <p className="text-sm font-bold text-slate-900">{benefit.title}</p>
                      <p className="mt-0.5 text-xs font-medium leading-relaxed text-slate-600">
                        {benefit.desc}
                      </p>
                    </div>
                  </div>
                );
              })}

              <div className="flex items-center gap-2 pt-1 text-xs font-medium text-slate-600">
                <Check className="h-4 w-4 shrink-0 text-emerald-600" />
                <span>
                  Termasuk seluruh fitur Paket Gratis (Unlimited Deck, SRS SM-2, Audio US & UK).
                </span>
              </div>
            </div>

            {/* Verification Info + WhatsApp CTA */}
            <div className="mt-6 space-y-3 border-t border-slate-100 pt-5">
              <div className="rounded-xl border border-slate-200/80 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600">
                <span className="font-semibold text-slate-800">Akun yang akan diverifikasi:</span>{' '}
                <span className="font-medium">{cleanName}</span> ({cleanEmail})
              </div>

              <a
                href={whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 px-5 py-3.5 text-sm font-bold text-white shadow-md shadow-emerald-500/20 transition-all hover:from-emerald-600 hover:to-teal-700 hover:shadow-lg"
              >
                <MessageCircle className="h-4 w-4" />
                Hubungi via WhatsApp
                <ExternalLink className="h-3.5 w-3.5 opacity-80" />
              </a>

              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="w-full rounded-xl py-2 text-xs font-semibold text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-700"
              >
                Nanti Saja
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
