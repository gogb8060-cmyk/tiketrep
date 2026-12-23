/* ============================================================
Supabase Edge Function: notify-telegram
Назначения:
  1) Проксирование Telegram-уведомлений (бот-токен живёт ТОЛЬКО в секретах
     сервера, никогда не попадает в браузер/репозиторий).
  2) Серверная проверка PIN администратора + выдача подписанной сессии.

Деплой:   supabase functions deploy notify-telegram --no-verify-jwt
Секреты (один раз, через CLI или дашборд):
  supabase secrets set TELEGRAM_BOT_TOKEN=123456:ABC...
  supabase secrets set TELEGRAM_CHAT_ID=-1001234567890
  supabase secrets set ADMIN_PIN=<ваш новый PIN, НЕ 2580>
  supabase secrets set ADMIN_SESSION_SECRET=<случайная строка 32+ символов>

Пример вызова из браузера (см. rep/security.js):
  POST {action:'notify', text:'...'}            -> {ok:true}
  POST {action:'admin-login', pin:'...'}        -> {token:'...'} | 401
  POST {action:'admin-verify', token:'...'}     -> {ok:true|false}
============================================================ */

const encoder = new TextEncoder();

const TELEGRAM_BOT_TOKEN = Deno.env.get('TELEGRAM_BOT_TOKEN') || '';
const TELEGRAM_CHAT_ID = Deno.env.get('TELEGRAM_CHAT_ID') || '';
const ADMIN_PIN = Deno.env.get('ADMIN_PIN') || '';
const SESSION_SECRET = Deno.env.get('ADMIN_SESSION_SECRET') || '';
const SESSION_TTL_S = 8 * 60 * 60; // 8 часов

const CORS = {
  'Access-Control-Allow-Origin': '*', // при желании сузьте до домена сайта
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (obj: unknown, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

/* ---------- HMAC-SHA256 для подписи токена сессии ---------- */
async function hmac(message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw', encoder.encode(SESSION_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(message));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function issueToken(): Promise<string> {
  const payload = { exp: Math.floor(Date.now() / 1000) + SESSION_TTL_S, iat: Math.floor(Date.now() / 1000) };
  const body = btoa(JSON.stringify(payload));
  const sig = await hmac(body);
  return `${body}.${sig}`;
}

async function checkToken(token: string): Promise<boolean> {
  if (!token || !token.includes('.')) return false;
  const [body, sig] = token.split('.');
  const expected = await hmac(body);
  if (sig.length !== expected.length) return false;
  // constant-time сравнение
  let diff = 0;
  for (let i = 0; i < sig.length; i++) diff |= sig.charCodeAt(i) ^ expected.charCodeAt(i);
  if (diff !== 0) return false;
  try {
    const payload = JSON.parse(atob(body));
    return payload.exp > Math.floor(Date.now() / 1000);
  } catch { return false; }
}

/* ---------- константное сравнение PIN ---------- */
function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/* ---------- отправка в Telegram ---------- */
async function tgSend(text: string): Promise<Response> {
  return fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: TELEGRAM_CHAT_ID, text, disable_web_page_preview: true }),
  });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);

  let data: any;
  try { data = await req.json(); } catch { return json({ error: 'bad json' }, 400); }

  /* --- вход администратора --- */
  if (data.action === 'admin-login') {
    if (!ADMIN_PIN) return json({ error: 'ADMIN_PIN is not configured on server' }, 500);
    const pin = String(data.pin || '');
    if (pin.length > 64 || !safeEqual(pin, ADMIN_PIN)) {
      console.warn('[notify] failed admin login attempt');
      return json({ error: 'invalid pin' }, 401);
    }
    return json({ token: await issueToken() });
  }

  /* --- проверка сессии --- */
  if (data.action === 'admin-verify') {
    return json({ ok: await checkToken(String(data.token || '')) });
  }

  /* --- уведомление (по умолчанию) --- */
  const text = String(data.text || '').slice(0, 4000);
  if (!text.trim()) return json({ error: 'empty text' }, 400);
  if (!TELEGRAM_BOT_TOKEN || !TELEGRAM_CHAT_ID) {
    return json({ ok: false, skipped: true, reason: 'telegram not configured' }, 200);
  }
  const res = await tgSend(text);
  const body = await res.json().catch(() => ({}));
  return json({ ok: res.ok && !!body?.ok }, res.ok ? 200 : 502);
});
