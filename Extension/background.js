/* global importScripts, chrome, LINGOLOOP_CONFIG */
importScripts('config.js');

const CONTEXT_MENU_ID = 'lingoloop-save-word';
const NOT_LOGGED_IN_MSG =
  'Silakan login dulu lewat ikon LingoLoop di pojok kanan atas browser.';
const PRO_CACHE_TTL_MS = 10 * 60 * 1000; // 10 menit
const PRO_LOCKED_CODES = new Set(['PRO_REQUIRED', 'SUBSCRIPTION_EXPIRED']);
const AUTH_AND_PRO_STORAGE_KEYS = [
  'access_token',
  'refresh_token',
  'user',
  'pro_status',
  'pro_checked_at',
  'plan_expires_at',
  'pro_message',
];

function getConfig() {
  return (
    globalThis.LINGOLOOP_CONFIG || {
      API_BASE_URL: 'http://localhost:4000',
      WEB_APP_URL: 'http://localhost:3000',
      SUPABASE_URL: '',
      SUPABASE_ANON_KEY: '',
    }
  );
}

// ============================================================================
// Lifecycle & Context Menu ("Simpan ke LingoLoop")
// ============================================================================

chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.get(['floating_enabled'], (res) => {
    if (typeof res.floating_enabled !== 'boolean') {
      chrome.storage.local.set({ floating_enabled: true });
    }
  });

  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: CONTEXT_MENU_ID,
      title: 'Simpan ke LingoLoop: "%s"',
      contexts: ['selection'],
    });
  });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId !== CONTEXT_MENU_ID || !tab || !tab.id) return;
  const word = (info.selectionText || '').trim();
  if (!word) return;

  chrome.tabs.sendMessage(
    tab.id,
    {
      type: 'LINGOLOOP_OPEN_POPOVER',
      word,
    },
    () => {
      // Abaikan error jika halaman internal chrome:// tidak mendukung content script
      void chrome.runtime.lastError;
    }
  );
});

// ============================================================================
// Supabase Auth & Auto-Refresh Token Helpers
// ============================================================================

async function getStorage(keys) {
  return new Promise((resolve) => {
    chrome.storage.local.get(keys, (result) => resolve(result || {}));
  });
}

async function setStorage(values) {
  return new Promise((resolve) => {
    chrome.storage.local.set(values, () => resolve());
  });
}

async function removeStorage(keys) {
  return new Promise((resolve) => {
    chrome.storage.local.remove(keys, () => resolve());
  });
}

function assertSupabaseConfigured() {
  const cfg = getConfig();
  if (
    !cfg.SUPABASE_URL ||
    !cfg.SUPABASE_ANON_KEY ||
    cfg.SUPABASE_URL.includes('your-project-ref')
  ) {
    throw new Error(
      'SUPABASE_URL & SUPABASE_ANON_KEY belum diisi di Extension/config.js.'
    );
  }
  return cfg;
}

async function loginWithEmailPassword(email, password) {
  const cfg = assertSupabaseConfigured();
  const res = await fetch(
    `${cfg.SUPABASE_URL}/auth/v1/token?grant_type=password`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: cfg.SUPABASE_ANON_KEY,
      },
      body: JSON.stringify({ email, password }),
    }
  );

  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) {
    const rawMsg = data.error_description || data.msg || data.error || '';
    throw new Error(
      rawMsg.toLowerCase().includes('invalid login credentials')
        ? 'Email atau kata sandi salah. Silakan periksa kembali.'
        : rawMsg || 'Gagal masuk ke akun LingoLoop.'
    );
  }

  const user = {
    id: data.user?.id || '',
    email: data.user?.email || email,
    full_name:
      data.user?.user_metadata?.full_name ||
      data.user?.user_metadata?.name ||
      '',
  };

  await setStorage({
    access_token: data.access_token,
    refresh_token: data.refresh_token || '',
    user,
  });

  let pro = null;
  try {
    pro = await syncProStatusFromServer();
  } catch {
    pro = null;
  }

  // Ambil daftar deck hanya jika akun berstatus Pro aktif
  let decks = [];
  if (pro?.is_pro) {
    try {
      const decksData = await authorizedBackendFetch('/api/extension/decks');
      decks = decksData.decks || [];
      const stored = await getStorage(['default_deck_id']);
      if (!stored.default_deck_id && decks.length > 0) {
        await setStorage({ default_deck_id: decks[0].id });
      }
    } catch {
      // Abaikan jika Backend sedang offline
    }
  }

  return { user, decks, pro };
}

