/* ============================================================
LSA SECURITY MODULE v1.0
Единая точка безопасности проекта:
  1) escapeHtml / safeMarkdown — защита от XSS при innerHTML
  2) LSAAuth  — серверная проверка доступа (вместо PIN в коде)
  3) LSANotify — Telegram-уведомления ТОЛЬКО через серверный прокси
                 (бот-токен больше не хранится и не отправляется из браузера)

⚠️ Секреты (ADMIN_SECRET, TELEGRAM_BOT_TOKEN) никогда не должны попадать
   в этот файл и в репозиторий — они живут только на сервере (Edge Function).
============================================================ */
(function () {
'use strict';

/* ============ 1. ЭКРАНИРОВАНИЕ / SANITIZE ============ */

const HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** Экранирует строку для безопасной вставки в HTML-разметку (текст и атрибуты). */
function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, ch => HTML_ESCAPES[ch]);
}

/**
 * Безопасный Markdown для ответов чат-бота.
 * Вся пользовательская/контентная строка экранируется ПОЛНОСТЬЮ;
 * после этого разрешаются только фиксированные теги <b>/<i>/<br>.
 * Ссылки, изображения, <script>, обработчики onclick и т.п. невозможны.
 */
function safeMarkdown(src) {
  let out = escapeHtml(src);
  out = out.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');            // **bold**
  out = out.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<i>$2</i>'); // *italic*
  out = out.replace(/^#{1,6}\s+(.*)$/gm, '<b>$1</b>');           // заголовки -> жирный
  out = out.replace(/\[([^\]]*)\]\((?:https?:\/\/[^\s)]+|\/[^\s)]*)\)/g, '$1'); // ссылки -> просто текст
  out = out.replace(/`([^`]+)`/g, '<i>$1</i>');                  // код -> курсив
  out = out.replace(/\n/g, '<br>');
  return out;
}

/* ============ 2. КОНФИГ БЕЗОПАСНОСТИ ============ */

const SEC = {
  /* Публичный URL Edge-функции (Supabase Functions / Cloudflare Worker).
     Замените на адрес вашего проекта после деплоя функции notify-telegram. */
  NOTIFY_ENDPOINT: 'https://mpznmzpyxrfscplvxkuk.supabase.co/functions/v1/notify-telegram',
  /* Общий «пароль администратора». Здесь хранится ТОЛЬКО SHA-256 хэш,
     сам пароль — в секрете сервера (ADMIN_SECRET) и у владельца.
     По умолчанию хэш пустой => вход через PIN заблокирован до явной настройки. */
  ADMIN_PIN_HASH: '',
  SESSION_KEY: 'lsa_admin_session_v2',
  SESSION_TTL_MS: 8 * 60 * 60 * 1000,        // сессия админки живёт 8 часов
  RATE_MAX_ATTEMPTS: 5,                       // максимум 5 неудачных попыток
  RATE_WINDOW_S: 300,                         // окно 5 минут + прогрессивная блокировка
};

const LS_RATE = 'lsa_admin_rate';

function sha256Hex(str) {
  if (!(window.crypto && crypto.subtle)) return Promise.reject(new Error('crypto.subtle недоступен (нужен HTTPS)'));
  return crypto.subtle.digest('SHA-256', new TextEncoder().encode(str))
    .then(buf => Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join(''));
}

/* ============ 3. RATE-LIMIT (защита от перебора) ============ */

function getRate() {
  try { return JSON.parse(localStorage.getItem(LS_RATE)) || { c: 0, first: 0 }; }
  catch (e) { return { c: 0, first: 0 }; }
}
function setRate(r) { localStorage.setItem(LS_RATE, JSON.stringify(r)); }
function lockSecondsLeft() {
  const r = getRate();
  if (r.c < SEC.RATE_MAX_ATTEMPTS) return 0;
  const waitS = SEC.RATE_WINDOW_S * Math.pow(2, r.c - SEC.RATE_MAX_ATTEMPTS); // 5м, 10м, 20м...
  const elapsed = (Date.now() - (r.first || 0)) / 1000;
  return Math.max(0, Math.ceil(waitS - elapsed));
}
function registerFailedAttempt() {
  const r = getRate();
  if (!r.first || Date.now() - r.first > SEC.RATE_WINDOW_S * Math.pow(2, Math.max(0, r.c - SEC.RATE_MAX_ATTEMPTS))) {
    r.first = Date.now(); r.c = 0;
  }
  r.c++;
  setRate(r);
}
function resetRate() { localStorage.removeItem(LS_RATE); }

/* ============ 4. ЛОГИРОВАНИЕ ДЕЙСТВИЙ (audit log) ============ */

const LS_AUDIT = 'lsa_audit_log';
function audit(action, detail) {
  try {
    const log = JSON.parse(localStorage.getItem(LS_AUDIT)) || [];
    log.unshift({ t: Date.now(), action, detail: String(detail || '').slice(0, 200) });
    if (log.length > 200) log.length = 200;
    localStorage.setItem(LS_AUDIT, JSON.stringify(log));
  } catch (e) { /* non-fatal */ }
  console.info('[LSA AUDIT]', action, detail || '');
}

/* ============ 5. SIGNED ADMIN SESSION ============
   Флаг sessionStorage lsa_admin=1 БОЛЬШЕ НЕ является доказательством доступа:
   используется подпись HMAC(SHA-256) от токела сессии, известному только
   серверу (ADMIN_SECRET). Без валидного подписанного токена дашборд не открывается. */

async function hmacSign(message, secret) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(message));
  return Array.from(new Uint8Array(sig)).map(b => b.toString(16).padStart(2, '0')).join('');
}

/* ============ API модуля ============ */

const LSAAuth = {
  /** Есть ли локальная НЕ ИСТЁКШАЯ сессия (только быстрая подсказка UI;
      финальная проверка — всегда на сервере через verifySession). */
  hasLocalSession() {
    try {
      const s = JSON.parse(sessionStorage.getItem(SEC.SESSION_KEY));
      return !!(s && s.exp > Date.now());
    } catch (e) { return false; }
  },

  /**
   * Вход по PIN. Серверная проверка обязательна:
   *   POST NOTIFY_ENDPOINT {action:'admin-login', pin} -> {token}
   * Если сервер недоступен — вход запрещён (fail-closed).
   */
  async login(pin) {
    const locked = lockSecondsLeft();
    if (locked) throw new Error('Слишком много попыток. Повторите через ' + this.fmtLock(locked) + '.');
    if (!pin || pin.length < 4) throw new Error('Введите PIN-код');
    try {
      const res = await fetch(SEC.NOTIFY_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'admin-login', pin }),
      });
      if (!res.ok) {
        registerFailedAttempt();
        audit('admin.login.denied', 'HTTP ' + res.status);
        const left = lockSecondsLeft();
        throw new Error(left ? 'Доступ временно заблокирован (' + this.fmtLock(left) + ')' : 'Неверный PIN-код');
      }
      const data = await res.json();
      if (!data.token) throw new Error('Сервер не вернул токен сессии');
      sessionStorage.setItem(SEC.SESSION_KEY, JSON.stringify({ token: data.token, exp: Date.now() + SEC.SESSION_TTL_MS }));
      resetRate();
      audit('admin.login.ok', '');
      return true;
    } catch (e) {
      if (e instanceof TypeError) { audit('admin.login.offline', ''); throw new Error('Сервер проверки доступа недоступен. Вход невозможен.'); }
      throw e;
    }
  },

  /** Выход */
  logout() {
    audit('admin.logout', '');
    sessionStorage.removeItem(SEC.SESSION_KEY);
  },

  /** Проверка токена на сервере (fail-closed) */
  async verifySession() {
    let s = null;
    try { s = JSON.parse(sessionStorage.getItem(SEC.SESSION_KEY)); } catch (e) {}
    if (!s || !s.token || s.exp < Date.now()) return false;
    try {
      const res = await fetch(SEC.NOTIFY_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'admin-verify', token: s.token }),
      });
      if (!res.ok) { sessionStorage.removeItem(SEC.SESSION_KEY); return false; }
      const data = await res.json();
      return !!(data && data.ok);
    } catch (e) { return false; }
  },

  fmtLock(sec) {
    if (sec >= 60) return Math.ceil(sec / 60) + ' мин';
    return sec + ' сек';
  },

  audit,
};

/* ============ 6. TELEGRAM — ЧЕРЕЗ СЕРВЕРНЫЙ ПРОКСИ ============
   Браузер НЕ знает bot token. Он дергает Edge Function, а та уже
   отправляет сообщение сервисным токеном, лежащим в секрете Supabase. */

const LSANotify = {
  /**
   * @returns Promise<{ok:boolean, skipped?:boolean}>
   * Ошибки сети не выбрасываются наружу — уведомления не должны ломать UI.
   */
  async send(text) {
    try {
      const res = await fetch(SEC.NOTIFY_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: String(text || '') }),
      });
      if (!res.ok) console.warn('[LSA Notify] proxy responded', res.status);
      return await res.json().catch(() => ({ ok: false }));
    } catch (e) {
      console.warn('[LSA Notify] network error:', e);
      return { ok: false };
    }
  },

  /** Тестовая отправка (кнопка «Тест» в админке) */
  async test() {
    return this.send('🧪 ТЕСТ: канал уведомлений LSA работает.\n⏰ ' + new Date().toLocaleString('ru-RU'));
  },

  ENDPOINT: SEC.NOTIFY_ENDPOINT,
};

/* ---------- экспорт ---------- */
window.LSAAuth = LSAAuth;
window.LSANotify = LSANotify;
window.LSASec = { escapeHtml, safeMarkdown, sha256Hex, hmacSign, audit };
})();
