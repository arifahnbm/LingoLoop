'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Chrome,
  Crown,
  Download,
  FileArchive,
  Film,
  RefreshCw,
} from 'lucide-react';
import { TactileButton } from '@/components/ui/TactileButton';
import { lingoloopApi } from '@/lib/api';
import { ProAssetsMetadata } from '@/types/lingoloop';

function formatFileSize(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return '-';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatDateId(iso: string | null | undefined): string {
  if (!iso) return '-';
  return new Date(iso).toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function ProExtensionSection() {
  const [assets, setAssets] = useState<ProAssetsMetadata | null>(null);
  const [loadingAssets, setLoadingAssets] = useState(true);
  const [assetsError, setAssetsError] = useState('');

  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState('');

  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [videoMime, setVideoMime] = useState<string>('video/mp4');
  const [loadingVideo, setLoadingVideo] = useState(false);
  const [videoError, setVideoError] = useState('');

  const loadVideoUrl = useCallback(async () => {
    setLoadingVideo(true);
    setVideoError('');
    try {
      const res = await lingoloopApi.getProTutorialVideoUrl();
      setVideoUrl(res.video_url);
      setVideoMime(res.mime_type || 'video/mp4');
    } catch (err) {
      setVideoError(
        err instanceof Error ? err.message : 'Gagal memuat video tutorial.'
      );
    } finally {
      setLoadingVideo(false);
    }
  }, []);

  const loadProAssets = useCallback(async () => {
    setLoadingAssets(true);
    setAssetsError('');
    try {
      const meta = await lingoloopApi.getProAssets();
      setAssets(meta);
      if (meta.has_tutorial_video) {
        await loadVideoUrl();
      } else {
        setVideoUrl(null);
      }
    } catch (err) {
      setAssetsError(
        err instanceof Error
          ? err.message
          : 'Gagal memuat informasi Browser Extension & Tutorial.'
      );
    } finally {
      setLoadingAssets(false);
    }
  }, [loadVideoUrl]);

  useEffect(() => {
    loadProAssets();
  }, [loadProAssets]);

  const handleDownloadExtension = async () => {
    setDownloading(true);
    setDownloadError('');
    try {
      const res = await lingoloopApi.getProExtensionDownloadUrl();
      const anchor = document.createElement('a');
      anchor.href = res.download_url;
      anchor.download = res.file_name || 'lingoloop-extension.zip';
      anchor.rel = 'noopener noreferrer';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
    } catch (err) {
      setDownloadError(
        err instanceof Error ? err.message : 'Gagal mengunduh file extension.'
      );
    } finally {
      setDownloading(false);
    }
  };

  return (
    <section className="tactile-card overflow-hidden border-indigo-200/80 bg-gradient-to-br from-white via-indigo-50/20 to-blue-50/30 p-5 sm:p-6">
      {/* Header */}
      <div className="flex flex-col justify-between gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-center">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-violet-600 via-indigo-600 to-blue-600 text-white shadow-sm shadow-indigo-500/20">
            <Chrome className="h-5 w-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-violet-600 to-blue-600 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">
                <Crown className="h-3 w-3" />
                Eksklusif Pro
              </span>
              <h2 className="text-lg font-extrabold tracking-tight text-slate-900">
                Browser Extension & Video Tutorial
              </h2>
            </div>
            <p className="mt-0.5 text-xs font-medium text-slate-500 sm:text-sm">
              Unduh extension versi terbaru dan ikuti panduan video untuk langsung menyimpan kosa
              kata saat membaca di browser.
            </p>
          </div>
        </div>
      </div>

      {loadingAssets ? (
        <div className="mt-5 grid gap-5 lg:grid-cols-12">
          <div className="h-52 animate-pulse rounded-2xl bg-slate-100 lg:col-span-5" />
          <div className="h-52 animate-pulse rounded-2xl bg-slate-100 lg:col-span-7" />
        </div>
      ) : assetsError ? (
        <div className="mt-5 flex flex-col items-start justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm font-medium text-rose-700 sm:flex-row sm:items-center">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{assetsError}</span>
          </div>
          <TactileButton type="button" variant="outline" size="sm" onClick={loadProAssets}>
            <RefreshCw className="h-3.5 w-3.5" />
            Coba Lagi
          </TactileButton>
        </div>
      ) : (
        <div className="mt-5 grid gap-6 lg:grid-cols-12">
          {/* Kolom Kiri: Unduh Extension (.zip) + Langkah Instalasi */}
          <div className="flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm lg:col-span-5">
            <div>
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
                  <FileArchive className="h-4 w-4" />
                </span>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Paket Browser Extension (.zip)
                  </h3>
                  <p className="text-xs font-medium text-slate-500">
                    Kompatibel dengan Google Chrome, Edge & Brave
                  </p>
                </div>
              </div>

              {assets?.has_extension ? (
                <div className="mt-4 space-y-1.5 rounded-xl border border-slate-100 bg-slate-50/80 p-3.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-500">File:</span>
                    <span className="truncate font-mono font-bold text-slate-900">
                      {assets.extension_file_name}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-500">Ukuran:</span>
                    <span className="font-semibold text-slate-700">
                      {formatFileSize(assets.extension_file_size)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-500">Update Terakhir:</span>
                    <span className="font-semibold text-indigo-700">
                      {formatDateId(assets.extension_updated_at)}
                    </span>
                  </div>
                </div>
              ) : (
                <div className="mt-4 rounded-xl border border-dashed border-slate-200 bg-slate-50 p-4 text-center text-xs font-medium text-slate-500">
                  File extension belum tersedia. Admin sedang menyiapkan build terbaru.
                </div>
              )}

              <ol className="mt-4 space-y-1.5 text-xs font-medium text-slate-600">
                <li>1. Unduh dan ekstrak file <code className="font-mono">.zip</code> di atas.</li>
                <li>2. Buka <code className="rounded bg-slate-100 px-1 py-0.5 font-mono">chrome://extensions</code> &amp; aktifkan <strong>Developer mode</strong>.</li>
                <li>3. Klik <strong>Load unpacked</strong> lalu pilih folder hasil ekstrak.</li>
              </ol>
            </div>

            <div className="mt-5 space-y-2">
              {downloadError && (
                <p className="text-xs font-semibold text-rose-600">{downloadError}</p>
              )}
              <TactileButton
                type="button"
                variant="primary"
                size="md"
                fullWidth
                disabled={!assets?.has_extension || downloading}
                onClick={handleDownloadExtension}
              >
                <Download className="h-4 w-4" />
                {downloading ? 'Menyiapkan Unduhan...' : 'Unduh Extension (.zip)'}
              </TactileButton>
            </div>
          </div>

          {/* Kolom Kanan: Video Player Tutorial */}
          <div className="flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm lg:col-span-7">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
                  <Film className="h-4 w-4" />
                </span>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Video Tutorial Pemasangan &amp; Penggunaan
                  </h3>
                  {assets?.tutorial_video_updated_at && (
                    <p className="text-xs font-medium text-slate-500">
                      Diperbarui {formatDateId(assets.tutorial_video_updated_at)}
                    </p>
                  )}
                </div>
              </div>

              {assets?.has_tutorial_video && (
                <button
                  type="button"
                  onClick={loadVideoUrl}
                  disabled={loadingVideo}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-600 transition-colors hover:bg-slate-100"
                >
                  <RefreshCw className={`h-3 w-3 ${loadingVideo ? 'animate-spin' : ''}`} />
                  Muat Ulang Video
                </button>
              )}
            </div>

            {!assets?.has_tutorial_video ? (
              <div className="flex aspect-video w-full flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50 p-6 text-center">
                <Film className="h-8 w-8 text-slate-300" />
                <p className="mt-2 text-sm font-semibold text-slate-600">
                  Video tutorial belum tersedia
                </p>
                <p className="mt-1 max-w-sm text-xs font-medium text-slate-400">
                  Admin belum mengunggah video tutorial pemasangan extension.
                </p>
              </div>
            ) : loadingVideo ? (
              <div className="flex aspect-video w-full items-center justify-center rounded-xl bg-slate-900 text-xs font-semibold text-slate-300">
                Memuat video tutorial...
              </div>
            ) : videoError ? (
              <div className="flex aspect-video w-full flex-col items-center justify-center rounded-xl border border-rose-200 bg-rose-50 p-6 text-center">
                <AlertCircle className="h-7 w-7 text-rose-500" />
                <p className="mt-2 text-xs font-semibold text-rose-700">{videoError}</p>
                <TactileButton
                  type="button"
                  variant="outline"
                  size="sm"
                  className="mt-3"
                  onClick={loadVideoUrl}
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Coba Muat Ulang
                </TactileButton>
              </div>
            ) : videoUrl ? (
              <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-950 shadow-inner">
                <video
                  key={videoUrl}
                  controls
                  playsInline
                  preload="metadata"
                  onError={() =>
                    setVideoError(
                      'Pemutaran video terganggu atau tautan telah kedaluwarsa. Klik Muat Ulang Video.'
                    )
                  }
                  className="aspect-video w-full bg-black"
                >
                  <source src={videoUrl} type={videoMime} />
                  Browser Anda tidak mendukung pemutar video HTML5.
                </video>
              </div>
            ) : null}
          </div>
        </div>
      )}
    </section>
  );
}
