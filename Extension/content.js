/* global chrome */
(() => {
  // Hindari inisialisasi ganda jika script disuntikkan ulang
  if (window.__LINGOLOOP_CLIPPER_LOADED__) return;
  window.__LINGOLOOP_CLIPPER_LOADED__ = true;

  const HOST_ID = 'lingoloop-vocab-clipper-root';
  const PRO_CACHE_TTL_MS = 10 * 60 * 1000;
  const PRO_UPGRADE_RECHECK_COOLDOWN_MS = 15 * 1000;
  let floatingEnabled = true;
  let hasAccessToken = false;
  let proStatus = 'unknown';
  let proCheckedAt = 0;
  let planExpiresAt = null;
  let lastSilentRecheckAt = 0;
  let shadowRoot = null;
  let hostEl = null;

  let currentSelection = {
    word: '',
    sentence: '',
    rect: null,
  };
  let autoCloseTimer = null;

  function isProLockedCode(code) {
    return code === 'PRO_REQUIRED' || code === 'SUBSCRIPTION_EXPIRED';
  }

  function isLocalProActive() {
    if (!hasAccessToken || proStatus !== 'active') return false;
    if (planExpiresAt) {
      const exp = new Date(planExpiresAt).getTime();
      if (!Number.isNaN(exp) && exp <= Date.now()) return false;
    }
    return true;
  }

  // Sinkronkan preferensi tombol melayang & status Pro dari chrome.storage.local
  chrome.storage.local.get(
    ['floating_enabled', 'access_token', 'pro_status', 'pro_checked_at', 'plan_expires_at'],
    (res) => {
      if (typeof res.floating_enabled === 'boolean') {
        floatingEnabled = res.floating_enabled;
      }
      hasAccessToken = Boolean(res.access_token);
      proStatus = res.pro_status || 'unknown';
      proCheckedAt = Number(res.pro_checked_at) || 0;
      planExpiresAt = res.plan_expires_at || null;

      // Segarkan status Pro di background saat tab baru dimuat jika token ada
      if (
        hasAccessToken &&
        (!isLocalProActive() || Date.now() - proCheckedAt > PRO_CACHE_TTL_MS)
      ) {
        lastSilentRecheckAt = Date.now();
        void sendMessage({ type: 'CHECK_PRO_STATUS', force: !isLocalProActive() }).then(
          (statusRes) => {
            if (statusRes?.ok && statusRes.data) {
              proStatus = statusRes.data.pro_status || (statusRes.data.is_pro ? 'active' : 'free');
              planExpiresAt = statusRes.data.plan_expires_at || null;
              proCheckedAt = Date.now();
            }
          }
        );
      }
    }
  );

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== 'local') return;
    if (changes.floating_enabled) {
      floatingEnabled = Boolean(changes.floating_enabled.newValue);
      if (!floatingEnabled) {
        hidePill();
      }
    }
    if (changes.access_token) {
      hasAccessToken = Boolean(changes.access_token.newValue);
    }
    if (changes.pro_status) {
      proStatus = changes.pro_status.newValue || 'unknown';
    }
    if (changes.pro_checked_at) {
      proCheckedAt = Number(changes.pro_checked_at.newValue) || 0;
    }
    if (changes.plan_expires_at) {
      planExpiresAt = changes.plan_expires_at.newValue || null;
    }
    if (!isLocalProActive()) {
      hidePill();
    }
  });

  // ==========================================================================
  // Shadow DOM Setup (Isolasi CSS 100% dari website luar)
  // ==========================================================================

  function ensureShadowRoot() {
    if (shadowRoot && hostEl && hostEl.isConnected) {
      return shadowRoot;
    }

    hostEl = document.createElement('div');
    hostEl.id = HOST_ID;
    hostEl.style.all = 'initial';
    hostEl.style.position = 'fixed';
    hostEl.style.top = '0';
    hostEl.style.left = '0';
    hostEl.style.width = '0';
    hostEl.style.height = '0';
    hostEl.style.zIndex = '2147483647';
    hostEl.style.pointerEvents = 'none';

    document.documentElement.appendChild(hostEl);
    shadowRoot = hostEl.attachShadow({ mode: 'open' });

    const style = document.createElement('style');
    style.textContent = `
      :host {
        all: initial;
        font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        color: #0F172A;
      }

      * {
        box-sizing: border-box;
        font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      }

      .ll-pill {
        position: fixed;
        pointer-events: auto;
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 7px 13px;
        border: none;
        border-radius: 999px;
        background: linear-gradient(135deg, #7C3AED 0%, #2563EB 100%);
        color: #FFFFFF;
        font-size: 12.5px;
        font-weight: 700;
        letter-spacing: -0.01em;
        cursor: pointer;
        box-shadow: 0 10px 25px -5px rgba(79, 70, 229, 0.45), 0 4px 10px -2px rgba(15, 23, 42, 0.14);
        transition: transform 0.14s ease, filter 0.14s ease, opacity 0.14s ease;
        user-select: none;
        z-index: 2147483647;
      }

      .ll-pill:hover {
        filter: brightness(1.07);
        transform: translateY(-1px);
      }

      .ll-pill:active {
        transform: scale(0.97);
      }

      .ll-pill-dot {
        width: 7px;
        height: 7px;
        border-radius: 999px;
        background: #7DD3FC;
        display: inline-block;
      }

      .ll-popover {
        position: fixed;
        pointer-events: auto;
        width: 348px;
        max-width: calc(100vw - 24px);
        max-height: calc(100vh - 24px);
        display: flex;
        flex-direction: column;
        background: #FFFFFF;
        border: 1px solid #E2E8F0;
        border-radius: 16px;
        box-shadow: 0 18px 40px -10px rgba(15, 23, 42, 0.18), 0 6px 16px -6px rgba(79, 70, 229, 0.12);
        overflow: hidden;
        color: #0F172A;
        animation: llFadeIn 0.16s ease-out;
        z-index: 2147483647;
      }

      @keyframes llFadeIn {
        from { opacity: 0; transform: translateY(6px) scale(0.98); }
        to { opacity: 1; transform: translateY(0) scale(1); }
      }

      .ll-accent-bar {
        height: 3.5px;
        background: linear-gradient(135deg, #7C3AED 0%, #2563EB 100%);
      }

      .ll-header {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 10px;
        padding: 14px 16px 10px;
        border-bottom: 1px solid #F1F5F9;
      }

      .ll-brand {
        font-size: 10.5px;
        font-weight: 800;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        background: linear-gradient(135deg, #7C3AED 0%, #2563EB 100%);
        -webkit-background-clip: text;
        -webkit-text-fill-color: transparent;
      }

      .ll-word-row {
        display: flex;
        align-items: center;
        gap: 7px;
        margin-top: 3px;
        flex-wrap: wrap;
      }

      .ll-word {
        margin: 0;
        font-size: 19px;
        font-weight: 800;
        color: #0F172A;
        line-height: 1.2;
      }

      .ll-meta {
        margin-top: 4px;
        display: flex;
        align-items: center;
        gap: 6px;
        flex-wrap: wrap;
      }

      .ll-phonetic {
        font-size: 12px;
        font-weight: 500;
        color: #64748B;
      }

      .ll-pos {
        font-size: 10.5px;
        font-weight: 700;
        text-transform: uppercase;
        color: #4F46E5;
        background: #EEF2FF;
        border: 1px solid #C7D2FE;
        border-radius: 6px;
        padding: 1px 6px;
      }

      .ll-icon-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 28px;
        height: 28px;
        border-radius: 8px;
        border: 1px solid #E2E8F0;
        background: #FFFFFF;
        color: #64748B;
        cursor: pointer;
        transition: background 0.14s ease, color 0.14s ease, border-color 0.14s ease;
        flex-shrink: 0;
      }

      .ll-icon-btn:hover {
        background: #F8FAFC;
        color: #0F172A;
        border-color: #CBD5E1;
      }

      .ll-icon-btn.ll-audio {
        color: #4F46E5;
        background: #EEF2FF;
        border-color: #C7D2FE;
      }

      .ll-icon-btn.ll-audio:hover {
        background: #E0E7FF;
      }

      .ll-body {
        padding: 14px 16px 16px;
        overflow-y: auto;
        flex: 1 1 auto;
        min-height: 0;
        overscroll-behavior: contain;
      }

      .ll-loading {
        display: flex;
        flex-direction: column;
        gap: 10px;
        padding: 6px 0;
      }

      .ll-loading-row {
        display: flex;
        align-items: center;
        gap: 8px;
        font-size: 12.5px;
        font-weight: 600;
        color: #4F46E5;
      }

      .ll-spinner {
        width: 15px;
        height: 15px;
        border: 2px solid #E0E7FF;
        border-top-color: #6366F1;
        border-radius: 999px;
        animation: llSpin 0.7s linear infinite;
      }

      @keyframes llSpin {
        to { transform: rotate(360deg); }
      }

      .ll-skel {
        height: 36px;
        border-radius: 10px;
        background: linear-gradient(90deg, #F1F5F9 25%, #E2E8F0 50%, #F1F5F9 75%);
        background-size: 200% 100%;
        animation: llShimmer 1.2s infinite;
      }

      .ll-skel.sm { height: 54px; }

      @keyframes llShimmer {
        0% { background-position: 200% 0; }
        100% { background-position: -200% 0; }
      }

      .ll-field {
        margin-bottom: 11px;
      }

      .ll-label {
        display: block;
        margin-bottom: 5px;
        font-size: 11px;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.04em;
        color: #64748B;
      }

      .ll-input, .ll-textarea, .ll-select {
        width: 100%;
        border: 1px solid #E2E8F0;
        border-radius: 10px;
        padding: 8px 10px;
        font-size: 13px;
        font-weight: 500;
        color: #0F172A;
        background: #FFFFFF;
        outline: none;
        transition: border-color 0.14s ease, box-shadow 0.14s ease;
      }

      .ll-textarea {
        resize: vertical;
        min-height: 50px;
        line-height: 1.4;
      }

      .ll-input:focus, .ll-textarea:focus, .ll-select:focus {
        border-color: #6366F1;
        box-shadow: 0 0 0 3px rgba(99, 102, 241, 0.14);
      }

      .ll-ex-id {
        margin-top: 4px;
        font-size: 11.5px;
        color: #64748B;
        line-height: 1.4;
      }

      .ll-notice {
        padding: 10px 12px;
        border-radius: 10px;
        font-size: 12.5px;
        font-weight: 600;
        line-height: 1.45;
      }

      .ll-notice.warn {
        background: #FFFBEB;
        border: 1px solid #FDE68A;
        color: #92400E;
      }

      .ll-notice.error {
        background: #FEF2F2;
        border: 1px solid #FECACA;
        color: #B91C1C;
        margin-bottom: 10px;
      }

      .ll-notice.info {
        background: #F8FAFC;
        border: 1px solid #E2E8F0;
        color: #475569;
        margin-bottom: 10px;
      }

      .ll-btn-primary {
        width: 100%;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        padding: 10px 14px;
        border: none;
        border-radius: 11px;
        background: linear-gradient(135deg, #7C3AED 0%, #2563EB 100%);
        color: #FFFFFF;
        font-size: 13px;
        font-weight: 700;
        cursor: pointer;
        box-shadow: 0 6px 16px -4px rgba(79, 70, 229, 0.35);
        transition: filter 0.14s ease, transform 0.12s ease, opacity 0.14s ease;
      }

      .ll-btn-primary:hover:not(:disabled) {
        filter: brightness(1.06);
      }

      .ll-btn-primary:active:not(:disabled) {
        transform: scale(0.985);
      }

      .ll-btn-primary:disabled {
        opacity: 0.55;
        cursor: not-allowed;
      }

      .ll-success-box {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 8px;
        padding: 20px 10px;
        text-align: center;
      }

      .ll-success-icon {
        width: 44px;
        height: 44px;
        border-radius: 999px;
        background: #ECFDF5;
        border: 1px solid #A7F3D0;
        color: #059669;
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: 20px;
        font-weight: 800;
      }

      .ll-success-title {
        margin: 0;
        font-size: 15px;
        font-weight: 800;
        color: #065F46;
      }

      .ll-success-sub {
        margin: 0;
        font-size: 12px;
        color: #64748B;
      }

      .ll-locked-box {
        display: flex;
        flex-direction: column;
        align-items: center;
        text-align: center;
        padding: 14px 8px 6px;
        gap: 10px;
      }

      .ll-locked-icon {
        width: 44px;
        height: 44px;
        border-radius: 14px;
        background: #FEF3C7;
        border: 1px solid #FDE68A;
        color: #D97706;
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: 20px;
        font-weight: 800;
      }

      .ll-locked-title {
        margin: 0;
        font-size: 14.5px;
        font-weight: 800;
        color: #0F172A;
      }

      .ll-locked-desc {
        margin: 0;
        font-size: 12px;
        font-weight: 500;
        line-height: 1.5;
        color: #475569;
      }

      .ll-btn-upgrade {
        width: 100%;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        margin-top: 4px;
        padding: 10px 14px;
        border: none;
        border-radius: 11px;
        background: linear-gradient(135deg, #F59E0B 0%, #EA580C 100%);
        color: #FFFFFF;
        font-size: 12.5px;
        font-weight: 700;
        cursor: pointer;
        box-shadow: 0 6px 16px -4px rgba(245, 158, 11, 0.45);
        transition: filter 0.14s ease, transform 0.12s ease;
      }

      .ll-btn-upgrade:hover {
        filter: brightness(1.05);
      }

      .ll-btn-upgrade:active {
        transform: scale(0.985);
      }
    `;

    shadowRoot.appendChild(style);
    return shadowRoot;
  }

  function sendMessage(payload) {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(payload, (response) => {
          if (chrome.runtime.lastError) {
            resolve({
              ok: false,
              error: 'Ekstensi baru saja dimuat ulang. Refresh halaman lalu coba lagi.',
            });
            return;
          }
          resolve(response || { ok: false, error: 'Tidak ada respons dari ekstensi.' });
        });
      } catch {
        resolve({
          ok: false,
          error: 'Koneksi ekstensi terputus. Refresh halaman lalu coba lagi.',
        });
      }
    });
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function cleanHighlightedWord(raw) {
    return raw
      .replace(/^[\s.,!?;:"'()[\]{}“”‘’]+|[\s.,!?;:"'()[\]{}“”‘’]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function isValidHighlight(text) {
    if (!text || text.length < 2 || text.length > 40) return false;
    const words = text.split(/\s+/).filter(Boolean);
    if (words.length < 1 || words.length > 3) return false;
    // Wajib mengandung huruf alfabet bahasa Inggris & bukan URL/angka murni
    if (!/[a-zA-Z]/.test(text)) return false;
    if (/https?:\/\/|www\./i.test(text)) return false;
    return true;
  }

  function extractSurroundingSentence(selection, targetWord) {
    try {
      const nodeText = selection?.anchorNode?.textContent || '';
      if (!nodeText || nodeText.length < targetWord.length + 3) return '';
      const cleaned = nodeText.replace(/\s+/g, ' ').trim();
      const idx = cleaned.toLowerCase().indexOf(targetWord.toLowerCase());
      if (idx === -1) return cleaned.slice(0, 260);

      // Cari batas kalimat terdekat
      const before = cleaned.slice(0, idx);
      const after = cleaned.slice(idx);
      const startDot = Math.max(before.lastIndexOf('.'), before.lastIndexOf('!'), before.lastIndexOf('?'));
      const endMatch = after.search(/[.!?]/);
      const start = startDot >= 0 ? startDot + 1 : 0;
      const end = endMatch >= 0 ? idx + endMatch + 1 : cleaned.length;
      return cleaned.slice(start, end).trim().slice(0, 320);
    } catch {
      return '';
    }
  }

  function isEditableTarget(target) {
    if (!target || !(target instanceof Element)) return false;
    const tag = target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    if (target.isContentEditable) return true;
    return Boolean(target.closest('input, textarea, [contenteditable="true"]'));
  }

  function speakWord(word) {
    if (!word || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(word);
    utter.lang = 'en-US';
    utter.rate = 0.95;
    window.speechSynthesis.speak(utter);
  }

  // ==========================================================================
  // Floating Pill Button ("+ LingoLoop")
  // ==========================================================================

  function hidePill() {
    if (!shadowRoot) return;
    shadowRoot.querySelectorAll('.ll-pill').forEach((el) => el.remove());
  }

  function hidePopover(clearSelection = false) {
    if (autoCloseTimer) {
      clearTimeout(autoCloseTimer);
      autoCloseTimer = null;
    }
    hidePill();
    if (shadowRoot) {
      shadowRoot.querySelectorAll('.ll-popover').forEach((el) => el.remove());
    }
    if (clearSelection) {
      try {
        window.getSelection()?.removeAllRanges();
      } catch {
        // Abaikan jika browser membatasi clear selection
      }
    }
  }

  function showPill(rect) {
    const root = ensureShadowRoot();
    hidePill();

    const pill = document.createElement('button');
    pill.type = 'button';
    pill.className = 'll-pill';
    pill.innerHTML = `<span class="ll-pill-dot"></span><span>+ LingoLoop</span>`;

    // Posisi kapsul tepat di atas teks yang disorot (atau di bawah jika terlalu dekat atas)
    const pillWidth = 114;
    const pillHeight = 34;
    const margin = 8;

    let top = rect.top - pillHeight - margin;
    if (top < 10) {
      top = rect.bottom + margin;
    }
    let left = rect.left + rect.width / 2 - pillWidth / 2;
    left = Math.max(10, Math.min(window.innerWidth - pillWidth - 10, left));

    pill.style.top = `${Math.round(top)}px`;
    pill.style.left = `${Math.round(left)}px`;

    pill.addEventListener('mousedown', (e) => {
      e.preventDefault();
      e.stopPropagation();
    });

    pill.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      hidePill();
      openPopover(currentSelection.word, currentSelection.sentence, rect);
    });

    root.appendChild(pill);
  }

  // ==========================================================================
  // Floating Popover Card (AI Auto-Fill + Deck Selector + Save to Deck)
  // ==========================================================================

  function positionPopover(popoverEl, rect) {
    const width = Math.min(348, window.innerWidth - 24);
    const estimatedHeight = Math.min(430, window.innerHeight - 24);
    const margin = 10;

    let left = rect
      ? rect.left + rect.width / 2 - width / 2
      : window.innerWidth / 2 - width / 2;
    left = Math.max(12, Math.min(window.innerWidth - width - 12, left));

    let top = rect ? rect.bottom + margin : 24;
    if (top + estimatedHeight > window.innerHeight - 12) {
      if (rect && rect.top - estimatedHeight - margin >= 12) {
        top = rect.top - estimatedHeight - margin;
      } else {
        top = Math.max(12, window.innerHeight - estimatedHeight - 12);
      }
    }

    popoverEl.style.left = `${Math.round(left)}px`;
    popoverEl.style.top = `${Math.round(top)}px`;
  }

  function renderLockedPopover(popoverEl, bodyEl, code, customMessage) {
    const speakBtn = popoverEl.querySelector('#ll-speak-btn');
    if (speakBtn) speakBtn.style.display = 'none';

    const isExpired = code === 'SUBSCRIPTION_EXPIRED';
    const title = isExpired
      ? 'Masa Aktif Pro Berakhir'
      : 'Fitur Khusus LingoLoop Pro';
    const fallbackDesc = isExpired
      ? 'Masa aktif langganan LingoLoop Pro Anda telah habis. Perpanjang paket Pro di dashboard untuk kembali memakai extension.'
      : 'Browser Extension hanya tersedia untuk akun LingoLoop Pro aktif. Upgrade paket Anda di dashboard untuk membuka fitur ini.';

    bodyEl.innerHTML = `
      <div class="ll-locked-box">
        <div class="ll-locked-icon" aria-hidden="true">🔒</div>
        <h4 class="ll-locked-title">${escapeHtml(title)}</h4>
        <p class="ll-locked-desc">${escapeHtml(customMessage || fallbackDesc)}</p>
        <button type="button" id="ll-upgrade-btn" class="ll-btn-upgrade">
          ${isExpired ? 'Perpanjang Pro di Dashboard ↗' : 'Upgrade ke Pro di Dashboard ↗'}
        </button>
      </div>
    `;

    bodyEl.querySelector('#ll-upgrade-btn')?.addEventListener('click', () => {
      sendMessage({ type: 'OPEN_DASHBOARD' });
    });
  }

  async function openPopover(rawWord, sourceSentence = '', rect = null) {
    const word = cleanHighlightedWord(rawWord);
    if (!word) return;

    const root = ensureShadowRoot();
    hidePill();
    hidePopover();

    const popover = document.createElement('div');
    popover.className = 'll-popover';
    positionPopover(popover, rect);

    popover.innerHTML = `
      <div class="ll-accent-bar"></div>
      <div class="ll-header">
        <div>
          <div class="ll-brand">LingoLoop Clipper</div>
          <div class="ll-word-row">
            <h3 class="ll-word">${escapeHtml(word)}</h3>
            <button type="button" class="ll-icon-btn ll-audio" id="ll-speak-btn" title="Putar pelafalan">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path></svg>
            </button>
          </div>
          <div class="ll-meta" id="ll-meta-row"></div>
        </div>
        <button type="button" class="ll-icon-btn" id="ll-close-btn" title="Tutup">✕</button>
      </div>
      <div class="ll-body" id="ll-body">
        <div class="ll-loading">
          <div class="ll-loading-row">
            <span class="ll-spinner"></span>
            <span>Memverifikasi akses Pro &amp; mencari arti...</span>
          </div>
          <div class="ll-skel"></div>
          <div class="ll-skel sm"></div>
        </div>
      </div>
    `;

    root.appendChild(popover);

    popover.querySelector('#ll-close-btn')?.addEventListener('click', () => hidePopover(true));
    popover.querySelector('#ll-speak-btn')?.addEventListener('click', () => {
      if (!isLocalProActive()) return;
      speakWord(word);
    });

    const bodyEl = popover.querySelector('#ll-body');
    const metaEl = popover.querySelector('#ll-meta-row');

    // 1. Cek status login & Pro aktif terlebih dahulu langsung dari server bila belum active
    const statusRes = await sendMessage({ type: 'CHECK_PRO_STATUS', force: true });
    if (!root.contains(popover)) return;

    if (
      statusRes.code === 'NOT_LOGGED_IN' ||
      (statusRes.ok && !statusRes.data?.loggedIn)
    ) {
      const speakBtn = popover.querySelector('#ll-speak-btn');
      if (speakBtn) speakBtn.style.display = 'none';
      bodyEl.innerHTML = `
        <div class="ll-notice warn">
          Silakan login dulu lewat ikon <strong>LingoLoop</strong> di pojok kanan atas browser.
        </div>
      `;
      return;
    }

    if (
      (!statusRes.ok && isProLockedCode(statusRes.code)) ||
      (statusRes.ok && !statusRes.data?.is_pro)
    ) {
      const lockCode = statusRes.ok ? statusRes.data?.code : statusRes.code;
      const lockMsg = statusRes.ok ? statusRes.data?.message : statusRes.error;
      renderLockedPopover(popover, bodyEl, lockCode, lockMsg);
      positionPopover(popover, rect);
      return;
    }

    if (!statusRes.ok) {
      const speakBtn = popover.querySelector('#ll-speak-btn');
      if (speakBtn) speakBtn.style.display = 'none';
      bodyEl.innerHTML = `
        <div class="ll-notice error">${escapeHtml(
          statusRes.error || 'Gagal memverifikasi status langganan ke Backend.'
        )}</div>
      `;
      return;
    }

    // 2. Panggil Decks & AI Auto-Fill lewat background.js (endpoint terproteksi Pro)
    const [decksRes, autoFillRes] = await Promise.all([
      sendMessage({ type: 'GET_DECKS' }),
      sendMessage({ type: 'AUTO_FILL', word, context: 'daily' }),
    ]);

    // Pastikan popover belum ditutup user saat menunggu response
    if (!root.contains(popover)) return;

    // Jika user belum login
    if (decksRes.code === 'NOT_LOGGED_IN' || autoFillRes.code === 'NOT_LOGGED_IN') {
      const speakBtn = popover.querySelector('#ll-speak-btn');
      if (speakBtn) speakBtn.style.display = 'none';
      bodyEl.innerHTML = `
        <div class="ll-notice warn">
          Silakan login dulu lewat ikon <strong>LingoLoop</strong> di pojok kanan atas browser.
        </div>
      `;
      return;
    }

    // Jika backend menolak dengan 403 (PRO_REQUIRED / SUBSCRIPTION_EXPIRED)
    if (
      decksRes.status === 403 ||
      autoFillRes.status === 403 ||
      isProLockedCode(decksRes.code) ||
      isProLockedCode(autoFillRes.code)
    ) {
      const lockCode = isProLockedCode(decksRes.code)
        ? decksRes.code
        : autoFillRes.code;
      const lockMsg =
        decksRes.status === 403 ? decksRes.error : autoFillRes.error;
      renderLockedPopover(popover, bodyEl, lockCode, lockMsg);
      positionPopover(popover, rect);
      return;
    }

    const decks = decksRes.ok ? decksRes.data?.decks || [] : [];
    const defaultDeckId = decksRes.ok ? decksRes.data?.default_deck_id || '' : '';

    const aiData = autoFillRes.ok ? autoFillRes.data || {} : {};
    const aiWarning = !autoFillRes.ok ? autoFillRes.error : '';

    const displayWord = aiData.word || word;
    const phonetic = aiData.phonetic || '';
    const partOfSpeech = aiData.part_of_speech || '';
    const meaningId = aiData.meaning_id || '';
    const acceptedMeaningsId = Array.isArray(aiData.accepted_meanings_id)
      ? aiData.accepted_meanings_id
      : [];
    const synonyms = Array.isArray(aiData.synonyms) ? aiData.synonyms : [];
    const examples = Array.isArray(aiData.examples) ? aiData.examples : [];
    const firstExampleEn = examples[0]?.en || sourceSentence || '';
    const firstExampleId = examples[0]?.id || '';

    const wordTitleEl = popover.querySelector('.ll-word');
    if (wordTitleEl) wordTitleEl.textContent = displayWord;

    if (metaEl) {
      metaEl.innerHTML = `
        ${phonetic ? `<span class="ll-phonetic">${escapeHtml(phonetic)}</span>` : ''}
        ${partOfSpeech ? `<span class="ll-pos">${escapeHtml(partOfSpeech)}</span>` : ''}
      `;
    }

    if (decks.length === 0) {
      bodyEl.innerHTML = `
        <div class="ll-notice warn">
          ${
            decksRes.ok
              ? 'Kamu belum memiliki Deck. Buat Deck pertamamu di Dashboard LingoLoop terlebih dahulu.'
              : escapeHtml(decksRes.error || 'Gagal memuat daftar Deck.')
          }
        </div>
      `;
      return;
    }

    const deckOptionsHtml = decks
      .map(
        (d) =>
          `<option value="${escapeHtml(d.id)}" ${
            d.id === defaultDeckId ? 'selected' : ''
          }>${escapeHtml(d.title)} (${d.total_cards || 0} kata)</option>`
      )
      .join('');

    bodyEl.innerHTML = `
      ${
        aiWarning
          ? `<div class="ll-notice info">${escapeHtml(aiWarning)} Kamu tetap bisa mengisi arti secara manual di bawah.</div>`
          : ''
      }
      <div id="ll-error-slot"></div>
      <div class="ll-field">
        <label class="ll-label" for="ll-meaning-input">Arti Bahasa Indonesia</label>
        <input id="ll-meaning-input" class="ll-input" type="text" value="${escapeHtml(
          meaningId
        )}" placeholder="Ketik arti dalam bahasa Indonesia..." />
      </div>
      <div class="ll-field">
        <label class="ll-label" for="ll-example-input">Contoh Kalimat</label>
        <textarea id="ll-example-input" class="ll-textarea" placeholder="Contoh kalimat bahasa Inggris (opsional)">${escapeHtml(
          firstExampleEn
        )}</textarea>
        ${
          firstExampleId
            ? `<div class="ll-ex-id">${escapeHtml(firstExampleId)}</div>`
            : ''
        }
      </div>
      <div class="ll-field">
        <label class="ll-label" for="ll-deck-select">Simpan ke Deck</label>
        <select id="ll-deck-select" class="ll-select">${deckOptionsHtml}</select>
      </div>
      <button type="button" id="ll-save-btn" class="ll-btn-primary">Simpan ke Deck</button>
    `;

    // Reposisi ulang agar tidak terpotong batas bawah layar setelah konten terisi
    positionPopover(popover, rect);

    const deckSelect = popover.querySelector('#ll-deck-select');
    const meaningInput = popover.querySelector('#ll-meaning-input');
    const exampleInput = popover.querySelector('#ll-example-input');
    const saveBtn = popover.querySelector('#ll-save-btn');
    const errorSlot = popover.querySelector('#ll-error-slot');

    deckSelect?.addEventListener('change', () => {
      chrome.storage.local.set({ default_deck_id: deckSelect.value });
    });

    saveBtn?.addEventListener('click', async () => {
      const finalMeaning = (meaningInput?.value || '').trim();
      const finalDeckId = deckSelect?.value || '';
      const finalExampleEn = (exampleInput?.value || '').trim();

      if (!finalMeaning) {
        errorSlot.innerHTML = `<div class="ll-notice error">Arti bahasa Indonesia wajib diisi sebelum menyimpan.</div>`;
        meaningInput?.focus();
        return;
      }

      errorSlot.innerHTML = '';
      saveBtn.disabled = true;
      saveBtn.textContent = 'Menyimpan...';

      const finalExamples = [];
      if (finalExampleEn) {
        finalExamples.push({
          en: finalExampleEn,
          id: firstExampleId || finalMeaning,
        });
      }
      if (examples[1]?.en && examples[1]?.id) {
        finalExamples.push(examples[1]);
      }

      const saveRes = await sendMessage({
        type: 'SAVE_CARD',
        payload: {
          deck_id: finalDeckId,
          word: displayWord,
          phonetic,
          part_of_speech: partOfSpeech,
          meaning_id: finalMeaning,
          accepted_meanings_id: acceptedMeaningsId,
          synonyms,
          examples: finalExamples,
          source_sentence: sourceSentence || null,
          source_url: /^https?:\/\//i.test(window.location.href)
            ? window.location.href
            : null,
          source_type: 'extension',
        },
      });

      if (!saveRes.ok) {
        if (saveRes.status === 403 || isProLockedCode(saveRes.code)) {
          renderLockedPopover(popover, bodyEl, saveRes.code, saveRes.error);
          positionPopover(popover, rect);
          return;
        }
        saveBtn.disabled = false;
        saveBtn.textContent = 'Simpan ke Deck';
        errorSlot.innerHTML = `<div class="ll-notice error">${escapeHtml(
          saveRes.error || 'Gagal menyimpan kartu ke deck.'
        )}</div>`;
        return;
      }

      const chosenDeckName =
        deckSelect?.options?.[deckSelect.selectedIndex]?.text || 'Deck';
      bodyEl.innerHTML = `
        <div class="ll-success-box">
          <div class="ll-success-icon">✓</div>
          <p class="ll-success-title">Tersimpan ✓</p>
          <p class="ll-success-sub"><strong>${escapeHtml(
            displayWord
          )}</strong> masuk ke ${escapeHtml(chosenDeckName)}</p>
        </div>
      `;

      hidePill();
      autoCloseTimer = setTimeout(() => {
        hidePopover(true);
      }, 1500);
    });
  }

  // ==========================================================================
  // Event Listeners (Highlight Detection, Click Outside, Escape, Context Menu)
  // ==========================================================================

  document.addEventListener('mouseup', (event) => {
    // Abaikan interaksi di dalam Shadow DOM kita sendiri
    if (hostEl && (event.target === hostEl || event.composedPath().includes(hostEl))) {
      return;
    }

    // Jangan munculkan tombol "+ LingoLoop" baru jika popover sedang terbuka
    if (shadowRoot && shadowRoot.querySelector('.ll-popover')) {
      hidePill();
      return;
    }

    if (!floatingEnabled) return;
    if (isEditableTarget(event.target)) {
      hidePill();
      return;
    }

    // Tunda 10ms agar window.getSelection() stabil setelah mouseup
    setTimeout(async () => {
      const selection = window.getSelection();
      if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
        hidePill();
        return;
      }

      const cleaned = cleanHighlightedWord(selection.toString());
      if (!isValidHighlight(cleaned)) {
        hidePill();
        return;
      }

      const range = selection.getRangeAt(0);
      const rect = range.getBoundingClientRect();
      if (!rect || (rect.width === 0 && rect.height === 0)) {
        hidePill();
        return;
      }

      if (!isLocalProActive()) {
        hidePill();
        if (!hasAccessToken) return;

        if (Date.now() - lastSilentRecheckAt > PRO_UPGRADE_RECHECK_COOLDOWN_MS) {
          lastSilentRecheckAt = Date.now();
          const statusRes = await sendMessage({ type: 'CHECK_PRO_STATUS', force: true });
          if (statusRes?.ok && statusRes.data) {
            proStatus = statusRes.data.pro_status || (statusRes.data.is_pro ? 'active' : 'free');
            planExpiresAt = statusRes.data.plan_expires_at || null;
            proCheckedAt = Date.now();
          }
        }

        if (!isLocalProActive()) return;
      } else if (Date.now() - proCheckedAt > PRO_CACHE_TTL_MS) {
        void sendMessage({ type: 'CHECK_PRO_STATUS', force: true });
      }

      currentSelection = {
        word: cleaned,
        sentence: extractSurroundingSentence(selection, cleaned),
        rect,
      };
      showPill(rect);
    }, 10);
  });

  document.addEventListener('mousedown', (event) => {
    if (hostEl && (event.target === hostEl || event.composedPath().includes(hostEl))) {
      return;
    }
    hidePill();
    hidePopover();
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      hidePill();
      hidePopover(true);
    }
  });

  // Saat user kembali ke tab ini setelah upgrade di tab Dashboard, segarkan status Pro otomatis
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || !hasAccessToken) return;
    if (
      (!isLocalProActive() || Date.now() - proCheckedAt > PRO_CACHE_TTL_MS) &&
      Date.now() - lastSilentRecheckAt > PRO_UPGRADE_RECHECK_COOLDOWN_MS
    ) {
      lastSilentRecheckAt = Date.now();
      void sendMessage({ type: 'CHECK_PRO_STATUS', force: true });
    }
  });

  // Terima trigger dari Context Menu klik kanan ("Simpan ke LingoLoop")
  chrome.runtime.onMessage.addListener((message) => {
    if (message?.type !== 'LINGOLOOP_OPEN_POPOVER') return;
    const selection = window.getSelection();
    const rect =
      selection && selection.rangeCount > 0
        ? selection.getRangeAt(0).getBoundingClientRect()
        : null;
    const word = cleanHighlightedWord(message.word || selection?.toString() || '');
    const sentence = extractSurroundingSentence(selection, word);
    openPopover(word, sentence, rect && rect.width > 0 ? rect : null);
  });
})();
