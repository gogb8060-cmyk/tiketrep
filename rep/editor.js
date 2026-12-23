/* ============================================================
LSA EDITOR v2 · markdown-lite редактор статей с изображениями
ИСПРАВЛЕНО:
- корректная вставка картинки: ![описание](file:ID)
- парсер понимает file-токены в т.ч. старые «битые» вида
   file:описаниеF-xxxx — картинка всё равно найдётся
- единый рендер статей для админки и кабинета
============================================================ */
(() => {
'use strict';
const esc = s => String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');

/* Достаём реальный ID файла из токена (устойчиво к старому браку) */
const fileId = ref => {
  const r = String(ref);
  const i = r.lastIndexOf('F-');
  if (i >= 0) return r.slice(i);
  return r.replace(/^file:/, '');
};

/* ---------- Стили редактора и статьи (инжектятся один раз) ---------- */
(function injectStyles(){
  if (document.getElementById('lseStyles')) return;
  const st = document.createElement('style');
  st.id = 'lseStyles';
  st.textContent = `
.lse{border:1px solid rgba(255,255,255,.12);border-radius:12px;overflow:hidden;background:rgba(255,255,255,.03)}
.lse-bar{display:flex;flex-wrap:wrap;gap:6px;padding:8px;border-bottom:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.04)}
.lse-bar button{border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.05);color:#ddd;border-radius:8px;padding:6px 10px;font:600 .72rem/1 'Manrope',sans-serif;cursor:pointer;transition:all .2s}
.lse-bar button:hover{border-color:rgba(255,255,255,.3);color:#fff}
.lse-bar button.on{background:#fff;color:#000;border-color:#fff}
.lse-spacer{flex:1}
.lse-count{align-self:center;color:#a0a0a0;font-size:.68rem}
.lse-body{display:grid}
.lse-body[data-view="edit"]{grid-template-columns:1fr}
.lse-body[data-view="edit"] .lse-prev{display:none}
.lse-body[data-view="preview"]{grid-template-columns:1fr}
.lse-body[data-view="preview"] .lse-ta{display:none}
.lse-body[data-view="split"]{grid-template-columns:1fr 1fr}
.lse-ta{width:100%;min-height:280px;resize:vertical;background:transparent;border:0;color:#eee;padding:12px 14px;font:400 .88rem/1.7 ui-monospace,Monaco,Consolas,monospace}
.lse-ta:focus{outline:none}
.lse-prev{padding:12px 16px;overflow:auto;max-height:440px;border-left:1px solid rgba(255,255,255,.12)}
.lse-body[data-view="preview"] .lse-prev{border-left:0}
.art h3{font:800 1.15rem/1.3 'Montserrat',sans-serif;margin:18px 0 10px;color:#fff}
.art h4{font:700 1rem/1.3 'Montserrat',sans-serif;margin:14px 0 8px;color:#fff}
.art p{margin:0 0 12px;color:#d8d8d8;font-size:.92rem;line-height:1.75}
.art ul,.art ol{margin:0 0 12px;padding-left:22px;color:#d8d8d8;font-size:.92rem;line-height:1.7}
.art li{margin-bottom:6px}
.art blockquote{border-left:3px solid #4ade80;background:rgba(74,222,128,.06);padding:10px 14px;border-radius:0 10px 10px 0;margin:0 0 12px;color:#cdeed8;font-size:.9rem}
.art hr{border:0;border-top:1px solid rgba(255,255,255,.12);margin:16px 0}
.art a{color:#4ade80;text-decoration:underline;text-underline-offset:3px}
.art code{background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.12);border-radius:6px;padding:1px 6px;font-size:.82rem}
.art-img{display:block;width:100%;max-width:560px;border-radius:12px;border:1px solid rgba(255,255,255,.12);margin:6px 0 14px}
.art-empty{color:#a0a0a0}
.art-miss{display:inline-block;color:#a0a0a0;font-size:.8rem;border:1px dashed rgba(255,255,255,.2);border-radius:8px;padding:6px 10px}`;
  document.head.appendChild(st);
})();

/* ---------- markdown-lite → HTML ---------- */
function inline(s){
  // картинки из IndexedDB: ![alt](file:ID) — допускаем старый брак внутри file:
  s = s.replace(/!?\[([^\]]*)\]\((file:[^)]+)\)/g, (m, alt, ref) =>
    `<img data-fileid="${fileId(ref)}" alt="${alt}" class="art-img" loading="lazy">`);
  // внешние картинки
  s = s.replace(/!\[([^\]]*)\]\((https?:[^)]+)\)/g, (m, alt, url) =>
    `<img src="${url}" alt="${alt}" class="art-img" loading="lazy">`);
  // ссылки
  s = s.replace(/\[([^\]]+)\]\((https?:[^)]+)\)/g, (m, t, url) =>
    `<a href="${url}" target="_blank" rel="noopener">${t}</a>`);
  // жирный / курсив / код
  s = s.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');
  s = s.replace(/\*([^*]+)\*/g, '<i>$1</i>');
  s = s.replace(/`([^`]+)`/g, '<code>$1</code>');
  return s;
}

function render(md){
  if (!md || !String(md).trim()) return '<p class="art-empty">Текст ещё не добавлен.</p>';
  const lines = String(md).split(/\r?\n/);
  const out = []; let list = null, quote = [];
  const flushList = () => { if (list){ out.push('</'+list+'>'); list = null; } };
  const flushQuote = () => { if (quote.length){ out.push('<blockquote>'+quote.join('<br>')+'</blockquote>'); quote = []; } };
  for (const raw of lines){
    const t = raw.trim();
    if (!t){ flushList(); flushQuote(); continue; }
    if (/^-{3,}$/.test(t)){ flushList(); flushQuote(); out.push('<hr>'); continue; }
    let m;
    if ((m = t.match(/^#{1,2}\s+(.*)/))){ flushList(); flushQuote(); out.push('<h3>'+inline(esc(m[1]))+'</h3>'); continue; }
    if ((m = t.match(/^###\s+(.*)/))){ flushList(); flushQuote(); out.push('<h4>'+inline(esc(m[1]))+'</h4>'); continue; }
    if ((m = t.match(/^>\s?(.*)/))){ flushList(); quote.push(inline(esc(m[1]))); continue; }
    if ((m = t.match(/^[-•]\s+(.*)/))){ flushQuote(); if (list!=='ul'){ flushList(); out.push('<ul>'); list='ul'; } out.push('<li>'+inline(esc(m[1]))+'</li>'); continue; }
    if ((m = t.match(/^\d+[.)]\s+(.*)/))){ flushQuote(); if (list!=='ol'){ flushList(); out.push('<ol>'); list='ol'; } out.push('<li>'+inline(esc(m[1]))+'</li>'); continue; }
    flushList(); flushQuote();
    out.push('<p>'+inline(esc(t))+'</p>');
  }
  flushList(); flushQuote();
  return out.join('');
}

/* ---------- подгрузка картинок из IndexedDB ---------- */
async function resolveImages(root){
  if (!root) return;
  const imgs = root.querySelectorAll('img[data-fileid]');
  for (const img of imgs){
    if (img.src) continue;
    if (window.LSAFiles){
      const u = await LSAFiles.url(img.dataset.fileid);
      if (u) img.src = u;
      else img.outerHTML = '<span class="art-miss">🖼 изображение не найдено</span>';
    } else {
      img.outerHTML = '<span class="art-miss">🖼 files.js не подключён</span>';
    }
  }
}

/* ---------- монтирование редактора ---------- */
function mount(box, opts = {}){
  if (!box) return null;
  box.innerHTML = `
  <div class="lse">
    <div class="lse-bar">
      <button type="button" data-cmd="h2" title="Заголовок раздела">H2</button>
      <button type="button" data-cmd="h3" title="Подзаголовок">H3</button>
      <button type="button" data-cmd="bold" title="Жирный"><b>B</b></button>
      <button type="button" data-cmd="italic" title="Курсив"><i>I</i></button>
      <button type="button" data-cmd="ul" title="Маркированный список">• список</button>
      <button type="button" data-cmd="ol" title="Нумерованный список">1. список</button>
      <button type="button" data-cmd="quote" title="Цитата">❝</button>
      <button type="button" data-cmd="link" title="Ссылка">🔗</button>
      <button type="button" data-cmd="img" title="Загрузить изображение">🖼 фото</button>
      <button type="button" data-cmd="hr" title="Разделитель">—</button>
      <span class="lse-spacer"></span>
      <button type="button" data-mode="edit" class="on">Редактор</button>
      <button type="button" data-mode="split">Сплит</button>
      <button type="button" data-mode="preview">Превью</button>
      <span class="lse-count"></span>
    </div>
    <div class="lse-body" data-view="edit">
      <textarea class="lse-ta" spellcheck="true"></textarea>
      <div class="lse-prev art"></div>
    </div>
  </div>`;
  const ta = box.querySelector('.lse-ta');
  const prev = box.querySelector('.lse-prev');
  const body = box.querySelector('.lse-body');
  const count = box.querySelector('.lse-count');
  let mode = 'edit', timer = null;
  ta.value = opts.value || '';

  const update = () => {
    const words = ta.value.trim() ? ta.value.trim().split(/\s+/).length : 0;
    count.textContent = ta.value.length + ' симв. · ' + words + ' слов';
    if (mode !== 'edit'){ prev.innerHTML = render(ta.value); resolveImages(prev); }
    if (opts.onChange) opts.onChange(ta.value);
  };
  ta.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(update, 250); });

  function wrapSel(before, after, placeholder){
    const s = ta.selectionStart, e = ta.selectionEnd;
    const sel = ta.value.slice(s, e) || (placeholder || '');
    ta.value = ta.value.slice(0, s) + before + sel + after + ta.value.slice(e);
    ta.selectionStart = s + before.length;
    ta.selectionEnd = s + before.length + sel.length;
    ta.focus();
  }
  function linePrefix(prefix){
    const s = ta.selectionStart, e = ta.selectionEnd, val = ta.value;
    const ls = val.lastIndexOf('\n', s - 1) + 1;
    let le = val.indexOf('\n', e); if (le === -1) le = val.length;
    const block = val.slice(ls, le).split('\n')
      .map(l => prefix + l.replace(/^([#\-•>]|\d+[.)])\s?/, '')).join('\n');
    ta.value = val.slice(0, ls) + block + val.slice(le);
    ta.selectionStart = ls; ta.selectionEnd = ls + block.length;
    ta.focus();
  }
  async function addImageFile(f){
    if (!f) return;
    if (!window.LSAFiles){ alert('Не подключён files.js'); return; }
    const r = await LSAFiles.addFile(f);
    if (!r.ok){ alert(r.err); return; }
    // ПРАВИЛЬНЫЙ порядок: ![описание](file:ID)
    wrapSel('![', '](file:' + r.meta.id + ')', 'описание');
    update();
  }

  box.querySelector('.lse-bar').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.mode){
      mode = b.dataset.mode; body.dataset.view = mode;
      box.querySelectorAll('[data-mode]').forEach(x => x.classList.toggle('on', x === b));
      update(); return;
    }
    const cmd = b.dataset.cmd;
    if (cmd === 'img'){
      const inp = document.createElement('input');
      inp.type = 'file'; inp.accept = 'image/*';
      inp.onchange = () => addImageFile(inp.files[0]);
      inp.click(); return;
    }
    if (cmd === 'link'){
      const url = prompt('URL ссылки:', 'https://');
      if (!url || url === 'https://') return;
      wrapSel('[', '](' + url + ')', 'текст ссылки');
      update(); return;
    }
    switch (cmd){
      case 'h2': linePrefix('## '); break;
      case 'h3': linePrefix('### '); break;
      case 'bold': wrapSel('**', '**'); break;
      case 'italic': wrapSel('*', '*'); break;
      case 'ul': linePrefix('- '); break;
      case 'ol': linePrefix('1. '); break;
      case 'quote': linePrefix('> '); break;
      case 'hr': {
        const s = ta.selectionStart;
        ta.value = ta.value.slice(0, s) + '\n---\n' + ta.value.slice(s);
        ta.selectionStart = ta.selectionEnd = s + 5; ta.focus();
        break;
      }
    }
    update();
  });

  /* drag&drop и paste изображений прямо в текст */
  ta.addEventListener('drop', e => {
    const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (f && f.type.startsWith('image/')){ e.preventDefault(); addImageFile(f); }
  });
  ta.addEventListener('paste', e => {
    const items = e.clipboardData && e.clipboardData.items;
    if (!items) return;
    for (const it of items){
      if (it.type && it.type.startsWith('image/')){
        const f = it.getAsFile();
        if (f){ e.preventDefault(); addImageFile(f); }
        return;
      }
    }
  });

  update();
  return {
    getValue: () => ta.value,
    setValue: v => { ta.value = v || ''; update(); },
    focus: () => ta.focus(),
  };
}

window.LSAEditor = { render, resolveImages, mount, fileId };
})();