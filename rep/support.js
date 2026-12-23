/* ============================================================
   LSA SUPPORT MODULE v5
   + Мини-CMS: бот отвечает актуальными ценами из lsa_settings
   + Авто-инкремент «Занято мест» при каждой заявке
   + Telegram-webhook: заявки и сообщения чата → в ваш TG
   + Воронка формы: события form_open / step1 / step2 / success
   + UTM-метки в заявках
   + Чат с авто-ботом и ответами оператора из админки
   ============================================================ */
(() => {
  'use strict';

  const LS_LEADS    = 'lsa_leads';
  const LS_CHAT     = 'lsa_chat';
  const LS_VID      = 'lsa_vid';
  const LS_TG       = 'lsa_tg';
  const LS_FUNNEL   = 'lsa_funnel';
  const LS_SETTINGS = 'lsa_settings';

  const channel = ('BroadcastChannel' in window) ? new BroadcastChannel('lsa-admin') : null;
  const $   = s => document.querySelector(s);
  const val = s => { const el = $(s); return el ? el.value.trim() : ''; };
  const uid = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

  console.info('[LSA] support module v5 loaded');

  /* ---------- ID посетителя ---------- */
  function getVid() {
    let v = localStorage.getItem(LS_VID);
    if (!v) { v = 'V-' + Math.random().toString(36).slice(2, 8).toUpperCase(); localStorage.setItem(LS_VID, v); }
    return v;
  }
  const VID = getVid();
  
  /* ---------- Реферальный код из ссылки ?ref= ---------- */
	(function captureRef(){
	try{
	const r = new URLSearchParams(location.search).get('ref');
	if (r) localStorage.setItem('lsa_ref', JSON.stringify({ code: r.trim().toUpperCase(), t: Date.now() }));
	}catch(e){}
	})();
	const getRef = () => { try { return (JSON.parse(localStorage.getItem('lsa_ref')) || {}).code || null; } catch (e) { return null; } };

  /* ---------- UTM-метки ---------- */
  function getUTM() {
    const p = new URLSearchParams(location.search), u = {};
    ['utm_source','utm_medium','utm_campaign','utm_term','utm_content'].forEach(k => {
      const v = p.get(k); if (v) u[k] = v;
    });
    return u;
  }

  /* ---------- Мини-CMS: настройки для бота ---------- */
  function cmsSettings() {
    try { return JSON.parse(localStorage.getItem(LS_SETTINGS)) || {}; } catch { return {}; }
  }

  /* ---------- Telegram-webhook ---------- */
  function tgCfg() {
    try { return JSON.parse(localStorage.getItem(LS_TG)) || null; } catch { return null; }
  }
  function tgSend(text) {
    const cfg = tgCfg();
    if (!cfg || !cfg.enabled || !cfg.token || !cfg.chatId) return;
    fetch(`https://api.telegram.org/bot${cfg.token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: cfg.chatId, text }),
    })
      .then(r => { if (!r.ok) console.warn('[LSA] TG send failed:', r.status); })
      .catch(e => console.warn('[LSA] TG network error:', e));
  }

  /* ---------- Воронка ---------- */
  function funnel(type) {
	try {
	  const ev = JSON.parse(localStorage.getItem(LS_FUNNEL)) || [];
	  ev.forEach(x => { if (!x.id) x.id = 'FE-' + Math.random().toString(36).slice(2, 10); }); // миграция старых событий
	  ev.push({ id: 'FE-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7), type, t: Date.now() });
	  if (ev.length > 3000) ev.splice(0, ev.length - 3000);
	  localStorage.setItem(LS_FUNNEL, JSON.stringify(ev));
	  if (channel) channel.postMessage({ type: 'funnel' });
	} catch (e) {}
  }

  function initFunnel() {
    const modal = document.getElementById('legendaryModal');
    const s2 = document.querySelector('[data-lg-step="2"]');
    const s3 = document.querySelector('[data-lg-step="3"]');
    if (!modal || !s2 || !s3) return;
    let cycle = false;
    new MutationObserver(() => {
      const open = modal.classList.contains('open');
      if (open && !cycle) { cycle = true; funnel('form_open'); }
      if (!open) {
        cycle = false;
        delete s2.dataset.counted; delete s3.dataset.counted;
        return;
      }
      if (!s2.hidden && !s2.dataset.counted) { s2.dataset.counted = '1'; funnel('step1'); }
      if (!s3.hidden && !s3.dataset.counted) { s3.dataset.counted = '1'; funnel('step2'); funnel('success'); }
    }).observe(modal, { attributes: true, attributeFilter: ['class', 'hidden'], subtree: true });
  }

  /* ---------- Общий чат-стор ---------- */
  const Chat = {
    all() {
      try {
        return (JSON.parse(localStorage.getItem(LS_CHAT)) || []).map((m, i) => ({
          id: m.id || ('legacy' + i), vid: m.vid || 'legacy',
          from: m.from || 'user', text: m.text || '', t: m.t || Date.now(),
        }));
      } catch { return []; }
    },
    save(list) {
      localStorage.setItem(LS_CHAT, JSON.stringify(list));
      if (channel) channel.postMessage({ type: 'chat' });
    },
    push(msg) {
      const list = Chat.all();
      msg.id = msg.id || uid('m'); msg.t = msg.t || Date.now(); msg.vid = msg.vid || VID;
      list.push(msg); Chat.save(list);
      return msg;
    },
    mine() { return Chat.all().filter(m => m.vid === VID); },
  };

  /* ---------- Заявки ---------- */
  const Store = {
    getLeads() { try { return JSON.parse(localStorage.getItem(LS_LEADS)) || []; } catch { return []; } },
    saveLead(data) {
      try {
        const leads = Store.getLeads();
        const now = Date.now();
        const dup = leads.find(l => l.name === data.name && l.contact === data.contact && now - new Date(l.createdAt).getTime() < 5000);
        if (dup) return dup;
			let sess = null; try { sess = JSON.parse(localStorage.getItem('lsa_session')); } catch {}
			const lead = {
			id: 'LSA-' + now.toString(36).toUpperCase(),
			createdAt: new Date().toISOString(), status: 'new',
			userId: sess && sess.userId ? sess.userId : null, refCode: getRef(),
			name: data.name || '—', contact: data.contact || '—',
          email: data.email || '', about: data.about || '',
          goal: data.goal || '—', source: data.source || 'franchise',
          utm: getUTM(), tags: [], notes: [], history: [], nextStep: null,
        };
        leads.unshift(lead);
        localStorage.setItem(LS_LEADS, JSON.stringify(leads));
        if (channel) channel.postMessage({ type: 'new-lead', id: lead.id });
        console.info('[LSA] Заявка сохранена:', lead.id);

        // 🔼 Мини-CMS: «Занято мест» +1 (функция приходит из admin.html)
        if (typeof window.incrementSpotsTaken === 'function') window.incrementSpotsTaken();

        // 🔔 Telegram-уведомление о заявке
        const cfg = tgCfg();
        if (cfg && cfg.notifyLeads !== false) {
          const u = lead.utm && Object.keys(lead.utm).length
            ? `\n🔗 UTM: ${Object.entries(lead.utm).map(([k, v]) => v).join(' / ')}` : '';
          tgSend(
            `🟢 НОВАЯ ЗАЯВКА LSA ${lead.id}\n👤 ${lead.name}\n📞 ${lead.contact}` +
            (lead.email ? `\n✉️ ${lead.email}` : '') +
            `\n🎯 Цель: ${lead.goal}\n📦 Источник: ${lead.source === 'academy' ? 'Академия' : 'Франшиза'}` +
            u + `\n⏰ ${new Date().toLocaleString('ru-RU')}`
          );
        }
        return lead;
      } catch (e) { console.error('[LSA] saveLead error', e); return null; }
    },
  };
  window.LSA = Object.assign(window.LSA || {}, Store);

  /* Автономный перехват заявки (шаг 3) */
  function initLeadCapture() {
    const step3 = document.querySelector('[data-lg-step="3"]');
    if (!step3) return;
    let source = 'franchise';
    document.addEventListener('click', e => {
      const b = e.target.closest('[data-open-legendary]');
      if (b) source = b.dataset.openLegendary || 'franchise';
    }, true);
    new MutationObserver(() => {
      if (!step3.hidden && !step3.dataset.sent) {
        step3.dataset.sent = '1';
        const goalEl = document.querySelector('input[name="lgGoal"]:checked');
        Store.saveLead({
          name: val('#lgName'), contact: val('#lgContact'), email: val('#lgEmail'),
          about: val('#lgAbout'), goal: goalEl ? goalEl.value : '—', source,
        });
      }
      if (step3.hidden) delete step3.dataset.sent;
    }).observe(step3, { attributes: true, attributeFilter: ['hidden'] });
  }

  /* ---------- Чат-виджет: ответы бота с актуальными ценами ---------- */
  function answers() {
    const s  = cmsSettings();
    const pf = s.priceFranchise || 39;
    const pa = s.priceAcademy   || 99;
    return {
      greeting: 'Привет! Я помощник LSA 👋 Отвечу на частые вопросы, а если нужно — подключу оператора прямо в этот чат.',
      price:    `Франшиза — <b>$${pf} единоразово</b>: мануал, все инструменты и бонусы на $465.<br>Академия — <b>$${pa}/мес</b>, откроется в следующем потоке.`,
      diff:     `Франшиза — входной билет: мануал и инструменты, <b>один раз $${pf}</b>.<br>Академия — сопровождение за <b>$${pa}/мес</b>: эфиры, комьюнити, разборы.`,
      time:     'Достаточно <b>30–45 минут в день</b>: модуль → действие → отметка в трекере.',
      refund:   'Если в течение <b>7 дней</b> поймёте, что система не ваша — вернём оплату без вопросов.',
      human:    'Конечно! Сейчас позову оператора — он ответит прямо здесь. А заявку можно оставить по кнопке ниже.',
      fallback: 'Передал вопрос оператору — он ответит в этом чате 🙂 А пока спросите «цена», «франшиза», «академия» или «возврат».',
    };
  }

  function route(text, A) {
    const t = text.toLowerCase();
    if (/привет|здравств|добрый|хай|hello|hi/.test(t)) return A.greeting;
    if (/цен|стоим|сколько стоит|прайс|\$\d+/.test(t)) return A.price;
    if (/возврат|вернуть|гарант/.test(t)) return A.refund;
    if (/времени|успева|занят/.test(t)) return A.time;
    if (/франшиз|мануал|академ|подписк|эфир|комьюнит/.test(t)) return A.diff;
    if (/человек|оператор|менеджер|куратор|связат/.test(t)) return A.human;
    return A.fallback;
  }

  function initChat() {
    const fab = $('#supportFab'), panel = $('#supportPanel'), closeBtn = $('#supportClose');
    const body = $('#supportBody'), form = $('#supportForm'), input = $('#supportText');
    const chips = $('#supportChips'), unread = $('#supportUnread');
    if (!fab || !panel) { console.error('[LSA] Разметка чата не найдена'); return; }

    let isOpen = false, greeted = false, unreadCount = 0;
    const rendered = new Set();
    const scrollDown = () => { body.scrollTop = body.scrollHeight; };

    function renderMsg(m) {
      const div = document.createElement('div');
      div.className = 'msg ' + m.from;
      if (m.from === 'bot') div.innerHTML = m.text; else div.textContent = m.text;
      body.appendChild(div);
    }

    function sync() {
      let added = false;
      Chat.mine().forEach(m => {
        if (rendered.has(m.id)) return;
        rendered.add(m.id); renderMsg(m); added = true;
        if (m.from === 'admin' && !isOpen) {
          unreadCount++;
          if (unread) { unread.textContent = unreadCount; unread.hidden = false; }
          fab.classList.add('nudge'); setTimeout(() => fab.classList.remove('nudge'), 800);
        }
      });
      if (added) scrollDown();
    }

    function showTyping() {
      const t = document.createElement('div');
      t.className = 'msg bot typing'; t.innerHTML = '<i></i><i></i><i></i>';
      body.appendChild(t); scrollDown(); return t;
    }

    function botReply(userText) {
      const typing = showTyping();
      setTimeout(() => {
        typing.remove();
        const A = answers();
        let html = route(userText, A);
        if (html === A.human) html += '<button type="button" class="chat-action">Оставить заявку</button>';
        Chat.push({ from: 'bot', text: html });
        sync();
      }, 650 + Math.random() * 550);
    }

    function pushUser(text) {
      Chat.push({ from: 'user', text });
      sync();
      // 🔔 Telegram-уведомление о сообщении клиента
      const cfg = tgCfg();
      if (cfg && cfg.notifyChat !== false) {
        tgSend(`💬 СООБЩЕНИЕ В ЧАТЕ\n👤 ${VID}\n💬 ${text}\n⏰ ${new Date().toLocaleString('ru-RU')}`);
      }
    }

    function setOpen(v) {
      isOpen = v;
      panel.classList.toggle('open', v);
      fab.classList.toggle('active', v);
      fab.setAttribute('aria-expanded', String(v));
      if (v) {
        if (!greeted && !Chat.mine().length) Chat.push({ from: 'bot', text: answers().greeting });
        greeted = true;
        unreadCount = 0;
        if (unread) unread.hidden = true;
        sync();
        setTimeout(() => input && input.focus(), 120);
      }
    }

    fab.addEventListener('click', () => setOpen(!isOpen));
    if (closeBtn) closeBtn.addEventListener('click', () => setOpen(false));
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && isOpen) setOpen(false); });

    form.addEventListener('submit', e => {
      e.preventDefault();
      const text = input.value.trim(); if (!text) return;
      pushUser(text); input.value = ''; botReply(text);
    });

    chips.addEventListener('click', e => {
      const btn = e.target.closest('[data-q]'); if (!btn) return;
      pushUser(btn.textContent.trim()); botReply(btn.textContent.trim());
    });

    body.addEventListener('click', e => {
      if (!e.target.closest('.chat-action')) return;
      const opener = document.querySelector('[data-open-legendary="franchise"]');
      if (opener) opener.click();
      setOpen(false);
    });

    // Реальное время: ответы оператора из админки
    if (channel) channel.addEventListener('message', ev => { if (ev.data && ev.data.type === 'chat') sync(); });
    window.addEventListener('storage', e => { if (e.key === LS_CHAT) sync(); });
	setInterval(sync, 2000);
	sync();
	try{ if (new URLSearchParams(location.search).get('chat')==='1' || location.hash==='#support') setTimeout(()=>setOpen(true),300); }catch(e){}
  }

  document.addEventListener('DOMContentLoaded', () => {
    initFunnel();
    initLeadCapture();
    initChat();
  });
})();