'use client';

import React, { useRef, useState } from 'react';
import {
  CheckCircle2,
  Crown,
  Download,
  FileArchive,
  Film,
  MessageCircle,
  Play,
  Save,
  Trash2,
  Upload,
} from 'lucide-react';
import { TactileButton } from '@/components/ui/TactileButton';
import { lingoloopApi, uploadFileToSignedUrl } from '@/lib/api';
import { ProAssetType, SafeAppSettings } from '@/types/lingoloop';

interface ProAssetsSettingsTabProps {
  settings: SafeAppSettings | null;
  whatsappNumber: string;
  setWhatsappNumber: (value: string) => void;
  proPriceIdr: number;
  setProPriceIdr: (value: number) => void;
  onSettingsUpdated: (nextSettings: SafeAppSettings) => void;
  showToast: (type: 'success' | 'error', text: string) => void;
}

const MAX_EXTENSION_BYTES = 50 * 1024 * 1024; // 50 MB
const MAX_VIDEO_BYTES = 200 * 1024 * 1024; // 200 MB
const WA_NUMBER_REGEX = /^[1-9][0-9]{7,15}$/;

function formatRupiah(amount: number): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(amount || 0);
}

function formatFileSize(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return '-';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatDateTimeId(iso: string | null | undefined): string {
  if (!iso) return '-';
  return new Date(iso).toLocaleString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function ProAssetsSettingsTab({
  settings,
  whatsappNumber,
  setWhatsappNumber,
  proPriceIdr,
  setProPriceIdr,
  onSettingsUpdated,
  showToast,
}: ProAssetsSettingsTabProps) {
  const [savingProConfig, setSavingProConfig] = useState(false);
  const [waError, setWaError] = useState('');

  const [uploadingType, setUploadingType] = useState<ProAssetType | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [deletingType, setDeletingType] = useState<ProAssetType | null>(null);

  const [previewVideoUrl, setPreviewVideoUrl] = useState<string | null>(null);
  const [previewVideoMime, setPreviewVideoMime] = useState<string>('video/mp4');
  const [loadingPreview, setLoadingPreview] = useState<ProAssetType | null>(null);

  const extensionInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);

  const handleSaveProConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedWa = whatsappNumber.trim();

    if (!WA_NUMBER_REGEX.test(trimmedWa)) {
      const msg =
        'Nomor WhatsApp harus berupa 8-16 digit angka format internasional tanpa tanda +, spasi, atau angka 0 di depan (contoh: 628123456789).';
      setWaError(msg);
      showToast('error', msg);
      return;
    }

    setWaError('');
    setSavingProConfig(true);
    try {
      const res = await lingoloopApi.updateAdminSettings({
        whatsapp_admin_number: trimmedWa,
        pro_price_idr: Number(proPriceIdr),
      });
      onSettingsUpdated(res.settings);
      showToast('success', 'Pengaturan WhatsApp Admin & Harga Pro berhasil disimpan!');
    } catch (err) {
      showToast(
        'error',
        err instanceof Error ? err.message : 'Gagal menyimpan pengaturan Paket Pro.'
      );
    } finally {
      setSavingProConfig(false);
    }
  };

  const handleFileSelected = async (
    assetType: ProAssetType,
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = event.target.files?.[0];
    // Reset input agar file dengan nama sama tetap bisa dipilih ulang
    event.target.value = '';
    if (!file) return;

    const lowerName = file.name.toLowerCase();

    if (assetType === 'extension') {
      if (!lowerName.endsWith('.zip')) {
        showToast('error', 'File browser extension wajib berformat .zip.');
        return;
      }
      if (file.size <= 0 || file.size > MAX_EXTENSION_BYTES) {
        showToast('error', 'Ukuran file .zip maksimal 50 MB.');
        return;
      }
    } else {
      if (
        !lowerName.endsWith('.mp4') &&
        !lowerName.endsWith('.webm') &&
        !lowerName.endsWith('.mov')
      ) {
        showToast('error', 'Video tutorial wajib berformat .mp4, .webm, atau .mov.');
        return;
      }
      if (file.size <= 0 || file.size > MAX_VIDEO_BYTES) {
        showToast('error', 'Ukuran video tutorial maksimal 200 MB.');
        return;
      }
    }

    setUploadingType(assetType);
    setUploadProgress(0);

    try {
      const ticket = await lingoloopApi.requestAdminAssetUploadUrl({
        asset_type: assetType,
        file_name: file.name,
        content_type: file.type,
        file_size: file.size,
      });

      await uploadFileToSignedUrl(
        ticket.signed_url,
        file,
        ticket.resolved_mime,
        (percent) => setUploadProgress(percent)
      );

      const confirmed = await lingoloopApi.confirmAdminAssetUpload({
        asset_type: assetType,
        path: ticket.path,
        file_name: file.name,
        file_size: file.size,
        content_type: ticket.resolved_mime,
      });

      onSettingsUpdated(confirmed.settings);
      if (assetType === 'tutorial_video') {
        setPreviewVideoUrl(null);
      }
      showToast(
        'success',
        assetType === 'extension'
          ? 'File browser extension (.zip) berhasil diunggah & diperbarui!'
          : 'Video tutorial berhasil diunggah & diperbarui!'
      );
    } catch (err) {
      showToast(
        'error',
        err instanceof Error ? err.message : 'Gagal mengunggah file aset.'
      );
    } finally {
      setUploadingType(null);
      setUploadProgress(0);
    }
  };

  const handlePreviewAsset = async (assetType: ProAssetType) => {
    setLoadingPreview(assetType);
    try {
      const res = await lingoloopApi.getAdminAssetPreviewUrl(assetType);
      if (assetType === 'extension') {
        const anchor = document.createElement('a');
        anchor.href = res.url;
        anchor.download = res.file_name || 'lingoloop-extension.zip';
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
      } else {
        setPreviewVideoUrl(res.url);
        setPreviewVideoMime(res.mime_type || 'video/mp4');
      }
    } catch (err) {
      showToast(
        'error',
        err instanceof Error ? err.message : 'Gagal memuat pratinjau aset.'
      );
    } finally {
      setLoadingPreview(null);
    }
  };

  const handleDeleteAsset = async (assetType: ProAssetType) => {
    const label =
      assetType === 'extension' ? 'file browser extension (.zip)' : 'video tutorial';
    const confirmed = window.confirm(
      `Hapus ${label} saat ini dari server? Pengguna Pro tidak akan bisa mengaksesnya sampai Anda mengunggah file baru.`
    );
    if (!confirmed) return;

    setDeletingType(assetType);
    try {
      const res = await lingoloopApi.deleteAdminAsset(assetType);
      onSettingsUpdated(res.settings);
      if (assetType === 'tutorial_video') {
        setPreviewVideoUrl(null);
      }
      showToast('success', `${label} berhasil dihapus.`);
    } catch (err) {
      showToast(
        'error',
        err instanceof Error ? err.message : `Gagal menghapus ${label}.`
      );
    } finally {
      setDeletingType(null);
    }
  };

  const isWaValid = WA_NUMBER_REGEX.test(whatsappNumber.trim());

  return (
    <div className="space-y-6">
      {/* 1. Nomor WhatsApp Admin & Harga Paket Pro */}
      <form onSubmit={handleSaveProConfig} className="tactile-card p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-sm">
              <MessageCircle className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                Transaksi WhatsApp & Harga Paket Pro
              </h2>
              <p className="text-xs font-medium text-slate-500">
                Nomor WhatsApp dan harga ini langsung ditampilkan di dashboard pengguna gratis saat
                mengklik CTA Langganan Pro.
              </p>
            </div>
          </div>

          <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700">
            <Crown className="h-3.5 w-3.5" />
            Harga Aktif: {formatRupiah(proPriceIdr)} / bulan
          </span>
        </div>

        <div className="mt-5 grid gap-5 md:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-500">
              Nomor WhatsApp Admin (Format Internasional tanpa +)
            </label>
            <input
              type="text"
              inputMode="numeric"
              required
              value={whatsappNumber}
              onChange={(e) => {
                setWhatsappNumber(e.target.value);
                if (waError) setWaError('');
              }}
              placeholder="628123456789"
              className={`w-full rounded-xl border bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 ${
                waError || (whatsappNumber && !isWaValid)
                  ? 'border-rose-300 focus:border-rose-500 focus:ring-rose-500/20'
                  : 'border-slate-200 focus:border-indigo-500 focus:ring-indigo-500/20'
              }`}
            />
            {waError || (whatsappNumber && !isWaValid) ? (
              <p className="mt-1.5 text-xs font-semibold text-rose-600">
                {waError ||
                  'Format harus 8–16 digit angka diawali kode negara tanpa tanda + atau 0 (contoh: 628123456789).'}
              </p>
            ) : (
              <p className="mt-1.5 text-xs font-medium text-slate-500">
                Contoh: <code className="rounded bg-slate-100 px-1 py-0.5">628123456789</code>.
                Link WA:{' '}
                <span className="font-semibold text-emerald-700">
                  https://wa.me/{whatsappNumber.trim() || '...'}
                </span>
              </p>
            )}
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-500">
              Harga Paket Pro (Rp / Bulan)
            </label>
            <input
              type="number"
              min={0}
              step={1000}
              required
              value={proPriceIdr}
              onChange={(e) => setProPriceIdr(Number(e.target.value))}
              className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            />
            <p className="mt-1.5 text-xs font-semibold text-indigo-600">
              Tampilan di Modal Pro: {formatRupiah(proPriceIdr)}
            </p>
          </div>
        </div>

        <div className="mt-5 flex justify-end">
          <TactileButton
            type="submit"
            variant="primary"
            size="md"
            disabled={savingProConfig}
          >
            <Save className="h-4 w-4" />
            {savingProConfig ? 'Menyimpan...' : 'Simpan Pengaturan WA & Harga'}
          </TactileButton>
        </div>
      </form>

      {/* 2. Upload Browser Extension (.zip) & Video Tutorial */}
      <div className="grid gap-6 lg:grid-cols-2">
        {/* Card A: File Extension (.zip) */}
        <section className="tactile-card flex flex-col justify-between p-6">
          <div>
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
                  <FileArchive className="h-5 w-5" />
                </span>
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    File Browser Extension (.zip)
                  </h3>
                  <p className="text-xs font-medium text-slate-500">
                    Hanya dapat diunduh oleh user Pro melalui endpoint terproteksi.
                  </p>
                </div>
              </div>

              {settings?.extension_file_name ? (
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Tersedia
                </span>
              ) : (
                <span className="inline-flex shrink-0 items-center rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-500">
                  Belum Diupload
                </span>
              )}
            </div>

            <div className="mt-5 rounded-xl border border-slate-200/80 bg-slate-50/80 p-4">
              {settings?.extension_file_name ? (
                <div className="space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-500">Nama File:</span>
                    <span className="truncate font-mono font-bold text-slate-900">
                      {settings.extension_file_name}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-500">Ukuran:</span>
                    <span className="font-semibold text-slate-700">
                      {formatFileSize(settings.extension_file_size)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-500">Terakhir Di-update:</span>
                    <span className="font-semibold text-indigo-700">
                      {formatDateTimeId(settings.extension_updated_at)}
                    </span>
                  </div>
                </div>
              ) : (
                <p className="text-center text-xs font-medium text-slate-500">
                  Belum ada file <code className="font-mono">.zip</code> yang diunggah. Unggah build
                  extension terbaru Anda di bawah ini.
                </p>
              )}
            </div>

            {uploadingType === 'extension' && (
              <div className="mt-4 space-y-1.5">
                <div className="flex items-center justify-between text-xs font-semibold text-indigo-700">
                  <span>Mengunggah extension (.zip)...</span>
                  <span>{uploadProgress}%</span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-indigo-100">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-violet-600 to-blue-600 transition-all duration-200"
                    style={{ width: `${uploadProgress}%` }}
                  />
                </div>
              </div>
            )}
          </div>

          <div className="mt-5">
            <input
              ref={extensionInputRef}
              type="file"
              accept=".zip,application/zip,application/x-zip-compressed"
              className="hidden"
              onChange={(e) => handleFileSelected('extension', e)}
            />

            <div className="flex flex-wrap items-center gap-2.5">
              <TactileButton
                type="button"
                variant="primary"
                size="sm"
                disabled={uploadingType !== null || deletingType !== null}
                onClick={() => extensionInputRef.current?.click()}
              >
                <Upload className="h-4 w-4" />
                {settings?.extension_file_name ? 'Ganti File .zip' : 'Upload File .zip'}
              </TactileButton>

              {settings?.extension_file_name && (
                <>
                  <TactileButton
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={loadingPreview !== null || uploadingType !== null}
                    onClick={() => handlePreviewAsset('extension')}
                  >
                    <Download className="h-4 w-4" />
                    {loadingPreview === 'extension' ? 'Menyiapkan...' : 'Test Unduh'}
                  </TactileButton>

                  <button
                    type="button"
                    disabled={deletingType !== null || uploadingType !== null}
                    onClick={() => handleDeleteAsset('extension')}
                    title="Hapus file extension"
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-rose-600 transition-colors hover:border-rose-200 hover:bg-rose-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Hapus
                  </button>
                </>
              )}
            </div>
            <p className="mt-2.5 text-[11px] font-medium text-slate-400">
              Format yang didukung: <code className="font-mono">.zip</code> (Maks. 50 MB).
            </p>
          </div>
        </section>

        {/* Card B: Video Tutorial */}
        <section className="tactile-card flex flex-col justify-between p-6">
          <div>
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
                  <Film className="h-5 w-5" />
                </span>
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    Video Tutorial Pemasangan
                  </h3>
                  <p className="text-xs font-medium text-slate-500">
                    Ditampilkan di video player khusus dashboard pengguna Pro.
                  </p>
                </div>
              </div>

              {settings?.tutorial_video_name ? (
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Tersedia
                </span>
              ) : (
                <span className="inline-flex shrink-0 items-center rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-500">
                  Belum Diupload
                </span>
              )}
            </div>

            <div className="mt-5 rounded-xl border border-slate-200/80 bg-slate-50/80 p-4">
              {settings?.tutorial_video_name ? (
                <div className="space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-500">Nama File:</span>
                    <span className="truncate font-mono font-bold text-slate-900">
                      {settings.tutorial_video_name}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-500">Ukuran:</span>
                    <span className="font-semibold text-slate-700">
                      {formatFileSize(settings.tutorial_video_size)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-500">Terakhir Di-update:</span>
                    <span className="font-semibold text-indigo-700">
                      {formatDateTimeId(settings.tutorial_video_updated_at)}
                    </span>
                  </div>
                </div>
              ) : (
                <p className="text-center text-xs font-medium text-slate-500">
                  Belum ada video tutorial yang diunggah. Unggah video panduan cara pasang &
                  pakai extension.
                </p>
              )}
            </div>

            {uploadingType === 'tutorial_video' && (
              <div className="mt-4 space-y-1.5">
                <div className="flex items-center justify-between text-xs font-semibold text-blue-700">
                  <span>Mengunggah video tutorial...</span>
                  <span>{uploadProgress}%</span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-blue-100">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-indigo-600 to-blue-600 transition-all duration-200"
                    style={{ width: `${uploadProgress}%` }}
                  />
                </div>
              </div>
            )}

            {previewVideoUrl && (
              <div className="mt-4 overflow-hidden rounded-xl border border-slate-200 bg-slate-950">
                <video
                  src={previewVideoUrl}
                  controls
                  playsInline
                  className="aspect-video w-full"
                >
                  <source src={previewVideoUrl} type={previewVideoMime} />
                  Browser Anda tidak mendukung pemutar video HTML5.
                </video>
              </div>
            )}
          </div>

          <div className="mt-5">
            <input
              ref={videoInputRef}
              type="file"
              accept=".mp4,.webm,.mov,video/mp4,video/webm,video/quicktime"
              className="hidden"
              onChange={(e) => handleFileSelected('tutorial_video', e)}
            />

            <div className="flex flex-wrap items-center gap-2.5">
              <TactileButton
                type="button"
                variant="primary"
                size="sm"
                disabled={uploadingType !== null || deletingType !== null}
                onClick={() => videoInputRef.current?.click()}
              >
                <Upload className="h-4 w-4" />
                {settings?.tutorial_video_name ? 'Ganti Video' : 'Upload Video'}
              </TactileButton>

              {settings?.tutorial_video_name && (
                <>
                  <TactileButton
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={loadingPreview !== null || uploadingType !== null}
                    onClick={() => {
                      if (previewVideoUrl) {
                        setPreviewVideoUrl(null);
                      } else {
                        handlePreviewAsset('tutorial_video');
                      }
                    }}
                  >
                    <Play className="h-4 w-4" />
                    {loadingPreview === 'tutorial_video'
                      ? 'Memuat...'
                      : previewVideoUrl
                        ? 'Tutup Pratinjau'
                        : 'Putar Pratinjau'}
                  </TactileButton>

                  <button
                    type="button"
                    disabled={deletingType !== null || uploadingType !== null}
                    onClick={() => handleDeleteAsset('tutorial_video')}
                    title="Hapus video tutorial"
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-rose-600 transition-colors hover:border-rose-200 hover:bg-rose-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Hapus
                  </button>
                </>
              )}
            </div>
            <p className="mt-2.5 text-[11px] font-medium text-slate-400">
              Format yang didukung: <code className="font-mono">.mp4</code>,{' '}
              <code className="font-mono">.webm</code>, atau{' '}
              <code className="font-mono">.mov</code> (Maks. 200 MB).
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}
