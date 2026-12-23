/* ============================================================
LSA PLAYER v1 · кастомный аудио-плеер для вложений (кабинет)
Сам находит <audio> в карточках .att-card (или audio.lsa-audio),
строит плеер: play/pause, перемотка, таймер, громкость.
Стили инжектятся сами. Работает и для вновь добавленных карточек.
============================================================ */
(() => {
'use strict';

/* ---------- Стили плеера (инжект один раз) ---------- */
(function injectStyles(){
  if (document.getElementById('lsaPlayerStyles')) return;
  const st = document.createElement('style');
  st.id = 'lsaPlayerStyles';
  st.textContent = `
.lsa-player{display:flex;flex-direction:column;gap:10px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.12);border-radius:14px;padding:12px 14px;margin-top:10px;width:100%}
.lsa-player-row{display:flex;align-items:center;gap:12px}
.lsa-play{width:42px;height:42px;flex:none;border-radius:50%;border:1px solid rgba(255,255,255,.3);background:rgba(255,255,255,.06);color:#fff;cursor:pointer;display:grid;place-items:center;transition:all .2s}
.lsa-play:hover{background:#4ade80;color:#04150a;border-color:#4ade80;box-shadow:0 0 18px rgba(74,222,128,.45)}
.lsa-play svg{width:15px;height:15px}
.lsa-track{flex:1;min-width:100px}
.lsa-seek{position:relative;height:6px;border-radius:3px;background:rgba(255,255,255,.12);cursor:pointer;touch-action:none}
.lsa-seek-fill{position:absolute;left:0;top:0;bottom:0;width:0%;border-radius:3px;background:linear-gradient(90deg,#4ade80,rgba(74,222,128,.45))}
.lsa-seek-handle{position:absolute;top:50%;left:0%;width:12px;height:12px;border-radius:50%;background:#fff;transform:translate(-50%,-50%);box-shadow:0 0 10px rgba(74,222,128,.6)}
.lsa-time{font:600 .7rem/1 'Manrope',system-ui,sans-serif;color:#a0a0a0;font-variant-numeric:tabular-nums;min-width:84px;text-align:right}
.lsa-vol{width:64px;accent-color:#4ade80;cursor:pointer}
@media (max-width:480px){.lsa-vol{display:none}.lsa-time{min-width:70px}}`;
  document.head.appendChild(st);
})();

const fmt = s => {
  if (!isFinite(s) || s < 0) s = 0;
  s = Math.round(s);
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
};

/* ---------- Сборка плеера вокруг <audio> ---------- */
function buildPlayer(audio){
  if (!audio || audio.dataset.playerReady) return;
  audio.dataset.playerReady = '1';
  audio.removeAttribute('controls');   // убираем нативный плеер
  audio.preload = 'metadata';

  const wrap = document.createElement('div');
  wrap.className = 'lsa-player';
  wrap.innerHTML =
    '<div class="lsa-player-row">' +
      '<button type="button" class="lsa-play" aria-label="Играть / пауза">' +
        '<svg class="ic-play" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>' +
        '<svg class="ic-pause" viewBox="0 0 24 24" fill="currentColor" style="display:none"><path d="M6 5h4v14H6zM14 5h4v14h-4z"/></svg>' +
      '</button>' +
      '<div class="lsa-track"><div class="lsa-seek"><div class="lsa-seek-fill"></div><div class="lsa-seek-handle"></div></div></div>' +
      '<span class="lsa-time">0:00 / 0:00</span>' +
      '<input class="lsa-vol" type="range" min="0" max="1" step="0.05" value="1" aria-label="Громкость">' +
    '</div>';
  audio.parentNode.insertBefore(wrap, audio);
  wrap.appendChild(audio);
  audio.style.display = 'none';

  const btn    = wrap.querySelector('.lsa-play');
  const icPlay = wrap.querySelector('.ic-play');
  const icPause= wrap.querySelector('.ic-pause');
  const seek   = wrap.querySelector('.lsa-seek');
  const fill   = wrap.querySelector('.lsa-seek-fill');
  const handle = wrap.querySelector('.lsa-seek-handle');
  const time   = wrap.querySelector('.lsa-time');
  const vol    = wrap.querySelector('.lsa-vol');

  const setIcons = () => {
    icPlay.style.display  = audio.paused ? '' : 'none';
    icPause.style.display = audio.paused ? 'none' : '';
  };
  const setProgress = () => {
    const d = audio.duration || 0, c = audio.currentTime || 0;
    const p = d ? (c / d * 100) : 0;
    fill.style.width = p + '%';
    handle.style.left = p + '%';
    time.textContent = fmt(c) + ' / ' + fmt(d);
  };

  btn.addEventListener('click', () => {
    if (audio.paused) { const pr = audio.play(); if (pr && pr.catch) pr.catch(() => {}); }
    else audio.pause();
  });
  ['play','pause','ended','timeupdate','loadedmetadata','durationchange','progress']
    .forEach(ev => audio.addEventListener(ev, () => { setIcons(); setProgress(); }));
  audio.addEventListener('ended', () => { audio.currentTime = 0; setProgress(); });

  /* Перемотка: клик + перетаскивание */
  const seekTo = e => {
    const r = seek.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    if (audio.duration) audio.currentTime = ratio * audio.duration;
    setProgress();
  };
  seek.addEventListener('pointerdown', e => {
    seek.setPointerCapture(e.pointerId);
    seekTo(e);
    const mv = ev => seekTo(ev);
    const up = () => { seek.removeEventListener('pointermove', mv); seek.removeEventListener('pointerup', up); };
    seek.addEventListener('pointermove', mv);
    seek.addEventListener('pointerup', up);
  });

  vol.addEventListener('input', () => { audio.volume = +vol.value; });

  setIcons(); setProgress();
}

/* ---------- Поиск аудио: сейчас + при каждом изменении DOM ---------- */
function scan(){
  document.querySelectorAll('audio.lsa-audio, .att-card audio').forEach(a => {
    if (!a.dataset.playerReady) buildPlayer(a);
  });
}
let scheduled = false;
function scanSoon(){
  if (scheduled) return;
  scheduled = true;
  requestAnimationFrame(() => { scheduled = false; scan(); });
}
function startObserver(){
  if (document.body) new MutationObserver(scanSoon).observe(document.body, { childList: true, subtree: true });
}
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => { scan(); startObserver(); });
} else {
  scan(); startObserver();
}
window.LSAPlayerScan = scan; // ручной вызов, если понадобится
})();