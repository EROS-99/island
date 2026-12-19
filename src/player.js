// Lecteur Island : fenêtre de musique à part (la musique continue pendant qu'on utilise Fichiers Island)
const api = window.islandApi;
const $ = (id) => document.getElementById(id);
const audio = $('audio');
window.addEventListener('error', (e) => api.log && api.log('[lecteur] ' + e.message + ' (ligne ' + e.lineno + ')'));

let queue = [];          // [{ path, name, meta? , bad? }]
let cur = -1;
let shuffle = localStorage.getItem('pl.shuffle') === '1';
let repeat = localStorage.getItem('pl.repeat') || 'off';   // off | all | one
let history = [];

const fileUrl = (p) => {
  if (p.startsWith('\\\\')) return 'file:' + p.replace(/\\/g, '/').split('/').map((s, i) => i < 3 ? s : encodeURIComponent(s)).join('/');
  if (p.startsWith('/')) return 'file://' + p.split('/').map(encodeURIComponent).join('/');
  return 'file:///' + p.replace(/\\/g, '/').split('/').map((s, i) => i === 0 ? s : encodeURIComponent(s)).join('/');
};
const baseName = (p) => p.split(/[\\/]/).pop();
const cleanName = (n) => n.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').trim();
const fmt = (s) => { if (!isFinite(s)) return '0:00'; s = Math.floor(s); const m = Math.floor(s / 60); return `${m}:${String(s % 60).padStart(2, '0')}`; };
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---------- Infos des morceaux (titre, artiste, pochette) ----------
async function meta(item) {
  if (item.meta) return item.meta;
  item.meta = await api.fx('audioMeta', { path: item.path }).catch(() => ({}));
  return item.meta || {};
}
const titleOf = (it) => (it.meta && it.meta.title) || cleanName(it.name);
const subOf = (it) => { const m = it.meta || {}; return [m.artist, m.album, m.year].filter(Boolean).join(' · '); };

// ---------- File d'attente ----------
function renderQueue() {
  const ol = $('queue');
  ol.innerHTML = queue.map((it, i) => `<li class="${i === cur ? 'on' : ''}${it.bad ? ' bad' : ''}" data-i="${i}" title="${esc(it.path)}">
    <span class="n">${i + 1}</span><span class="eq"><i></i><i></i><i></i></span>
    <span class="t"><b>${esc(titleOf(it))}</b><small>${esc(subOf(it) || it.name)}</small></span>
    <button class="x" data-x="${i}" title="Retirer de la liste">✕</button></li>`).join('');
  $('q-title').textContent = `File d'attente · ${queue.length} morceau${queue.length > 1 ? 'x' : ''}`;
  const on = ol.querySelector('li.on');
  if (on) on.scrollIntoView({ block: 'nearest' });
}
$('queue').addEventListener('click', (e) => {
  const x = e.target.closest('[data-x]');
  if (x) { removeAt(Number(x.dataset.x)); return; }
  const li = e.target.closest('li');
  if (li) play(Number(li.dataset.i));
});
function removeAt(i) {
  if (i === cur) { queue.splice(i, 1); if (!queue.length) { audio.pause(); cur = -1; renderQueue(); return; } play(Math.min(i, queue.length - 1)); return; }
  queue.splice(i, 1);
  if (i < cur) cur--;
  renderQueue();
}
$('q-clear').onclick = () => { if (cur < 0) { queue = []; } else { queue = [queue[cur]]; cur = 0; } renderQueue(); };
// Les infos des morceaux suivants se chargent petit à petit
async function fillMeta() { for (const it of queue) { if (!it.meta) { await meta(it); renderQueue(); } } }