async function loginWithGoogle() {
  const cfg = assertSupabaseConfigured();
  if (!chrome.identity || typeof chrome.identity.launchWebAuthFlow !== 'function') {
    throw new Error('Browser tidak mendukung login Google (chrome.identity).');
  }

  const redirectTo = chrome.identity.getRedirectURL();
  const authUrl = `${cfg.SUPABASE_URL}/auth/v1/authorize?provider=google&redirect_to=${encodeURIComponent(
    redirectTo
  )}`;

  const callbackUrl = await new Promise((resolve, reject) => {
    chrome.identity.launchWebAuthFlow(
      { url: authUrl, interactive: true },
      (responseUrl) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }
        if (!responseUrl) {
          reject(new Error('Login Google dibatalkan.'));
          return;
        }
        resolve(responseUrl);
      }
    );
  });

  const parsed = new URL(callbackUrl);
  const hashParams = new URLSearchParams(parsed.hash.replace(/^#/, ''));
  const queryParams = parsed.searchParams;

  const oauthError =
    hashParams.get('error_description') ||
    queryParams.get('error_description') ||
    hashParams.get('error') ||
    queryParams.get('error');
  if (oauthError) {
    throw new Error(`Login Google gagal: ${oauthError}`);
  }

  const accessToken = hashParams.get('access_token');
  const refreshToken = hashParams.get('refresh_token') || '';

  if (!accessToken) {
    throw new Error(
      `Token login Google tidak ditemukan. Pastikan "${redirectTo}" sudah ditambahkan di Supabase → Authentication → URL Configuration → Redirect URLs.`
    );
  }

  // Ambil profil user dari Supabase Auth
  const userRes = await fetch(`${cfg.SUPABASE_URL}/auth/v1/user`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      apikey: cfg.SUPABASE_ANON_KEY,
    },
  });
  const userData = await userRes.json().catch(() => ({}));
  if (!userRes.ok || !userData.id) {
    throw new Error('Gagal memverifikasi profil akun Google di Supabase.');
  }

  const user = {
    id: userData.id || '',
    email: userData.email || '',
    full_name:
      userData.user_metadata?.full_name ||
      userData.user_metadata?.name ||
      '',
  };

  await setStorage({
    access_token: accessToken,
    refresh_token: refreshToken,
    user,
  });

  let pro = null;
  try {
    pro = await syncProStatusFromServer();
  } catch {
    pro = null;
  }

  let decks = [];
  if (pro?.is_pro) {
    try {
      const decksData = await authorizedBackendFetch('/api/extension/decks');
      decks = decksData.decks || [];
      const stored = await getStorage(['default_deck_id']);
      if (!stored.default_deck_id && decks.length > 0) {
        await setStorage({ default_deck_id: decks[0].id });
      }
    } catch {
      // Abaikan jika Backend sedang offline
    }
  }

  return { user, decks, pro };
}

