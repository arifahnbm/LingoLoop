import { createClient } from '@/lib/supabase/client';
import {
  AdminStats,
  AdminTransactionsResponse,
  AdminUserItem,
  AutoFillContext,
  AutoFillResult,
  Deck,
  DictionaryResponse,
  DictionaryStatusFilter,
  EvaluateAnswerApiResponse,
  ExampleSentence,
  Flashcard,
  MicroStory,
  ProAssetType,
  ProAssetsMetadata,
  ProfileOverviewResponse,
  PublicAppConfig,
  QuotaSummary,
  RecallMode,
  ReviewRating,
  SafeAppSettings,
  StoryLevel,
  SubscriptionAction,
} from '@/types/lingoloop';

const API_BASE_URL = (
  process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000'
).replace(/\/$/, '');

const ADMIN_TOKEN_STORAGE_KEY = 'lingoloop_admin_token';
const ADMIN_EMAIL_STORAGE_KEY = 'lingoloop_admin_email';

export function getAdminToken(): string | null {
  if (typeof window === 'undefined') return null;
  return window.sessionStorage.getItem(ADMIN_TOKEN_STORAGE_KEY);
}

export function getAdminEmail(): string | null {
  if (typeof window === 'undefined') return null;
  return window.sessionStorage.getItem(ADMIN_EMAIL_STORAGE_KEY);
}

export function setAdminSession(token: string, email: string): void {
  if (typeof window === 'undefined') return;
  window.sessionStorage.setItem(ADMIN_TOKEN_STORAGE_KEY, token);
  window.sessionStorage.setItem(ADMIN_EMAIL_STORAGE_KEY, email);
}

export function clearAdminSession(): void {
  if (typeof window === 'undefined') return;
  window.sessionStorage.removeItem(ADMIN_TOKEN_STORAGE_KEY);
  window.sessionStorage.removeItem(ADMIN_EMAIL_STORAGE_KEY);
  window.localStorage.removeItem(ADMIN_TOKEN_STORAGE_KEY);
  window.localStorage.removeItem(ADMIN_EMAIL_STORAGE_KEY);
}

export class ApiError extends Error {
  status: number;
  code?: string;
  quota?: QuotaSummary;

  constructor(message: string, status: number, code?: string, quota?: QuotaSummary) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.quota = quota;
  }
}

async function getAccessToken(): Promise<string> {
  const supabase = createClient();
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) {
    throw new ApiError('Sesi kamu sudah berakhir. Silakan masuk kembali.', 401, 'UNAUTHORIZED');
  }
  return token;
}

async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
  preferAdminToken = false
): Promise<T> {
  const token = preferAdminToken
    ? getAdminToken() || (await getAccessToken())
    : await getAccessToken();

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        ...(options.headers || {}),
      },
    });
  } catch {
    throw new ApiError(
      'Tidak dapat terhubung ke server Backend LingoLoop. Pastikan Backend berjalan di port 4000.',
      0,
      'NETWORK_ERROR'
    );
  }

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new ApiError(
      data.error || 'Terjadi kesalahan saat memproses permintaan.',
      response.status,
      data.code,
      data.quota
    );
  }

  return data as T;
}