// ---------- Lecture ----------
async function play(i) {
  if (i < 0 || i >= queue.length) return;
  if (cur >= 0 && cur !== i) history.push(cur);
  cur = i;
  const it = queue[i];
  $('err').hidden = true;
  $('pos').value = 0; $('pos').max = 1; setFill($('pos')); $('cur').textContent = '0:00'; $('dur').textContent = '0:00';
  audio.src = fileUrl(it.path);
  audio.play().catch(() => { });
  $('title').textContent = titleOf(it);
  $('sub').textContent = subOf(it);
  document.title = titleOf(it) + ' – Lecteur Island';
  renderQueue();
  const m = await meta(it);
  if (cur !== i) return;
  $('title').textContent = titleOf(it);
  $('sub').textContent = subOf(it) || 'Artiste inconnu';
  document.title = titleOf(it) + ' – Lecteur Island';
  if (m.cover) { $('cover').src = m.cover; $('bg').style.backgroundImage = `url("${m.cover}")`; }
  else { $('cover').removeAttribute('src'); $('bg').style.backgroundImage = ''; }
  renderQueue();
  // Windows (et la pilule Island) savent ce qui joue
  if ('mediaSession' in navigator) {
    try {
      navigator.mediaSession.metadata = new MediaMetadata({ title: titleOf(it), artist: m.artist || '', album: m.album || '', artwork: m.cover ? [{ src: m.cover, sizes: '512x512' }] : [] });
    } catch { }
  }
}
function nextIndex(manual) {
  if (!queue.length) return -1;
  if (repeat === 'one' && !manual) return cur;
  if (shuffle && queue.length > 1) { let j; do { j = Math.floor(Math.random() * queue.length); } while (j === cur); return j; }
  if (cur + 1 < queue.length) return cur + 1;
  return repeat === 'all' || manual ? 0 : -1;
}
function next(manual = true) { const j = nextIndex(manual); if (j >= 0) play(j); else { audio.pause(); audio.currentTime = 0; } }
function prev() {
  if (audio.currentTime > 3) { audio.currentTime = 0; return; }
  if (shuffle && history.length) { const j = history.pop(); cur = -1; play(j); return; }
  play(cur > 0 ? cur - 1 : (repeat === 'all' ? queue.length - 1 : 0));
}
function toggle() { if (!audio.src) { if (queue.length) play(Math.max(0, cur)); return; } if (audio.paused) audio.play().catch(() => { }); else audio.pause(); }

audio.addEventListener('ended', () => next(false));
audio.addEventListener('play', () => { document.body.classList.remove('paused'); $('i-play').innerHTML = '<path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z"/>'; });
audio.addEventListener('pause', () => { document.body.classList.add('paused'); $('i-play').innerHTML = '<path d="M8 5v14l11-7z"/>'; });
audio.addEventListener('loadedmetadata', () => { $('pos').max = audio.duration || 0; $('dur').textContent = fmt(audio.duration); });
let seeking = false;
audio.addEventListener('timeupdate', () => {
  if (seeking) return;
  $('pos').value = audio.currentTime;
  $('cur').textContent = fmt(audio.currentTime);
  setFill($('pos'));
  if ('mediaSession' in navigator && audio.duration) { try { navigator.mediaSession.setPositionState({ duration: audio.duration, position: audio.currentTime, playbackRate: 1 }); } catch { } }
});
audio.addEventListener('error', () => {
  const it = queue[cur];
  if (!it) return;
  it.bad = true;
  const code = audio.error ? audio.error.code : 0;
  const why = { 1: 'Lecture interrompue.', 2: 'Le fichier ne peut pas être lu (disque, réseau ?).', 3: 'Le fichier semble abîmé.', 4: 'Ce format audio n\'est pas pris en charge par le lecteur d\'Island.' }[code] || 'Lecture impossible.';
  $('err-text').textContent = `${why} « ${it.name} »`;
  $('err').hidden = false;
  renderQueue();
  api.log && api.log('[lecteur] erreur ' + code + ' : ' + it.path);
  // on passe au suivant tout seul
  if (queue.some((q) => !q.bad)) setTimeout(() => { if (queue[cur] === it) next(false); }, 2500);
});
$('err-open').onclick = () => { const it = queue[cur]; if (it) api.fx('open', { path: it.path }); };

function setFill(r) { const max = Number(r.max) || 1; r.style.setProperty('--p', (Number(r.value) / max * 100) + '%'); }
$('pos').addEventListener('input', () => { seeking = true; $('cur').textContent = fmt(Number($('pos').value)); setFill($('pos')); });
$('pos').addEventListener('change', () => { audio.currentTime = Number($('pos').value); seeking = false; });

// Volume (gardé d'une fois sur l'autre)
audio.volume = Number(localStorage.getItem('pl.vol') || 1);
$('vol').value = audio.volume; setFill($('vol'));
$('vol').addEventListener('input', () => { audio.volume = Number($('vol').value); audio.muted = false; localStorage.setItem('pl.vol', audio.volume); setFill($('vol')); volIcon(); });
function volIcon() {
  const v = audio.muted ? 0 : audio.volume;
  $('i-vol').innerHTML = v === 0 ? '<path d="M11 5 6 9H3v6h3l5 4z"/><path d="M22 9l-6 6M16 9l6 6"/>' : v < .5 ? '<path d="M11 5 6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/>' : '<path d="M11 5 6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/>';
}
$('b-mute').onclick = () => { audio.muted = !audio.muted; volIcon(); };
volIcon();