async function refreshAccessToken() {
  const cfg = assertSupabaseConfigured();
  const { refresh_token } = await getStorage(['refresh_token']);
  if (!refresh_token) return null;

  const res = await fetch(
    `${cfg.SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: cfg.SUPABASE_ANON_KEY,
      },
      body: JSON.stringify({ refresh_token }),
    }
  );

  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) {
    await removeStorage(AUTH_AND_PRO_STORAGE_KEYS);
    return null;
  }

  const nextState = {
    access_token: data.access_token,
    refresh_token: data.refresh_token || refresh_token,
  };
  if (data.user) {
    nextState.user = {
      id: data.user.id || '',
      email: data.user.email || '',
      full_name:
        data.user.user_metadata?.full_name ||
        data.user.user_metadata?.name ||
        '',
    };
  }
  await setStorage(nextState);
  return data.access_token;
}

/**
 * Proxy fetch terotorisasi ke Backend LingoLoop + Auto-Refresh Token saat 401.
 */
async function authorizedBackendFetch(path, options = {}, hasRetried = false) {
  const cfg = getConfig();
  const { access_token } = await getStorage(['access_token']);

  if (!access_token) {
    const err = new Error(NOT_LOGGED_IN_MSG);
    err.code = 'NOT_LOGGED_IN';
    throw err;
  }

  let response;
  try {
    response = await fetch(`${cfg.API_BASE_URL}${path}`, {
      method: options.method || 'GET',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${access_token}`,
        ...(options.headers || {}),
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new Error(
      `Tidak dapat terhubung ke Backend (${cfg.API_BASE_URL}). Pastikan server berjalan.`
    );
  }

  // Auto-refresh token otomatis jika menerima 401 Unauthorized
  if (response.status === 401 && !hasRetried) {
    const refreshedToken = await refreshAccessToken();
    if (refreshedToken) {
      return authorizedBackendFetch(path, options, true);
    }
    const err = new Error(NOT_LOGGED_IN_MSG);
    err.code = 'NOT_LOGGED_IN';
    throw err;
  }

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 403 && PRO_LOCKED_CODES.has(data.code)) {
      await setStorage({
        pro_status: data.code === 'SUBSCRIPTION_EXPIRED' ? 'expired' : 'free',
        pro_checked_at: Date.now(),
        plan_expires_at: data.plan_expires_at || null,
        pro_message: data.error || '',
      });
    }
    const err = new Error(
      data.error || `Permintaan gagal (HTTP ${response.status}).`
    );
    err.status = response.status;
    err.code = data.code || 'API_ERROR';
    err.plan_expires_at = data.plan_expires_at || null;
    throw err;
  }

  return data;
}

async function syncProStatusFromServer() {
  const data = await authorizedBackendFetch('/api/pro/subscription-status');
  const proStatus = data.is_pro
    ? 'active'
    : data.code === 'SUBSCRIPTION_EXPIRED'
      ? 'expired'
      : 'free';

  await setStorage({
    pro_status: proStatus,
    pro_checked_at: Date.now(),
    plan_expires_at: data.plan_expires_at || null,
    pro_message: data.message || '',
  });

  return {
    loggedIn: true,
    is_pro: Boolean(data.is_pro),
    pro_status: proStatus,
    plan: data.plan || (data.is_pro ? 'pro' : 'free'),
    plan_expires_at: data.plan_expires_at || null,
    code: data.code || (data.is_pro ? 'PRO_ACTIVE' : 'PRO_REQUIRED'),
    message: data.message || '',
  };
}

async function getProStatus({ force = false } = {}) {
  const stored = await getStorage([
    'access_token',
    'user',
    'pro_status',
    'pro_checked_at',
    'plan_expires_at',
    'pro_message',
  ]);

  if (!stored.access_token || !stored.user) {
    return {
      loggedIn: false,
      is_pro: false,
      pro_status: 'free',
      plan: 'free',
      plan_expires_at: null,
      code: 'NOT_LOGGED_IN',
      message: NOT_LOGGED_IN_MSG,
    };
  }

  const expiresMs = stored.plan_expires_at
    ? new Date(stored.plan_expires_at).getTime()
    : NaN;
  const locallyExpired = !Number.isNaN(expiresMs) && expiresMs <= Date.now();
  // Hanya gunakan cache jika status sebelumnya 'active' dan belum kedaluwarsa.
  // Jika status 'free' / 'expired' / 'unknown', selalu cek ulang ke server agar upgrade langsung aktif.
  const cacheFresh =
    !force &&
    stored.pro_status === 'active' &&
    !locallyExpired &&
    typeof stored.pro_checked_at === 'number' &&
    Date.now() - stored.pro_checked_at < PRO_CACHE_TTL_MS;

  if (cacheFresh) {
    return {
      loggedIn: true,
      is_pro: true,
      pro_status: 'active',
      plan: 'pro',
      plan_expires_at: stored.plan_expires_at || null,
      code: 'PRO_ACTIVE',
      message: stored.pro_message || '',
      cached: true,
    };
  }

  return syncProStatusFromServer();
}

async function checkBackendHealth() {
  const cfg = getConfig();
  try {
    const res = await fetch(`${cfg.API_BASE_URL}/health`, { method: 'GET' });
    if (!res.ok) return { ok: false };
    const data = await res.json().catch(() => ({}));
    return { ok: data.status === 'ok', data };
  } catch {
    return { ok: false };
  }
}

