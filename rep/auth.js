/* ============================================================
LSA AUTH MODULE v2 · Вход БЕЗ регистрации.
Доступ к личному кабинету выдаёт администратор вручную (admin.html → «Пользователи»).
============================================================ */
(() => {
'use strict';
const LS_USERS = 'lsa_users';
const LS_SESSION = 'lsa_session';
const $  = (s, c = document) => c.querySelector(s);
const $$ = (s, c = document) => [...c.querySelectorAll(s)];
const escH = s => String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');

/* ---------- Хранилище пользователей ---------- */
const USERS = {
  all() { try { return JSON.parse(localStorage.getItem(LS_USERS)) || []; } catch { return []; } },
  save(list) { localStorage.setItem(LS_USERS, JSON.stringify(list)); },
  find(id) { return USERS.all().find(u => u.id === id) || null; },
  byEmail(email) { return USERS.all().find(u => u.email === String(email).toLowerCase()) || null; },
  update(id, fn) {
    const list = USERS.all(); const u = list.find(x => x.id === id);
    if (!u) return null; fn(u); USERS.save(list); return u;
  }
};

/* ---------- Хэш пароля (тот же алгоритм, что в админке) ---------- */
function fallbackHash(str) {
  let h = 5381;
  for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0;
  return 'f' + (h >>> 0).toString(16);
}
async function hashPass(pass, salt) {
  if (window.crypto && crypto.subtle) {
    try {
      const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(salt + ':' + pass));
      return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
    } catch (e) {}
  }
  return fallbackHash(salt + ':' + pass);
}

/* ---------- Сессия ---------- */
function getSession() { try { return JSON.parse(localStorage.getItem(LS_SESSION)); } catch { return null; } }
function setSession(userId) { localStorage.setItem(LS_SESSION, JSON.stringify({ userId, t: Date.now() })); }
function logout() { localStorage.removeItem(LS_SESSION); }
function currentUser() {
  const s = getSession();
  return s && s.userId ? USERS.find(s.userId) : null;
}

/* ---------- Вход (регистрации нет) ---------- */
async function login(email, pass) {
  const u = USERS.byEmail(email);
  if (!u) return { ok: false, err: 'Аккаунт не найден. Доступ выдаёт администратор после оплаты.' };
  if (u.active === false) return { ok: false, err: 'Доступ приостановлен. Свяжитесь с поддержкой.' };
  const hash = await hashPass(pass, u.salt);
  if (hash !== u.passHash) return { ok: false, err: 'Неверный пароль' };
  setSession(u.id);
  return { ok: true, user: u };
}

/* ---------- Кнопка «Войти / Мой кабинет» в шапке сайта ---------- */
function updateAuthButtons() {
  const b = $('#loginBtn');
  if (!b) return;
  b.textContent = currentUser() ? 'Мой кабинет' : 'Войти';
}

/* ============================================================
ЛИЧНЫЙ КАБИНЕТ (cabinet.html)
============================================================ */
const DIRECTIONS = [
  ['body', 'Тело & Энергия'], ['style', 'Стиль & Имидж'], ['mind', 'Мышление & Цели'],
  ['relations', 'Отношения & Коммуникация'], ['money', 'Заработок & Карьера']
];
const LEAD_STATUS = { new: ['Новая', 'ac'], processing: ['В работе', 'or'], done: ['Закрыта', 'fr'] };
let cabBound = false;

function showAuth() {
  const a = $('#authScreen'), c = $('#cabScreen');
  if (a) a.hidden = false;
  if (c) c.hidden = true;
  const lo = $('#logoutBtn'), ub = $('#cabUserBadge');
  if (lo) lo.hidden = true;
  if (ub) ub.hidden = true;
}
function showCab(user) {
  const a = $('#authScreen'), c = $('#cabScreen');
  if (a) a.hidden = true;
  if (c) c.hidden = false;
  const lo = $('#logoutBtn'), ub = $('#cabUserBadge');
  if (lo) lo.hidden = false;
  if (ub) { ub.hidden = false; $('#cabUserName').textContent = user.name; }
  renderProfile(user);
  renderProducts(user);
  renderProgress(user);
  renderMyLeads(user);
  if (!cabBound) { bindCabinet(); cabBound = true; }
}
function renderProfile(u) {
  $('#pfName').value = u.name;
  $('#pfEmail').value = u.email;
  $('#pfTg').value = u.tg || '';
}
function renderProducts(u) {
  const badge = $('#prodFrBadge'), buy = $('#prodBuyBtn');
  if (u.franchise) { badge.textContent = 'Активна'; badge.className = 'badge ac'; if (buy) buy.hidden = true; }
  else { badge.textContent = 'Не оплачена'; badge.className = 'badge fr'; if (buy) buy.hidden = false; }
}
function renderProgress(u) {
  const box = $('#progList');
  if (!box) return;
  box.innerHTML = DIRECTIONS.map(([k, name]) => {
    const v = (u.progress && u.progress[k]) || 0;
    return `<div class="prog-row">
      <div class="prog-top"><b>${name}</b><span data-pv="${k}">${v}%</span></div>
      <input type="range" min="0" max="100" step="5" value="${v}" data-prog="${k}" aria-label="Прогресс: ${name}">
    </div>`;
  }).join('');
}
function renderMyLeads(u) {
  const box = $('#myLeads');
  if (!box) return;
  let leads = [];
  try { leads = JSON.parse(localStorage.getItem('lsa_leads')) || []; } catch {}
  const mine = leads.filter(l =>
    (l.userId && l.userId === u.id) ||
    (!l.userId && l.email && l.email.toLowerCase() === u.email)
  );
  if (!mine.length) {
    box.innerHTML = '<p style="color:var(--muted);font-size:.85rem">Заявок пока нет. <a href="index.html#franchise" style="color:var(--green)">Оставить заявку →</a></p>';
    return;
  }
  box.innerHTML = mine.map(l => {
    const [label, cls] = LEAD_STATUS[l.status] || ['—', 'fr'];
    const d = new Date(l.createdAt).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: '2-digit' });
    return `<div class="lead-item">
      <span><b>${escH(l.goal)}</b><span class="lead-date" style="display:block">${d}</span></span>
      <span class="badge ${cls}">${label}</span>
    </div>`;
  }).join('');
}
function bindCabinet() {
  $('#pfSave').addEventListener('click', () => {
    const u = currentUser(); if (!u) return;
    const name = $('#pfName').value.trim();
    if (name.length < 2) { $('#pfMsg').style.color = 'var(--red)'; $('#pfMsg').textContent = 'Укажите имя'; return; }
    USERS.update(u.id, x => { x.name = name; x.tg = $('#pfTg').value.trim(); });
    $('#pfMsg').style.color = 'var(--green)'; $('#pfMsg').textContent = 'Сохранено ✓';
    $('#cabUserName').textContent = name;
    setTimeout(() => { $('#pfMsg').textContent = ''; }, 2500);
  });
  $('#progList').addEventListener('input', e => {
    const r = e.target.closest('[data-prog]'); if (!r) return;
    const u = currentUser(); if (!u) return;
    const k = r.dataset.prog, v = +r.value;
    USERS.update(u.id, x => { x.progress = x.progress || {}; x.progress[k] = v; });
    const lbl = $(`[data-pv="${k}"]`); if (lbl) lbl.textContent = v + '%';
  });
  $('#logoutBtn').addEventListener('click', () => {
    logout();
    showAuth();
    updateAuthButtons();
  });
}

function initAuthPage() {
  // Только вход — регистрации нет
  $('#loginForm').addEventListener('submit', async e => {
    e.preventDefault();
    const err = $('#liErr'); err.textContent = '';
    const email = $('#liEmail').value.trim(), pass = $('#liPass').value;
    if (!email || !pass) { err.textContent = 'Заполните email и пароль'; return; }
    const res = await login(email, pass);
    if (!res.ok) { err.textContent = res.err; return; }
    updateAuthButtons();
    showCab(res.user);
  });
  const u = currentUser();
  if (u) showCab(u); else showAuth();
}

document.addEventListener('DOMContentLoaded', () => {
  updateAuthButtons();
  if ($('#authScreen')) initAuthPage();
});
})();