// Aléatoire / répéter
function syncModes() {
  $('b-shuffle').classList.toggle('on', shuffle);
  $('b-repeat').classList.toggle('on', repeat !== 'off');
  $('b-repeat').classList.toggle('one', repeat === 'one');
  $('b-repeat').title = { off: 'Répéter : non', all: 'Répéter : toute la liste', one: 'Répéter : ce morceau' }[repeat];
}
$('b-shuffle').onclick = () => { shuffle = !shuffle; localStorage.setItem('pl.shuffle', shuffle ? '1' : '0'); syncModes(); };
$('b-repeat').onclick = () => { repeat = { off: 'all', all: 'one', one: 'off' }[repeat]; localStorage.setItem('pl.repeat', repeat); syncModes(); };
syncModes();
$('b-play').onclick = toggle;
$('b-next').onclick = () => next(true);
$('b-prev').onclick = prev;
for (const b of document.querySelectorAll('.tb [data-w]')) b.onclick = () => api.fx('playerWin', { do: b.dataset.w });

// Touches multimédia du clavier, pilule Island, écran de verrouillage
if ('mediaSession' in navigator) {
  const ms = navigator.mediaSession;
  try {
    ms.setActionHandler('play', () => audio.play());
    ms.setActionHandler('pause', () => audio.pause());
    ms.setActionHandler('previoustrack', prev);
    ms.setActionHandler('nexttrack', () => next(true));
    ms.setActionHandler('seekto', (d) => { if (d.seekTime != null) audio.currentTime = d.seekTime; });
  } catch { }
}

// Clavier
window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' && e.target.type !== 'range') return;
  const k = e.key;
  if (k === ' ') { e.preventDefault(); toggle(); }
  else if (k === 'ArrowRight' && e.ctrlKey) { e.preventDefault(); next(true); }
  else if (k === 'ArrowLeft' && e.ctrlKey) { e.preventDefault(); prev(); }
  else if (k === 'ArrowRight') { e.preventDefault(); audio.currentTime = Math.min((audio.duration || 0), audio.currentTime + 5); }
  else if (k === 'ArrowLeft') { e.preventDefault(); audio.currentTime = Math.max(0, audio.currentTime - 5); }
  else if (k === 'ArrowUp') { e.preventDefault(); audio.volume = Math.min(1, audio.volume + .05); $('vol').value = audio.volume; setFill($('vol')); volIcon(); localStorage.setItem('pl.vol', audio.volume); }
  else if (k === 'ArrowDown') { e.preventDefault(); audio.volume = Math.max(0, audio.volume - .05); $('vol').value = audio.volume; setFill($('vol')); volIcon(); localStorage.setItem('pl.vol', audio.volume); }
  else if (k === 'm' || k === 'M') { audio.muted = !audio.muted; volIcon(); }
  else if (k === 'Escape') api.fx('playerWin', { do: 'min' });
});

// Glisser des musiques sur le lecteur : ajoutées à la file
const AUD = /\.(mp3|wav|flac|m4a|aac|ogg|opus|wma|weba|webm)$/i;
window.addEventListener('dragover', (e) => { e.preventDefault(); document.body.classList.add('drop'); });
window.addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.body.classList.remove('drop'); });
window.addEventListener('drop', (e) => {
  e.preventDefault(); document.body.classList.remove('drop');
  const paths = [...(e.dataTransfer.files || [])].map((f) => api.pathForFile(f)).filter((p) => p && AUD.test(p));
  if (!paths.length) return;
  const was = queue.length;
  queue.push(...paths.map((p) => ({ path: p, name: baseName(p) })));
  renderQueue(); fillMeta();
  if (cur < 0) play(was);
});

// Ordres de Fichiers Island : nouvelle liste (remplace), ou ajout
api.onFx('fx:player', (d) => {
  const items = (d.list || []).map((p) => ({ path: p, name: baseName(p) }));
  if (!items.length) return;
  if (d.add) { queue.push(...items); renderQueue(); fillMeta(); if (cur < 0) play(queue.length - items.length); return; }
  queue = items; history = []; cur = -1;
  renderQueue();
  play(Math.max(0, Math.min(items.length - 1, d.index || 0)));
  fillMeta();
});
document.body.classList.add('paused');