// ============================================================================
// Message Router (komunikasi aman dari content.js & popup.js -> background.js)
// ============================================================================

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  (async () => {
    try {
      switch (message?.type) {
        case 'LOGIN': {
          const result = await loginWithEmailPassword(
            String(message.email || '').trim(),
            String(message.password || '')
          );
          sendResponse({ ok: true, data: result });
          break;
        }

        case 'LOGIN_GOOGLE': {
          const result = await loginWithGoogle();
          sendResponse({ ok: true, data: result });
          break;
        }

        case 'LOGOUT': {
          await removeStorage(AUTH_AND_PRO_STORAGE_KEYS);
          sendResponse({ ok: true });
          break;
        }

        case 'GET_STATE': {
          const stored = await getStorage([
            'access_token',
            'user',
            'pro_status',
            'pro_checked_at',
            'plan_expires_at',
            'pro_message',
            'default_deck_id',
            'floating_enabled',
          ]);
          sendResponse({
            ok: true,
            data: {
              loggedIn: Boolean(stored.access_token && stored.user),
              user: stored.user || null,
              pro_status: stored.pro_status || 'unknown',
              pro_checked_at: stored.pro_checked_at || 0,
              plan_expires_at: stored.plan_expires_at || null,
              pro_message: stored.pro_message || '',
              default_deck_id: stored.default_deck_id || '',
              floating_enabled:
                typeof stored.floating_enabled === 'boolean'
                  ? stored.floating_enabled
                  : true,
              config: getConfig(),
            },
          });
          break;
        }

        case 'CHECK_PRO_STATUS': {
          const status = await getProStatus({ force: Boolean(message.force) });
          sendResponse({ ok: true, data: status });
          break;
        }

        case 'OPEN_DASHBOARD': {
          const cfg = getConfig();
          const targetUrl = `${(cfg.WEB_APP_URL || 'http://localhost:3000').replace(
            /\/$/,
            ''
          )}/dashboard`;
          chrome.tabs.create({ url: targetUrl });
          sendResponse({ ok: true });
          break;
        }

        case 'CHECK_HEALTH': {
          const health = await checkBackendHealth();
          sendResponse({ ok: true, data: health });
          break;
        }

        case 'GET_DECKS': {
          const data = await authorizedBackendFetch('/api/extension/decks');
          const stored = await getStorage(['default_deck_id']);
          const decks = data.decks || [];
          let defaultDeckId = stored.default_deck_id || '';

          // Pastikan default_deck_id valid atau pilih deck pertama
          if (
            decks.length > 0 &&
            !decks.some((d) => d.id === defaultDeckId)
          ) {
            defaultDeckId = decks[0].id;
            await setStorage({ default_deck_id: defaultDeckId });
          }

          sendResponse({
            ok: true,
            data: { decks, default_deck_id: defaultDeckId },
          });
          break;
        }

        case 'AUTO_FILL': {
          const data = await authorizedBackendFetch('/api/extension/auto-fill', {
            method: 'POST',
            body: {
              word: String(message.word || '').trim(),
              context: message.context || 'daily',
            },
          });
          sendResponse({ ok: true, data });
          break;
        }

        case 'SAVE_CARD': {
          const payload = { ...(message.payload || {}) };
          // Pastikan source_url hanya dikirim jika URL http/https valid (sesuai Zod Backend)
          if (
            payload.source_url &&
            !/^https?:\/\//i.test(String(payload.source_url))
          ) {
            payload.source_url = null;
          }
          payload.source_type = 'extension';

          const data = await authorizedBackendFetch('/api/extension/cards', {
            method: 'POST',
            body: payload,
          });
          sendResponse({ ok: true, data });
          break;
        }

        default:
          sendResponse({ ok: false, error: 'Tipe pesan tidak dikenal.' });
      }
    } catch (err) {
      sendResponse({
        ok: false,
        error: err instanceof Error ? err.message : 'Terjadi kesalahan.',
        code: err?.code || 'ERROR',
        status: err?.status || 0,
        plan_expires_at: err?.plan_expires_at || null,
      });
    }
  })();

  // Return true untuk menjaga channel sendResponse tetap terbuka pada operasi async
  return true;
});
