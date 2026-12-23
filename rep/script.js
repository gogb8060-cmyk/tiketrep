/* ============================================================
   LSA — LIVE SYSTEM ATLAS · script.js (полная версия + мини-CMS)
   Логика: шапка, счётчики, скрамбл, reveal, аккордеон,
   модальные окна (программа / франшиза / заявка в 3 шага),
   мини-CMS: применение настроек (lsa_settings) и контента (lsa_content).
   ============================================================ */
(() => {
  'use strict';

  const REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const $ = (s, c = document) => c.querySelector(s);
  const $$ = (s, c = document) => [...c.querySelectorAll(s)];
  const rand = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;
  const escapeHtml = s =>
    String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

  document.addEventListener('DOMContentLoaded', () => {
    applyCMSContent(); // сначала тексты
    applyCMSSettings(); // потом цены — настройки всегда побеждают
    initHeader();
    initReveal();
    initScramble();
    initLiveCounters();
    initCountUp();
    initAccordion();
    initModals();
    initProgramModal();
    initLegendary();

    // Франшиза = текстовый мануал: показываем оглавление в модалке франшизы
    (function attachManual() {
      const fmBody = document.querySelector('#franchiseModal .modal-body');
      if (!fmBody || fmBody.querySelector('.manual-block')) return;
      let manual = null;
      try {
        manual = JSON.parse(localStorage.getItem('lsa_manual'));
      } catch (e) {}
      if (!manual || !Array.isArray(manual.chapters) || !manual.chapters.length) return;
      const wrap = document.createElement('div');
      wrap.className = 'manual-block';
      wrap.innerHTML =
        `<h4 class="pm-h">📘 ${escapeHtml(manual.title || 'Мануал')} · глав: ${manual.chapters.length}</h4>` +
        (manual.intro
          ? `<p style="color:var(--muted);font-size:.85rem;margin-bottom:14px">${escapeHtml(manual.intro)}</p>`
          : '') +
        `<ul class="pm-modules">${manual.chapters.map(c => `<li>${escapeHtml(c.title)}</li>`).join('')}</ul>`;
      const guar = fmBody.querySelector('.pm-guarantee');
      fmBody.insertBefore(wrap, guar || null);
    })();
  });

  /* ============================================================
     МИНИ-CMS: НАСТРОЙКИ (вкладка «⚙ Настройки» в админке)
     ============================================================ */
function applyCMSSettings() {
  let s = null;
  try { s = JSON.parse(localStorage.getItem('lsa_settings')); } catch { s = null; }
  if (!s) return;

  // 1. Цены — через .price-now/.price-old/.academy-price b
  if (s.priceFranchise) {
    $$('.price-now').forEach(el => { el.textContent = '$' + s.priceFranchise; });
    $$('.pf').forEach(el => { el.textContent = '$' + s.priceFranchise; });
    $$('a.btn, button.btn').forEach(el => {
      const txt = el.textContent;
      if ((/Франшиз/i.test(txt) || /сейчас — \$\d+/.test(txt)) && /\$\d+/.test(txt)) {
        el.textContent = txt.replace(/\$\d+/, '$' + s.priceFranchise);
      }
    });
  }
  if (s.priceFranchiseOld) {
    $$('.price-old').forEach(el => { el.textContent = '$' + s.priceFranchiseOld; });
  }
  if (s.priceAcademy) {
    $$('.academy-price b').forEach(el => { el.textContent = '$' + s.priceAcademy; });
    $$('.pa').forEach(el => { el.textContent = '$' + s.priceAcademy; });
  }

  // 2. Места в потоке
  if (s.spotsTotal !== undefined) {
    const total = +s.spotsTotal || 20;
    const taken = +s.spotsTaken || 0;
    const left  = Math.max(0, total - taken);
    $$('.limited-main').forEach(el => { el.textContent = `В этом потоке только ${total} мест`; });
    $$('.limited-box').forEach(box => {
      if (!box.querySelector('.spots-left-indicator')) {
        const p = document.createElement('p');
        p.className = 'limited-sub spots-left-indicator';
        p.style.color = left <= 5 ? 'var(--orange)' : 'var(--muted)';
        p.textContent = `🔥 Осталось мест: ${left}`;
        box.appendChild(p);
      }
    });
  }

  // 3. Дата следующего набора
  if (s.nextStartDate) {
    const d = new Date(s.nextStartDate);
    if (!isNaN(d.getTime())) {
      const formatted = d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
      $$('.limited-sub').forEach(el => {
        if (el.textContent.includes('Наборы проходят')) {
          el.textContent = `Следующий набор: ${formatted}`;
        }
      });
    }
  }

  // 4. Объявление в шапке
  if (s.announcementActive && s.announcementText) {
    const banner = document.createElement('div');
    banner.className = 'announcement-banner';
    banner.textContent = s.announcementText;
    banner.style.cssText =
      'background:rgba(74,222,128,.12);border-bottom:1px solid rgba(74,222,128,.4);' +
      'color:#4ade80;text-align:center;padding:10px 20px;' +
      'font:700 .8rem/1.4 Montserrat,system-ui,sans-serif;letter-spacing:1px;' +
      'position:fixed;top:0;left:0;right:0;z-index:49;backdrop-filter:blur(12px);';
    document.body.insertBefore(banner, document.body.firstChild);
    const header = $('#siteHeader');
    if (header) header.style.top = banner.offsetHeight + 'px';
  }
}

  /* ============================================================
     МИНИ-CMS: КОНТЕНТ (вкладка «📝 Контент» в админке)
     Применяется только если контент был сохранён из админки.
     ============================================================ */
  function applyCMSContent() {
    let c = null;
    try {
      c = JSON.parse(localStorage.getItem('lsa_content'));
    } catch {
      c = null;
    }
    if (!c) return; // контент не сохраняли — не трогаем HTML

    // 1. Простые тексты по data-edit (hero, секции, футер)
    $$('[data-edit]').forEach(el => {
      const key = el.dataset.edit;
      if (c[key] !== undefined && c[key] !== null) el.textContent = c[key];
    });

    // 2. Теги программ по data-edit-tags
    $$('[data-edit-tags]').forEach(el => {
      const key = el.dataset.editTags;
      if (Array.isArray(c[key])) {
        el.innerHTML = c[key].map(t => `<span>${escapeHtml(t)}</span>`).join('');
      }
    });

    // 3. Бонусы (по порядку карточек)
    if (Array.isArray(c.bonuses)) {
      $$('.bonus').forEach((card, i) => {
        const b = c.bonuses[i];
        if (!b) return;
        const h = card.querySelector('h3');
        const p = card.querySelector('p');
        const v = card.querySelector('.bonus-value b');
        if (h && b.title !== undefined) h.textContent = b.title;
        if (p && b.desc !== undefined) p.textContent = b.desc;
        if (v && b.value !== undefined) v.textContent = '$' + b.value;
      });
    }

    // 4. Результаты (белая карточка не трогается)
    if (Array.isArray(c.results)) {
      $$('.result-card:not(.result-card--white)').forEach((card, i) => {
        const r = c.results[i];
        if (!r) return;
        const h = card.querySelector('h3');
        const p = card.querySelector('p');
        if (h && r.title !== undefined) h.textContent = r.title;
        if (p && r.desc !== undefined) p.textContent = r.desc;
      });
    }

    // 5. FAQ
    if (Array.isArray(c.faq)) {
      $$('.faq-item').forEach((item, i) => {
        const f = c.faq[i];
        if (!f) return;
        const q = item.querySelector('.faq-q span:first-child');
        const a = item.querySelector('.faq-a p');
        if (q && f.q !== undefined) q.textContent = f.q;
        if (a && f.a !== undefined) a.textContent = f.a;
      });
    }

    // 6. Отзывы
    if (Array.isArray(c.reviews)) {
      $$('.review').forEach((card, i) => {
        const r = c.reviews[i];
        if (!r) return;
        const res = card.querySelector('.review-result');
        const meta = card.querySelector('.review-meta');
        const text = card.querySelector('.review-text');
        if (res && r.result !== undefined) res.textContent = r.result;
        if (meta && r.meta !== undefined) meta.textContent = r.meta;
        if (text && r.text !== undefined) text.textContent = '«' + r.text + '»';
      });
    }
  }

  /* ---------- Чтение контента для модалок программ ---------- */
  function getContentValue(key) {
    try {
      const c = JSON.parse(localStorage.getItem('lsa_content'));
      return c ? c[key] : undefined;
    } catch {
      return undefined;
    }
  }

  /* ---------- Шапка + бургер ---------- */
  function initHeader() {
    const header = $('#siteHeader');
    const burger = $('#burger');
    let ticking = false;

    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        header.classList.toggle('scrolled', window.scrollY > 30);
        ticking = false;
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();

    burger.addEventListener('click', () => {
      const open = header.classList.toggle('nav-open');
      burger.setAttribute('aria-expanded', open);
    });

    // Закрываем мобильное меню по клику на ссылку
    $$('.site-nav a').forEach(a =>
      a.addEventListener('click', () => {
        header.classList.remove('nav-open');
        burger.setAttribute('aria-expanded', 'false');
      })
    );
  }

  /* ---------- Scroll reveal (IntersectionObserver) ---------- */
  function initReveal() {
    const items = $$('[data-reveal]');
    if (REDUCED || !('IntersectionObserver' in window)) {
      items.forEach(el => el.classList.add('visible'));
      return;
    }
    const io = new IntersectionObserver(
      entries => {
        entries.forEach(e => {
          if (!e.isIntersecting) return;
          const el = e.target;
          el.style.transitionDelay = `${el.dataset.delay || 0}s`;
          el.classList.add('visible');
          io.unobserve(el);
        });
      },
      { threshold: 0.1 }
    );
    items.forEach(el => io.observe(el));
  }

  /* ---------- Scramble-декодирование заголовка ---------- */
  function initScramble() {
    const el = $('[data-scramble]');
    if (!el) return;
    const text = el.textContent.trim();
    if (REDUCED) return;
    const pool = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#/*';
    let frame = 0;
    const total = 34;

    (function tick() {
      frame++;
      const progress = frame / total;
      el.textContent = [...text]
        .map((ch, i) =>
          ch === ' '
            ? ' '
            : i / text.length < progress
            ? ch
            : pool[Math.floor(Math.random() * pool.length)]
        )
        .join('');
      if (frame < total) requestAnimationFrame(tick);
      else el.textContent = text;
    })();
  }

  /* ---------- Утилиты счётчиков ---------- */
  const fmt = n => '$' + Math.round(n).toLocaleString('ru-RU');

  function countUp(el, from, to, duration, render = v => Math.round(v)) {
    if (REDUCED) {
      el.textContent = render(to);
      return;
    }
    const start = performance.now();
    (function frame(now) {
      const p = Math.min((now - start) / duration, 1);
      const eased = 1 - Math.pow(1 - p, 3); // easeOutCubic
      el.textContent = render(from + (to - from) * eased);
      if (p < 1) requestAnimationFrame(frame);
    })(performance.now());
  }

  /* ---------- Живая статистика Hero: бесконечный рост ----------
     500ms на нуле → быстрый набор базы → тик каждые 500ms */
  function initLiveCounters() {
    const el = {
      energy: $('[data-live="energy"]'),
      skills: $('[data-live="skills"]'),
      income: $('[data-live="income"]'),
      relations: $('[data-live="relations"]'),
    };
    if (!el.income) return;

    const base = { energy: 62, skills: 18, income: 1180, relations: 6 };
    const cur = { ...base };
    const incomeSteps = [3, 5, 12, 23, 40, 77];

    const render = {
      energy: () => (el.energy.textContent = cur.energy + '%'),
      skills: () => (el.skills.textContent = cur.skills),
      income: () => (el.income.textContent = fmt(cur.income)),
      relations: () => (el.relations.textContent = cur.relations + '/10'),
    };

    // reduced motion: сразу статичные значения
    if (REDUCED) {
      Object.values(render).forEach(r => r());
      return;
    }

    Object.values(el).forEach(n => (n.textContent = n === el.income ? '$0' : '0'));

    setTimeout(() => {
      // быстрый набор базовых значений
      countUp(el.energy, 0, base.energy, 800, v => Math.round(v) + '%');
      countUp(el.skills, 0, base.skills, 800);
      countUp(el.income, 0, base.income, 800, fmt);
      countUp(el.relations, 0, base.relations, 800, v => Math.round(v) + '/10');

      // бесконечный рост каждые 500ms
      setInterval(() => {
        cur.energy = cur.energy >= 100 ? 58 : Math.min(100, cur.energy + rand(1, 3));
        cur.skills = cur.skills >= 60 ? 16 : cur.skills + 1;
        cur.income += incomeSteps[Math.floor(Math.random() * incomeSteps.length)];
        cur.relations = cur.relations >= 10 ? 5 : Math.min(10, cur.relations + rand(1, 2));
        Object.values(render).forEach(r => r());
      }, 500);
    }, 500);
  }

  /* ---------- Разовый счётчик «Средний рост дохода» ---------- */
  function initCountUp() {
    const els = $$('[data-count]');
    if (!els.length) return;
    const run = el => {
      const target = +el.dataset.count;
      const suffix = el.dataset.suffix || '';
      countUp(el, 0, target, 1600, v => '+' + Math.round(v) + suffix);
    };
    if (REDUCED || !('IntersectionObserver' in window)) {
      els.forEach(run);
      return;
    }
    const io = new IntersectionObserver(
      entries => {
        entries.forEach(e => {
          if (!e.isIntersecting) return;
          run(e.target);
          io.unobserve(e.target);
        });
      },
      { threshold: 0.4 }
    );
    els.forEach(el => io.observe(el));
  }

  /* ---------- FAQ-аккордеон (только один открыт) ---------- */
  function initAccordion() {
    $$('.faq-item').forEach(item => {
      const btn = $('.faq-q', item);
      const panel = $('.faq-a', item);

      btn.addEventListener('click', () => {
        const isOpen = item.classList.contains('open');
        // закрыть все
        $$('.faq-item.open').forEach(o => {
          o.classList.remove('open');
          $('.faq-a', o).style.maxHeight = null;
          $('.faq-q', o).setAttribute('aria-expanded', 'false');
        });
        if (!isOpen) {
          item.classList.add('open');
          panel.style.maxHeight = panel.scrollHeight + 'px';
          btn.setAttribute('aria-expanded', 'true');
        }
      });
    });
  }

  /* ---------- Универсальные модалки ---------- */
  let lastFocus = null;

  function openModal(id) {
    const m = document.getElementById(id);
    if (!m) return;
    lastFocus = document.activeElement;
    m.classList.add('open');
    m.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
  }

  function closeModal(m) {
    m.classList.remove('open');
    m.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }

  function initModals() {
    // Открытие по data-open
    $$('[data-open]').forEach(btn =>
      btn.addEventListener('click', () => openModal(btn.dataset.open))
    );

    // Закрытие: кнопки, клик по фону, Escape
    $$('.modal-overlay').forEach(ov => {
      ov.addEventListener('click', e => {
        if (e.target === ov || e.target.closest('[data-close]')) closeModal(ov);
      });
    });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') $$('.modal-overlay.open').forEach(closeModal);
    });
  }

  /* ---------- Модалка программы ---------- */
  const programsData = {
    body: {
      icon: '⚡',
      grad: 'linear-gradient(135deg,rgba(74,222,128,.35),rgba(74,222,128,.05))',
      title: 'Тело & Энергия',
      subtitle: 'Фундамент системы: физика определяет всё остальное',
      steps: ['Диагностика', 'Протокол 30 дней', 'Автопилот'],
      flow: ['Тренировки', 'Питание', 'Восстановление', 'Энергия'],
      modules: [
        'Аудит энергии: сон, питание, стресс',
        'Протокол тренировок под ваш график',
        'База питания без подсчёта каждой калории',
        'Восстановление: сон и разгрузка',
        'Кардио-протокол для выносливости',
        'Утренний протокол запуска дня',
        'Трекер самочувствия на 90 дней',
        'Чек-поинты и корректировка маршрута',
      ],
      guarantee:
        'Если за 14 дней по треку нет ни одного сдвига по метрикам — разберём ваш кейс лично.',
    },
    style: {
      icon: '👔',
      grad: 'linear-gradient(135deg,rgba(255,255,255,.28),rgba(255,255,255,.04))',
      title: 'Стиль & Имидж',
      subtitle: 'Внешний апгрейд: первое впечатление за 3 секунды',
      steps: ['Ревизия', 'Сборка образа', 'Подача'],
      flow: ['Гардероб', 'Груминг', 'Посадка', 'Впечатление'],
      modules: [
        'Ревизия гардероба за 60 минут',
        'Капсула под вашу задачу и бюджет',
        'Стрижка и груминг: протокол ухода',
        'Посадка одежды: портной и детали',
        'Язык тела и походка',
        'Аромат и детали образа',
        'Чек-лист образа на неделю',
        'Шопинг-маршрут без переплат',
      ],
      guarantee:
        'Гарантия стиля: если капсула не соберётся под ваш бюджет — доработаем её вместе.',
    },
    mind: {
      icon: '🧭',
      grad: 'linear-gradient(135deg,rgba(148,163,184,.35),rgba(148,163,184,.05))',
      title: 'Мышление & Цели',
      subtitle: 'Операционная система головы: цели, фокус, решения',
      steps: ['Аудит', 'Цели 90 дней', 'Спринты'],
      flow: ['Убеждения', 'Цели', 'План', 'Фокус'],
      modules: [
        'Аудит убеждений и стоп-листов',
        'Декомпозиция цели на 90 дней',
        'Система планирования недели',
        'Глубокий фокус: протокол работы',
        'Дофаминовый детокс: правила',
        'Принятие решений по матрице',
        'Трекер дисциплины 21/90',
        'Ретроспектива месяца',
      ],
      guarantee:
        'Гарантия ясности: если за 14 дней не появится план на 90 дней — разберём ваш кейс лично.',
    },
    relations: {
      icon: '🤝',
      grad: 'linear-gradient(135deg,rgba(251,146,60,.3),rgba(251,146,60,.05))',
      title: 'Отношения & Коммуникация',
      subtitle: 'Связи решают — и мы учим их строить честно',
      steps: ['Стержень', 'Диалог', 'Связи'],
      flow: ['Стержень', 'Диалог', 'Близость', 'Связи'],
      modules: [
        'Внутренний стержень и границы',
        'Активное слушание и правильные вопросы',
        'Конфликты: протокол разбора',
        'Свидания: сценарии и честность',
        'Близость и доверие',
        'Нетворкинг без фальши',
        'Круг общения: аудит и рост',
        'Трекер социальных контактов',
      ],
      guarantee:
        'Гарантия практики: каждый модуль заканчивается живым действием, а не конспектом.',
    },
    money: {
      icon: '💼',
      grad: 'linear-gradient(135deg,rgba(74,222,128,.3),rgba(56,189,248,.08))',
      title: 'Заработок & Карьера',
      subtitle: 'Рабочая связка: навык → трафик → деньги',
      steps: ['Аудит', 'Позиционирование', 'Трафик'],
      flow: ['Навыки', 'Позиционирование', 'Трафик', 'Доход'],
      modules: [
        'Аудит навыков и рынка',
        'Выбор денежной связки',
        'Упаковка и позиционирование',
        'Первые клиенты: скрипты диалога',
        'Вложения в трафик: старт с $50',
        'Воронка и повторные продажи',
        'Финансовый трекер',
        'План роста дохода на 90 дней',
      ],
      guarantee:
        'Гарантия действий: трек построен так, чтобы первый оффер вы сделали уже на первой неделе.',
    },
  };

  function getAcademy() {
    try {
      return JSON.parse(localStorage.getItem('lsa_academy')) || null;
    } catch {
      return null;
    }
  }

  function getManual() {
    try {
      return JSON.parse(localStorage.getItem('lsa_manual')) || null;
    } catch {
      return null;
    }
  }

  function openProgramModal(key) {
    const base = programsData[key];
    if (!base) return;
    const d = { ...base };

    // Перекрываем маркетинговые тексты контентом из админки
    const t = getContentValue(`prog.${key}.title`);
    const sub = getContentValue(`prog.${key}.sub`);
    const flow = getContentValue(`prog.${key}.flow`);
    if (t) d.title = t;
    if (sub) d.subtitle = sub;
    if (flow) d.flow = String(flow).split('→').map(s => s.trim()).filter(Boolean);

    // Модули берём из АКАДЕМИИ (lsa_academy), если они там есть
    const a = getAcademy();
    let dirModules = null;
    if (a && Array.isArray(a.directions)) {
      const keys = Object.keys(programsData);
      const dir = a.directions.find(x => x.key === key) || a.directions[keys.indexOf(key)];
      if (dir) {
        if (dir.title) d.title = dir.title;
        if (dir.subtitle) d.subtitle = dir.subtitle;
        if (dir.flow) d.flow = String(dir.flow).split('→').map(s => s.trim()).filter(Boolean);
        if (Array.isArray(dir.modules) && dir.modules.length) dirModules = dir.modules;
      }
    }

    const icon = $('#pmIcon');
    icon.textContent = d.icon;
    icon.style.background = d.grad;
    $('#pmTitle').textContent = d.title;
    $('#pmSubtitle').textContent = d.subtitle;
    $('#pmProgress').innerHTML = d.steps
      .map(
        (s, i) =>
          `<div class="pm-step ${i === 0 ? 'done' : i === 1 ? 'active' : ''}">
             <span class="pm-dot">${i === 0 ? '✓' : i + 1}</span>
             <span class="pm-step-label">${escapeHtml(s)}</span>
           </div>`
      )
      .join('<div class="pm-line" aria-hidden="true"></div>');
    $('#pmFlow').innerHTML = d.flow
      .map((f, i) => `<span>${escapeHtml(f)}</span>${i < d.flow.length - 1 ? '<i>→</i>' : ''}`)
      .join('');
    $('#pmModules').innerHTML = dirModules
      ? dirModules
          .map(
            m =>
              `<li>${escapeHtml(m.title)}${
                m.desc
                  ? `<span style="display:block;color:var(--muted);font-size:.8rem;margin-top:3px">${escapeHtml(
                      m.desc
                    )}</span>`
                  : ''
              }</li>`
          )
          .join('')
      : d.modules.map(m => `<li>${escapeHtml(m)}</li>`).join('');
    $('#pmGuarantee').textContent = d.guarantee;
    openModal('programModal');
  }

  function initProgramModal() {
    $$('[data-open-program]').forEach(btn =>
      btn.addEventListener('click', () => openProgramModal(btn.dataset.openProgram))
    );
  }

  /* ---------- Legendary: заявка в 3 шага + сохранение в админку ---------- */
  function initLegendary() {
    const modal = $('#legendaryModal');
    if (!modal) return;

    const form = $('#lgForm');
    const nextBtn = $('#lgNext');
    const steps = $$('.lg-step', modal);
    const state = {
      goal: null,
      agreed: false,
      source: 'franchise',
      name: '',
      contact: '',
      email: '',
      about: '',
    };

    const texts = {
      franchise: { title: 'Оформление Франшизы', sub: 'Шаг 1 из 3 — контактные данные' },
      academy: { title: 'Ранний доступ к Академии', sub: 'Шаг 1 из 3 — оставьте контакты' },
    };

    $$('[data-open-legendary]').forEach(btn =>
      btn.addEventListener('click', () => {
        state.source = btn.dataset.openLegendary || 'franchise';
        const t = texts[state.source] || texts.franchise;
        $('#lgTitle').textContent = t.title;
        $('#lgSubtitle').textContent = t.sub;
        switchStep(1);
        openModal('legendaryModal');
      })
    );

    function switchStep(n) {
      steps.forEach(s => {
        const is = +s.dataset.lgStep === n;
        s.hidden = !is;
        if (is) {
          s.style.animation = 'none';
          void s.offsetWidth;
          s.style.animation = '';
        }
      });
      modal.querySelector('.modal').scrollTop = 0;
    }

    function validateStep1() {
      let ok = true;
      const setErr = (key, msg, input) => {
        const span = $(`[data-err="${key}"]`);
        span.textContent = msg || '';
        span.classList.toggle('show', !!msg);
        if (input) input.classList.toggle('invalid', !!msg);
        if (msg) ok = false;
      };

      const name = $('#lgName');
      const contact = $('#lgContact');
      const email = $('#lgEmail');
      const agree = $('#lgAgree');

      setErr('name', name.value.trim().length >= 2 ? '' : 'Укажите имя', name);
      setErr(
        'contact',
        contact.value.trim().length >= 3 ? '' : 'Укажите Telegram или телефон',
        contact
      );
      setErr(
        'email',
        !email.value.trim() || /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.value.trim())
          ? ''
          : 'Похоже, в email ошибка',
        email
      );

      const goalInput = form.querySelector('input[name="lgGoal"]:checked');
      state.goal = goalInput ? goalInput.value : null;
      setErr('goal', state.goal ? '' : 'Выберите цель');

      state.agreed = agree.checked;
      setErr('agree', state.agreed ? '' : 'Нужно согласие на обработку данных');

      if (ok) {
        // сохраняем значения в state для отправки
        state.name = name.value.trim();
        state.contact = contact.value.trim();
        state.email = email.value.trim();
        state.about = $('#lgAbout').value.trim();
      }
      return ok;
    }

    form.addEventListener('submit', e => {
      e.preventDefault();
      if (!validateStep1()) return;
      nextBtn.classList.add('is-loading');
      setTimeout(() => {
        nextBtn.classList.remove('is-loading');
        switchStep(2);
      }, 700);
    });

    $('[data-lg-back]', modal).addEventListener('click', () => switchStep(1));

    // Шаг 3: сохраняем заявку → она мгновенно появляется в админке
    $('#lgToSuccess').addEventListener('click', () => {
      if (window.LSA && typeof window.LSA.saveLead === 'function') {
        window.LSA.saveLead({
          name: state.name,
          contact: state.contact,
          email: state.email,
          about: state.about,
          goal: state.goal,
          source: state.source,
        });
      }
      switchStep(3);
    });

    $('#lgReset').addEventListener('click', () => {
      form.reset();
      state.goal = null;
      state.agreed = false;
      $$('.field-err', modal).forEach(s => {
        s.textContent = '';
        s.classList.remove('show');
      });
      $$('.invalid', modal).forEach(i => i.classList.remove('invalid'));
      switchStep(1);
    });
  }
})();