export const lingoloopApi = {
  getPublicConfig: async (): Promise<PublicAppConfig> => {
    const response = await fetch(`${API_BASE_URL}/api/public/config`);
    if (!response.ok) {
      throw new ApiError('Gagal memuat konfigurasi publik.', response.status);
    }
    return (await response.json()) as PublicAppConfig;
  },

  getProfileOverview: () => apiRequest<ProfileOverviewResponse>('/api/profile'),

  getDecks: () => apiRequest<{ decks: Deck[] }>('/api/decks'),

  createDeck: (payload: {
    title: string;
    description?: string;
    color_theme?: string;
    icon?: string;
  }) =>
    apiRequest<{ deck: Deck }>('/api/decks', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteDeck: (deckId: string) =>
    apiRequest<{ deleted: boolean }>(`/api/decks/${deckId}`, {
      method: 'DELETE',
    }),

  getDeckCards: (deckId: string) =>
    apiRequest<{ deck: Deck; cards: Flashcard[] }>(`/api/decks/${deckId}/cards`),

  createCard: (payload: {
    deck_id: string;
    word: string;
    phonetic?: string;
    part_of_speech?: string;
    meaning_id: string;
    accepted_meanings_id?: string[];
    synonyms?: string[];
    examples?: ExampleSentence[];
    audio_url?: string | null;
  }) =>
    apiRequest<{ card: Flashcard }>('/api/cards', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteCard: (cardId: string) =>
    apiRequest<{ deleted: boolean }>(`/api/cards/${cardId}`, {
      method: 'DELETE',
    }),

  getDailyStudyQueue: () =>
    apiRequest<{ title: string; mode: string; cards: Flashcard[] }>('/api/study/daily'),

  getDictionary: (search = '', status: DictionaryStatusFilter = 'all') => {
    const params = new URLSearchParams();
    if (search.trim()) params.set('search', search.trim());
    if (status && status !== 'all') params.set('status', status);
    const qs = params.toString();
    return apiRequest<DictionaryResponse>(`/api/dictionary${qs ? `?${qs}` : ''}`);
  },

  getDictionaryStudyQueue: (filter: DictionaryStatusFilter = 'all') =>
    apiRequest<{ title: string; mode: string; filter: string; cards: Flashcard[] }>(
      `/api/study/dictionary?filter=${encodeURIComponent(filter)}`
    ),

  submitRecallResult: (
    cardId: string,
    payload: {
      mode: RecallMode;
      had_failed_in_session: boolean;
      is_final_pass: boolean;
    }
  ) =>
    apiRequest<{
      card: Flashcard;
      demoted: boolean;
      streak_count: number;
    }>(`/api/cards/${cardId}/recall-result`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  evaluateCardAnswer: (cardId: string, userInput: string) =>
    apiRequest<EvaluateAnswerApiResponse>(`/api/cards/${cardId}/evaluate-answer`, {
      method: 'POST',
      body: JSON.stringify({ user_input: userInput }),
    }),

  addCardSynonym: (cardId: string, synonym: string) =>
    apiRequest<{ updated_accepted_meanings: string[] }>(
      `/api/cards/${cardId}/add-synonym`,
      {
        method: 'POST',
        body: JSON.stringify({ synonym }),
      }
    ),

  getDeckStudyQueue: (deckId: string, practiceAll = false) =>
    apiRequest<{
      title: string;
      deck?: Deck;
      mode: string;
      total_in_deck?: number;
      cards: Flashcard[];
    }>(`/api/study/${deckId}${practiceAll ? '?mode=all' : ''}`),

  submitReview: (cardId: string, rating: ReviewRating) =>
    apiRequest<{
      card: Flashcard;
      streak_count: number;
      sm2: {
        interval_days: number;
        ease_factor: number;
        repetitions: number;
        lapses: number;
        next_review_date: string;
        label_id: string;
      };
    }>(`/api/study/${cardId}/review`, {
      method: 'POST',
      body: JSON.stringify({ rating }),
    }),

  autoFillVocab: (word: string, context: AutoFillContext = 'daily') =>
    apiRequest<AutoFillResult>('/api/ai/auto-fill', {
      method: 'POST',
      body: JSON.stringify({ word, context }),
    }),

  getStories: () => apiRequest<{ stories: MicroStory[]; quota: QuotaSummary }>('/api/stories'),

  generateStory: (level: StoryLevel = 'intermediate') =>
    apiRequest<{ story: MicroStory; source: string; quota: QuotaSummary }>(
      '/api/stories/generate',
      {
        method: 'POST',
        body: JSON.stringify({ level }),
      }
    ),

  deleteStory: (storyId: string) =>
    apiRequest<{ deleted: boolean }>(`/api/stories/${storyId}`, {
      method: 'DELETE',
    }),

  // =========================================================================
  // Super Admin APIs (/api/admin/*)
  // =========================================================================
  adminLogin: async (email: string, password: string) => {
    let response: Response;
    try {
      response = await fetch(`${API_BASE_URL}/api/admin/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
    } catch {
      throw new ApiError(
        'Tidak dapat terhubung ke server Backend LingoLoop. Pastikan Backend berjalan di port 4000.',
        0,
        'NETWORK_ERROR'
      );
    }

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new ApiError(data.error || 'Email atau kata sandi Super Admin salah.', response.status);
    }
    return data as { token: string; admin: { email: string; role: 'super_admin' } };
  },

  getAdminStats: () => apiRequest<AdminStats>('/api/admin/stats', {}, true),

  getAdminUsers: (search = '', plan = 'all') => {
    const params = new URLSearchParams();
    if (search.trim()) params.set('search', search.trim());
    if (plan && plan !== 'all') params.set('plan', plan);
    const qs = params.toString();
    return apiRequest<{ users: AdminUserItem[] }>(
      `/api/admin/users${qs ? `?${qs}` : ''}`,
      {},
      true
    );
  },

  updateUserSubscription: (
    userId: string,
    payload: {
      action: SubscriptionAction;
      amount_idr?: number;
      notes?: string;
    }
  ) =>
    apiRequest<{ user: AdminUserItem; transaction: unknown }>(
      `/api/admin/users/${userId}/subscription`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      true
    ),

  updateUserApiKey: (
    userId: string,
    payload: {
      new_gemini_api_key?: string;
      clear_custom_api_key?: boolean;
    }
  ) =>
    apiRequest<{
      user_id: string;
      email: string;
      has_custom_api_key: boolean;
      masked_api_key: string | null;
    }>(
      `/api/admin/users/${userId}/api-key`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      },
      true
    ),

  deleteAdminUser: (userId: string) =>
    apiRequest<{ deleted: boolean; user_id: string }>(
      `/api/admin/users/${userId}`,
      {
        method: 'DELETE',
      },
      true
    ),

  getAdminTransactions: () =>
    apiRequest<AdminTransactionsResponse>('/api/admin/transactions', {}, true),

  getAdminSettings: () =>
    apiRequest<{ settings: SafeAppSettings }>('/api/admin/settings', {}, true),

  updateAdminSettings: (payload: {
    ai_enabled?: boolean;
    ai_model?: string;
    new_gemini_api_key?: string;
    clear_custom_api_key?: boolean;
    free_autofill_daily_limit?: number;
    free_story_weekly_limit?: number;
    pro_autofill_daily_fup?: number;
    pro_story_daily_fup?: number;
    whatsapp_admin_number?: string;
    pro_price_idr?: number;
  }) =>
    apiRequest<{ settings: SafeAppSettings }>(
      '/api/admin/settings',
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      },
      true
    ),

  requestAdminAssetUploadUrl: (payload: {
    asset_type: ProAssetType;
    file_name: string;
    content_type: string;
    file_size: number;
  }) =>
    apiRequest<{
      signed_url: string;
      token: string;
      path: string;
      safe_file_name: string;
      resolved_mime: string;
    }>(
      '/api/admin/assets/upload-url',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      true
    ),

  confirmAdminAssetUpload: (payload: {
    asset_type: ProAssetType;
    path: string;
    file_name: string;
    file_size: number;
    content_type: string;
  }) =>
    apiRequest<{ settings: SafeAppSettings }>(
      '/api/admin/assets/confirm',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      true
    ),

  getAdminAssetPreviewUrl: (assetType: ProAssetType) =>
    apiRequest<{
      url: string;
      file_name: string | null;
      mime_type: string | null;
    }>(`/api/admin/assets/${assetType}/preview-url`, {}, true),

  deleteAdminAsset: (assetType: ProAssetType) =>
    apiRequest<{ settings: SafeAppSettings }>(
      `/api/admin/assets/${assetType}`,
      {
        method: 'DELETE',
      },
      true
    ),

  getProAssets: () => apiRequest<ProAssetsMetadata>('/api/pro/assets'),

  getProExtensionDownloadUrl: () =>
    apiRequest<{
      download_url: string;
      file_name: string;
      file_size: number | null;
      updated_at: string | null;
      expires_in_seconds: number;
    }>('/api/pro/extension/download'),

  getProTutorialVideoUrl: () =>
    apiRequest<{
      video_url: string;
      file_name: string | null;
      mime_type: string;
      file_size: number | null;
      updated_at: string | null;
      expires_in_seconds: number;
    }>('/api/pro/tutorial-video/url'),
};

export function uploadFileToSignedUrl(
  signedUrl: string,
  file: File,
  resolvedMime: string,
  onProgress?: (percent: number) => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', signedUrl, true);
    xhr.setRequestHeader('x-upsert', 'true');

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && onProgress) {
        const percent = Math.min(100, Math.round((event.loaded / event.total) * 100));
        onProgress(percent);
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        if (onProgress) onProgress(100);
        resolve();
      } else {
        let errMessage = `Upload gagal (HTTP ${xhr.status}).`;
        try {
          const parsed = JSON.parse(xhr.responseText);
          if (parsed?.message || parsed?.error) {
            errMessage = parsed.message || parsed.error;
          }
        } catch {
          // Abaikan parse error
        }
        reject(new Error(errMessage));
      }
    };

    xhr.onerror = () => {
      reject(new Error('Koneksi terputus saat mengunggah file ke Supabase Storage.'));
    };

    const normalizedFile =
      file.type === resolvedMime
        ? file
        : new File([file], file.name, { type: resolvedMime });

    const formData = new FormData();
    formData.append('cacheControl', '3600');
    formData.append('', normalizedFile);
    xhr.send(formData);
  });
}
