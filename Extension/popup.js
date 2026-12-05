/* global chrome, LINGOLOOP_CONFIG */
(() => {
  const statusBadge = document.getElementById('status-badge');
  const statusText = document.getElementById('status-text');
  const globalAlert = document.getElementById('global-alert');

  const loginView = document.getElementById('login-view');
  const dashboardView = document.getElementById('dashboard-view');
  const lockedView = document.getElementById('locked-view');

  const loginForm = document.getElementById('login-form');
  const loginEmail = document.getElementById('login-email');
  const loginPassword = document.getElementById('login-password');
  const loginSubmit = document.getElementById('login-submit');
  const googleLoginBtn = document.getElementById('google-login-btn');
  const googleLoginText = document.getElementById('google-login-text');

  const userEmailEl = document.getElementById('user-email');
  const logoutBtn = document.getElementById('logout-btn');
  const deckSelect = document.getElementById('default-deck-select');
  const refreshDecksBtn = document.getElementById('refresh-decks-btn');
  const floatingToggle = document.getElementById('floating-toggle');

  const quickAddForm = document.getElementById('quick-add-form');
  const quickWordInput = document.getElementById('quick-word-input');
  const quickAddBtn = document.getElementById('quick-add-btn');
  const quickFeedback = document.getElementById('quick-feedback');
  const openDashboardBtn = document.getElementById('open-dashboard-btn');

  const lockedUserEmailEl = document.getElementById('locked-user-email');
  const lockedLogoutBtn = document.getElementById('locked-logout-btn');
  const lockedTitleEl = document.getElementById('locked-title');
  const lockedDescEl = document.getElementById('locked-desc');
  const lockedUpgradeBtn = document.getElementById('locked-upgrade-btn');
  const lockedRecheckBtn = document.getElementById('locked-recheck-btn');

  let currentUser = null;
  let webAppUrl =
    (globalThis.LINGOLOOP_CONFIG && globalThis.LINGOLOOP_CONFIG.WEB_APP_URL) ||
    'http://localhost:3000';

  function isProLockedError(res) {
    return Boolean(
      res &&
        (res.status === 403 ||
          res.code === 'PRO_REQUIRED' ||
          res.code === 'SUBSCRIPTION_EXPIRED')
    );
  }

  function sendMessage(payload) {
    return new Promise((resolve) => {
      chrome.runtime.sendMessage(payload, (response) => {
        if (chrome.runtime.lastError) {
          resolve({ ok: false, error: chrome.runtime.lastError.message });
          return;
        }
        resolve(response || { ok: false, error: 'Tidak ada respons.' });
      });
    });
  }

  function showAlert(type, message) {
    if (!message) {
      globalAlert.className = 'alert hidden';
      globalAlert.textContent = '';
      return;
    }
    globalAlert.className = `alert ${type}`;
    globalAlert.textContent = message;
  }

  function showQuickFeedback(type, message) {
    if (!message) {
      quickFeedback.className = 'quick-feedback hidden';
      quickFeedback.textContent = '';
      return;
    }
    quickFeedback.className = `quick-feedback ${type}`;
    quickFeedback.textContent = message;
  }

  async function checkConnection() {
    const res = await sendMessage({ type: 'CHECK_HEALTH' });
    const online = Boolean(res.ok && res.data?.ok);
    statusBadge.className = `status-badge ${online ? 'online' : 'offline'}`;
    statusText.textContent = online ? 'Terhubung' : 'Offline';
  }

  async function loadDecks() {
    deckSelect.innerHTML = '<option value="">Memuat daftar deck...</option>';
    const res = await sendMessage({ type: 'GET_DECKS' });

    if (!res.ok) {
      if (res.code === 'NOT_LOGGED_IN') {
        showLoginView();
        showAlert('error', 'Sesi login berakhir. Silakan masuk kembali.');
        return;
      }
      if (isProLockedError(res)) {
        showLockedView(currentUser, res.code, res.error);
        return;
      }
      deckSelect.innerHTML = '<option value="">Gagal memuat deck</option>';
      showAlert('error', res.error || 'Gagal memuat daftar deck.');
      return;
    }

    const decks = res.data?.decks || [];
    const defaultDeckId = res.data?.default_deck_id || '';

    if (decks.length === 0) {
      deckSelect.innerHTML = '<option value="">Belum ada deck — buat di Dashboard</option>';
      return;
    }

    deckSelect.innerHTML = '';
    for (const deck of decks) {
      const opt = document.createElement('option');
      opt.value = deck.id;
      opt.textContent = `${deck.title} (${deck.total_cards || 0} kata)`;
      if (deck.id === defaultDeckId) opt.selected = true;
      deckSelect.appendChild(opt);
    }
  }

  function showLoginView() {
    currentUser = null;
    dashboardView.classList.add('hidden');
    lockedView.classList.add('hidden');
    loginView.classList.remove('hidden');
  }

  function showLockedView(user, code, customMessage) {
    currentUser = user || currentUser;
    loginView.classList.add('hidden');
    dashboardView.classList.add('hidden');
    lockedView.classList.remove('hidden');

    if (lockedUserEmailEl) {
      lockedUserEmailEl.textContent = currentUser?.email || '-';
    }

    const isExpired = code === 'SUBSCRIPTION_EXPIRED';
    if (lockedTitleEl) {
      lockedTitleEl.textContent = isExpired
        ? 'Masa Aktif Pro Berakhir'
        : 'Fitur Khusus LingoLoop Pro';
    }
    if (lockedDescEl) {
      lockedDescEl.textContent =
        customMessage ||
        (isExpired
          ? 'Masa aktif langganan LingoLoop Pro Anda telah berakhir. Perpanjang paket Pro di dashboard untuk kembali menggunakan extension.'
          : 'Akun Anda saat ini menggunakan paket Gratis. Upgrade ke LingoLoop Pro di dashboard untuk mengakses Browser Extension.');
    }
  }

  async function showDashboardView(user, floatingEnabled) {
    currentUser = user || currentUser;
    loginView.classList.add('hidden');
    lockedView.classList.add('hidden');
    dashboardView.classList.remove('hidden');
    userEmailEl.textContent = currentUser?.email || '-';
    floatingToggle.checked = Boolean(floatingEnabled);
    await loadDecks();
  }

  async function verifyProAndRoute(user, floatingEnabled, cachedState = null) {
    const statusRes = await sendMessage({ type: 'CHECK_PRO_STATUS', force: true });

    if (
      statusRes.code === 'NOT_LOGGED_IN' ||
      (statusRes.ok && !statusRes.data?.loggedIn)
    ) {
      showLoginView();
      return;
    }

    if (statusRes.ok) {
      if (statusRes.data?.is_pro) {
        await showDashboardView(user, floatingEnabled);
      } else {
        showLockedView(
          user,
          statusRes.data?.code,
          statusRes.data?.message
        );
      }
      return;
    }

    if (isProLockedError(statusRes)) {
      showLockedView(user, statusRes.code, statusRes.error);
      return;
    }

    if (statusRes.status === 404) {
      showLockedView(
        user,
        'PRO_REQUIRED',
        'Endpoint Backend terbaru (/api/pro/subscription-status) belum tersedia di server yang dituju Extension/config.js. Pastikan Backend terbaru sudah di-deploy atau arahkan API_BASE_URL ke localhost:4000.'
      );
      showAlert(
        'error',
        'Backend yang dituju Extension belum diperbarui (404). Deploy Backend terbaru atau sesuaikan Extension/config.js.'
      );
      return;
    }

    // Jika gagal menghubungi server (offline), hanya izinkan jika cache lokal Pro masih aktif & belum lewat tanggal expiry
    const expMs = cachedState?.plan_expires_at
      ? new Date(cachedState.plan_expires_at).getTime()
      : NaN;
    const isCachedProValid =
      cachedState?.pro_status === 'active' &&
      (Number.isNaN(expMs) || expMs > Date.now());

    if (isCachedProValid) {
      await showDashboardView(user, floatingEnabled);
      showAlert('error', 'Server tidak terjangkau — menampilkan mode cache.');
    } else {
      showLockedView(
        user,
        cachedState?.pro_status === 'expired'
          ? 'SUBSCRIPTION_EXPIRED'
          : 'PRO_REQUIRED',
        statusRes.error || 'Gagal memverifikasi status langganan Pro. Periksa koneksi server.'
      );
    }
  }

  async function init() {
    checkConnection();
    const stateRes = await sendMessage({ type: 'GET_STATE' });
    if (stateRes.ok && stateRes.data?.config?.WEB_APP_URL) {
      webAppUrl = stateRes.data.config.WEB_APP_URL;
    }

    if (stateRes.ok && stateRes.data?.loggedIn) {
      await verifyProAndRoute(
        stateRes.data.user,
        stateRes.data.floating_enabled,
        stateRes.data
      );
    } else {
      showLoginView();
    }
  }

  // Event: Login Google
  if (googleLoginBtn) {
    googleLoginBtn.addEventListener('click', async () => {
      showAlert('', '');
      googleLoginBtn.disabled = true;
      if (googleLoginText) googleLoginText.textContent = 'Menghubungkan Google...';

      const res = await sendMessage({ type: 'LOGIN_GOOGLE' });

      googleLoginBtn.disabled = false;
      if (googleLoginText) googleLoginText.textContent = 'Masuk dengan Google';

      if (!res.ok) {
        showAlert('error', res.error || 'Gagal masuk dengan Google.');
        return;
      }

      const stateRes = await sendMessage({ type: 'GET_STATE' });
      const floatingEnabled =
        stateRes.ok && typeof stateRes.data?.floating_enabled === 'boolean'
          ? stateRes.data.floating_enabled
          : true;

      await verifyProAndRoute(res.data?.user, floatingEnabled);
    });
  }

  // Event: Login Form
  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    showAlert('', '');
    loginSubmit.disabled = true;
    loginSubmit.textContent = 'Memproses...';

    const res = await sendMessage({
      type: 'LOGIN',
      email: loginEmail.value.trim(),
      password: loginPassword.value,
    });

    loginSubmit.disabled = false;
    loginSubmit.textContent = 'Masuk';

    if (!res.ok) {
      showAlert('error', res.error || 'Gagal masuk.');
      return;
    }

    loginPassword.value = '';
    const stateRes = await sendMessage({ type: 'GET_STATE' });
    const floatingEnabled =
      stateRes.ok && typeof stateRes.data?.floating_enabled === 'boolean'
        ? stateRes.data.floating_enabled
        : true;
    await verifyProAndRoute(res.data?.user, floatingEnabled);
  });

  // Event: Logout (baik dari dashboard view maupun locked view)
  async function handleLogout() {
    await sendMessage({ type: 'LOGOUT' });
    showAlert('', '');
    showQuickFeedback('', '');
    showLoginView();
  }

  logoutBtn.addEventListener('click', handleLogout);
  if (lockedLogoutBtn) {
    lockedLogoutBtn.addEventListener('click', handleLogout);
  }

  // Event: Default Deck Change
  deckSelect.addEventListener('change', () => {
    if (deckSelect.value) {
      chrome.storage.local.set({ default_deck_id: deckSelect.value });
    }
  });

  refreshDecksBtn.addEventListener('click', () => {
    showAlert('', '');
    loadDecks();
  });

  // Event: Toggle Tombol Melayang
  floatingToggle.addEventListener('change', () => {
    chrome.storage.local.set({ floating_enabled: floatingToggle.checked });
  });

  // Event: Quick Add Manual (Auto-fill AI -> Simpan ke Default Deck)
  quickAddForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    showQuickFeedback('', '');

    const word = quickWordInput.value.trim();
    const deckId = deckSelect.value;

    if (!word) {
      quickWordInput.focus();
      return;
    }
    if (!deckId) {
      showQuickFeedback('err', 'Pilih atau buat Default Deck terlebih dahulu.');
      return;
    }

    quickAddBtn.disabled = true;
    quickAddBtn.textContent = 'AI...';

    const aiRes = await sendMessage({
      type: 'AUTO_FILL',
      word,
      context: 'daily',
    });

    if (!aiRes.ok) {
      quickAddBtn.disabled = false;
      quickAddBtn.textContent = 'Simpan';
      if (isProLockedError(aiRes)) {
        showLockedView(currentUser, aiRes.code, aiRes.error);
        return;
      }
      showQuickFeedback('err', aiRes.error || 'Gagal mengisi arti otomatis dengan AI.');
      return;
    }

    const aiData = aiRes.data || {};
    quickAddBtn.textContent = 'Menyimpan...';

    const saveRes = await sendMessage({
      type: 'SAVE_CARD',
      payload: {
        deck_id: deckId,
        word: aiData.word || word,
        phonetic: aiData.phonetic || '',
        part_of_speech: aiData.part_of_speech || '',
        meaning_id: aiData.meaning_id || word,
        accepted_meanings_id: Array.isArray(aiData.accepted_meanings_id)
          ? aiData.accepted_meanings_id
          : [],
        synonyms: Array.isArray(aiData.synonyms) ? aiData.synonyms : [],
        examples: Array.isArray(aiData.examples) ? aiData.examples : [],
        source_type: 'extension',
      },
    });

    quickAddBtn.disabled = false;
    quickAddBtn.textContent = 'Simpan';

    if (!saveRes.ok) {
      if (isProLockedError(saveRes)) {
        showLockedView(currentUser, saveRes.code, saveRes.error);
        return;
      }
      showQuickFeedback('err', saveRes.error || 'Gagal menyimpan kartu.');
      return;
    }

    quickWordInput.value = '';
    showQuickFeedback(
      'ok',
      `Tersimpan ✓ "${aiData.word || word}" — ${aiData.meaning_id || ''}`
    );
    loadDecks();
  });

  // Event: Buka Dashboard LingoLoop
  function openDashboardTab() {
    chrome.tabs.create({ url: `${webAppUrl.replace(/\/$/, '')}/dashboard` });
  }

  openDashboardBtn.addEventListener('click', openDashboardTab);
  if (lockedUpgradeBtn) {
    lockedUpgradeBtn.addEventListener('click', openDashboardTab);
  }
  if (lockedRecheckBtn) {
    lockedRecheckBtn.addEventListener('click', async () => {
      lockedRecheckBtn.disabled = true;
      lockedRecheckBtn.textContent = 'Memeriksa...';
      showAlert('', '');
      const stateRes = await sendMessage({ type: 'GET_STATE' });
      const floatingEnabled =
        stateRes.ok && typeof stateRes.data?.floating_enabled === 'boolean'
          ? stateRes.data.floating_enabled
          : true;
      await verifyProAndRoute(currentUser, floatingEnabled, stateRes.data);
      lockedRecheckBtn.disabled = false;
      lockedRecheckBtn.textContent = 'Cek Ulang Status Paket';
    });
  }

  init();
})();
