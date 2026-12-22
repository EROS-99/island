// Lecteur Island : musique dans sa propre fenêtre, avec file d'attente, favoris, playlists, bibliothèque, récents
const api = window.islandApi;
const $ = (id) => document.getElementById(id);
const audio = $('audio');
window.addEventListener('error', (e) => api.log && api.log('[lecteur] ' + e.message + ' (ligne ' + e.lineno + ')'));

// ---------- Données ----------
let queue = [];          // chemins
let cur = -1;
let shuffle = localStorage.getItem('pl.shuffle') === '1';
let repeat = localStorage.getItem('pl.repeat') || 'off';   // off | all | one
let back = [];           // historique pour « précédent » en aléatoire
const bad = new Set();   // morceaux illisibles
let L = { favorites: [], playlists: [], history: [], meta: {} };   // bibliothèque (enregistrée par Island)
let libList = null;      // musiques trouvées sur le PC
let view = 'queue', openList = null;   // onglet affiché ; playlist ouverte

const fileUrl = (p) => {
  if (p.startsWith('\\\\')) return 'file:' + p.replace(/\\/g, '/').split('/').map((s, i) => i < 3 ? s : encodeURIComponent(s)).join('/');
  if (p.startsWith('/')) return 'file://' + p.split('/').map(encodeURIComponent).join('/');
  return 'file:///' + p.replace(/\\/g, '/').split('/').map((s, i) => i === 0 ? s : encodeURIComponent(s)).join('/');
};
const baseName = (p) => p.split(/[\\/]/).pop();
const cleanName = (p) => baseName(p).replace(/\.[^.]+$/, '').replace(/_+/g, ' ').trim();
const fmt = (s) => { if (!isFinite(s)) return '0:00'; s = Math.floor(s); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const same = (a, b) => a && b && a.toLowerCase() === b.toLowerCase();
const AUD = /\.(mp3|wav|flac|m4a|aac|ogg|opus|wma|weba|webm)$/i;
const ICON = {
  note: '<svg viewBox="0 0 24 24"><path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/></svg>',
  heart: '<svg viewBox="0 0 24 24"><path d="M12 20s-7-4.4-9.2-9A5 5 0 0 1 12 6a5 5 0 0 1 9.2 5C19 15.6 12 20 12 20z"/></svg>',
  more: '<svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/></svg>',
  play: '<svg viewBox="0 0 24 24" class="fill"><path d="M8 5v14l11-7z"/></svg>',
  shuffle: '<svg viewBox="0 0 24 24"><path d="M16 3h5v5M4 20 21 3M21 16v5h-5M15 15l6 6M4 4l5 5"/></svg>',
  back: '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>',
  edit: '<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>',
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  next: '<svg viewBox="0 0 24 24"><path d="M3 6h12M3 11h7M3 16h7"/><path d="M14 11.5v8l6.5-4z" fill="currentColor"/></svg>',
  queue: '<svg viewBox="0 0 24 24"><path d="M3 6h12M3 12h12M3 18h7M18 13v8M14 17h8"/></svg>',
  folder: '<svg viewBox="0 0 24 24"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>',
  x: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  refresh: '<svg viewBox="0 0 24 24"><path d="M20 11a8 8 0 1 0-2.3 5.7M20 5v6h-6"/></svg>'
};

function saveLib(parts) { api.fx('libSave', parts); }
let sessT = null;
function saveSession() {
  clearTimeout(sessT);
  sessT = setTimeout(() => saveLib({ session: { queue, cur, time: audio.currentTime || 0 } }), 800);
}
function toast(t) { const el = $('toast'); el.textContent = t; el.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => { el.hidden = true; }, 2200); }

// ---------- Infos des morceaux ----------
const metaOf = (p) => L.meta[p] || null;
const titleOf = (p) => (metaOf(p) && metaOf(p).t) || cleanName(p);
const subOf = (p) => { const m = metaOf(p); return m ? [m.a, m.al, m.y].filter(Boolean).join(' · ') : ''; };
const thumbs = new Map();
// Pochette réduite chargée quand la ligne devient visible (et infos du morceau au passage)
const io = new IntersectionObserver((ents) => {
  for (const e of ents) {
    if (!e.isIntersecting) continue;
    const el = e.target; io.unobserve(el);
    const p = el.dataset.p;
    const apply = (url) => { if (url) { el.style.backgroundImage = `url("${url}")`; el.classList.add('has'); } };
    if (thumbs.has(p)) { apply(thumbs.get(p)); continue; }
    api.fx('audioThumb', { path: p }).then(async (url) => {
      thumbs.set(p, url || '');
      apply(url);
      if (!metaOf(p)) { const lib = await api.fx('lib').catch(() => null); if (lib && lib.meta[p]) { L.meta[p] = lib.meta[p]; const row = el.closest('.row'); if (row) { row.querySelector('.t b').textContent = titleOf(p); row.querySelector('.t small').textContent = subOf(p) || baseName(p); } } }
    });
  }
}, { rootMargin: '200px' });

// ---------- Listes (file, favoris, playlist, bibliothèque, récents) ----------
const isFav = (p) => L.favorites.some((x) => same(x, p));
function rowHtml(p, i, opts = {}) {
  const on = cur >= 0 && (opts.queueRow ? i === cur : same(queue[cur], p));
  return `<li class="row${on ? ' on' : ''}${bad.has(p) ? ' bad' : ''}" data-i="${i}" data-p="${esc(p)}" title="${esc(p)}">
    <span class="n">${i + 1}</span><span class="eq"><i></i><i></i><i></i></span>
    <span class="th" data-p="${esc(p)}" title="Lire">${ICON.note}<i class="pp"><svg class="i-play" viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg><svg class="i-pause" viewBox="0 0 24 24"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z"/></svg></i></span>
    <span class="t"><b>${esc(titleOf(p))}</b><small>${esc(subOf(p) || baseName(p))}</small></span>
    <button class="act hov" data-next title="Lire ensuite">${ICON.next}</button>
    <button class="act heart${isFav(p) ? ' on' : ''}" data-fav title="Favori">${ICON.heart}</button>
    <button class="act" data-more title="Plus">${ICON.more}</button></li>`;
}
function filterList(list) {
  const q = $('q').value.trim().toLowerCase();
  if (!q) return list;
  return list.filter((p) => (titleOf(p) + ' ' + subOf(p) + ' ' + baseName(p)).toLowerCase().includes(q));
}
// liste actuellement affichée (pour « tout lire » et les clics)
let shown = [];
function render() {
  for (const b of document.querySelectorAll('.ptabs button')) b.classList.toggle('on', b.dataset.v === view);
  const head = $('phead'), ol = $('list');
  head.innerHTML = '';
  $('hint').textContent = '';
  let list = [];
  if (view === 'queue') {
    list = queue;
    head.innerHTML = `<span class="ttl">File d'attente</span><span class="sub">${queue.length} morceau${queue.length > 1 ? 'x' : ''}</span>
      <button class="ic" data-h="savequeue" title="Enregistrer la file comme playlist">${ICON.queue}</button><button data-h="clear">Vider</button>`;
    $('hint').textContent = 'Glisse des musiques ici pour les ajouter';
  } else if (view === 'fav') {
    list = L.favorites;
    head.innerHTML = `<span class="ttl">Favoris</span><span class="sub">${list.length}</span>${list.length ? `<button data-h="playall">${ICON.play}Tout lire</button><button class="ic" data-h="shuffleall" title="Aléatoire">${ICON.shuffle}</button>` : ''}`;
  } else if (view === 'lists' && openList) {
    const pl = L.playlists.find((x) => x.id === openList);
    if (!pl) { openList = null; return render(); }
    list = pl.tracks;
    head.innerHTML = `<button class="back" data-h="back" title="Toutes les playlists">${ICON.back}</button><span class="ttl"></span><span class="sub">${list.length}</span>
      ${list.length ? `<button data-h="playall">${ICON.play}Lire</button><button class="ic" data-h="shuffleall" title="Aléatoire">${ICON.shuffle}</button>` : ''}
      <button class="ic" data-h="rename" title="Renommer">${ICON.edit}</button><button class="ic" data-h="delete" title="Supprimer la playlist">${ICON.trash}</button>`;
    head.querySelector('.ttl').textContent = pl.name;
  } else if (view === 'lists') {
    shown = [];
    ol.innerHTML = `<li class="pl new" data-new><span class="cv one">${ICON.plus}</span><span><b>Nouvelle playlist</b><small>Crée une liste et ajoute des morceaux avec ⋯</small></span></li>` +
      L.playlists.map((pl) => `<li class="pl" data-pl="${esc(pl.id)}"><span class="cv${pl.tracks.length < 4 ? ' one' : ''}">${pl.tracks.length < 4 ? ICON.note : pl.tracks.slice(0, 4).map((t) => `<i class="th" data-p="${esc(t)}" style=""></i>`).join('')}</span><span><b>${esc(pl.name)}</b><small>${pl.tracks.length} morceau${pl.tracks.length > 1 ? 'x' : ''}</small></span></li>`).join('');
    for (const el of ol.querySelectorAll('.cv .th')) io.observe(el);
    $('psearch').hidden = true;
    return;
  } else if (view === 'lib') {
    head.innerHTML = `<span class="ttl">Bibliothèque</span><span class="sub">${libList ? libList.length + ' morceaux' : 'recherche…'}</span>${libList && libList.length ? `<button data-h="playall">${ICON.play}Tout lire</button><button class="ic" data-h="shuffleall" title="Aléatoire">${ICON.shuffle}</button>` : ''}<button class="ic" data-h="rescan" title="Rechercher à nouveau">${ICON.refresh}</button>`;
    if (!libList) { scanLib(); ol.innerHTML = '<div class="empty">Recherche de tes musiques dans Musique et Téléchargements…</div>'; $('psearch').hidden = false; return; }
    list = libList.map((x) => x.path);
  } else if (view === 'recent') {
    list = L.history.map((h) => h.p);
    head.innerHTML = `<span class="ttl">Écoutés récemment</span><span class="sub">${list.length}</span>${list.length ? '<button data-h="clearhist">Effacer</button>' : ''}`;
  }
  $('psearch').hidden = false;
  // file d'attente : on garde la position réelle de chaque morceau (doublons, recherche)
  let idx = list.map((_, i) => i);
  if ($('q').value.trim()) { const keep = new Set(filterList(list)); idx = idx.filter((i) => keep.has(list[i])); }
  shown = idx.map((i) => list[i]);
  if (!shown.length) {
    const msg = { queue: 'Rien dans la file. Double-clique une musique dans Fichiers Island, ou glisse-la ici.', fav: 'Aucun favori. Clique ♥ sur un morceau pour le retrouver ici.', lists: 'Cette playlist est vide. Ajoute des morceaux avec le menu ⋯ d\'une musique.', lib: 'Aucune musique trouvée dans Musique et Téléchargements.', recent: 'Rien écouté pour le moment.' }[view];
    ol.innerHTML = `<div class="empty">${$('q').value ? 'Aucun résultat.' : msg}</div>`;
    return;
  }
  const limit = 600;   // on n'affiche pas des milliers de lignes d'un coup
  ol.innerHTML = shown.slice(0, limit).map((p, k) => rowHtml(p, view === 'queue' ? idx[k] : k, { queueRow: view === 'queue' })).join('') +
    (shown.length > limit ? `<div class="empty">… et ${shown.length - limit} autres : utilise la recherche</div>` : '');
  for (const el of ol.querySelectorAll('.th')) io.observe(el);
  if (view === 'queue') { const on = ol.querySelector('.row.on'); if (on) on.scrollIntoView({ block: 'nearest' }); }
}
async function scanLib(force) {
  if (scanLib.busy) return;
  scanLib.busy = true;
  if (force) libList = null;
  const r = await api.fx('libScan').catch(() => []);
  libList = (r || []).sort((a, b) => b.mtime - a.mtime);
  scanLib.busy = false;
  if (view === 'lib') render();
}
$('q').addEventListener('input', () => { clearTimeout(render.t); render.t = setTimeout(render, 150); });
for (const b of document.querySelectorAll('.ptabs button')) b.onclick = () => { view = b.dataset.v; if (view !== 'lists') openList = null; $('q').value = ''; render(); };

// Clics dans la liste
$('list').addEventListener('click', (e) => {
  const pl = e.target.closest('[data-pl]');
  if (pl) { openList = pl.dataset.pl; $('q').value = ''; render(); return; }
  if (e.target.closest('[data-new]')) { newPlaylist(); return; }
  const row = e.target.closest('.row');
  if (!row) return;
  const p = row.dataset.p;
  // Un clic sur la pochette : jouer (ou pause si c'est le morceau en cours)
  if (e.target.closest('.th')) {
    const i = Number(row.dataset.i);
    if (row.classList.contains('on') && (view !== 'queue' || i === cur)) { toggle(); return; }
    if (view === 'queue') play(i); else setQueue(shown, shown.indexOf(p));
    return;
  }
  if (e.target.closest('[data-fav]')) { toggleFav(p); return; }
  if (e.target.closest('[data-next]')) {
    const i = Number(row.dataset.i);
    if (view === 'queue' && i !== cur && cur >= 0) {   // déjà dans la file : on le déplace juste après
      const [t] = queue.splice(i, 1); if (i < cur) cur--;
      queue.splice(cur + 1, 0, t); saveSession(); render();
    } else insertNext(p);
    toast('Sera lu juste après'); return;
  }
  if (e.target.closest('[data-more]')) { const r = e.target.closest('[data-more]').getBoundingClientRect(); trackMenu(p, Number(row.dataset.i), r.left - 180, r.bottom + 4); return; }
});
$('list').addEventListener('dblclick', (e) => {
  const row = e.target.closest('.row');
  if (!row || e.target.closest('.act')) return;
  const p = row.dataset.p;
  if (view === 'queue') { play(Number(row.dataset.i)); return; }
  // jouer depuis une liste : toute la liste devient la file, à partir de ce morceau
  setQueue(shown, shown.indexOf(p));
});
$('list').addEventListener('contextmenu', (e) => {
  const row = e.target.closest('.row');
  if (!row) return;
  e.preventDefault();
  trackMenu(row.dataset.p, Number(row.dataset.i), e.clientX, e.clientY);
});
$('phead').addEventListener('click', (e) => {
  const h = e.target.closest('[data-h]');
  if (!h) return;
  const a = h.dataset.h;
  if (a === 'back') { openList = null; render(); }
  else if (a === 'clear') { if (cur >= 0) { queue = [queue[cur]]; cur = 0; } else queue = []; render(); saveSession(); }
  else if (a === 'playall') setQueue(shown, 0);
  else if (a === 'shuffleall') { const l = [...shown].sort(() => Math.random() - .5); setQueue(l, 0); }
  else if (a === 'rescan') scanLib(true).then(render);
  else if (a === 'clearhist') { L.history = []; saveLib({ history: [] }); render(); }
  else if (a === 'savequeue') prompt('Nom de la playlist', `Ma file du ${new Date().toLocaleDateString('fr-FR')}`).then((n) => { if (n) { const pl = createPlaylist(n); pl.tracks = [...queue]; savePlaylists(); toast(`Playlist « ${n} » créée`); } });
  else if (a === 'rename') { const pl = L.playlists.find((x) => x.id === openList); prompt('Renommer la playlist', pl.name).then((n) => { if (n) { pl.name = n; savePlaylists(); render(); } }); }
  else if (a === 'delete') { const pl = L.playlists.find((x) => x.id === openList); if (confirm(`Supprimer la playlist « ${pl.name} » ? (les fichiers ne sont pas supprimés)`)) { L.playlists = L.playlists.filter((x) => x !== pl); openList = null; savePlaylists(); render(); } }
});

// ---------- Favoris et playlists ----------
function toggleFav(p) {
  if (isFav(p)) L.favorites = L.favorites.filter((x) => !same(x, p));
  else { L.favorites.unshift(p); toast('Ajouté aux favoris ♥'); }
  saveLib({ favorites: L.favorites });
  syncNowPlaying();
  render();
}
const savePlaylists = () => saveLib({ playlists: L.playlists });
function createPlaylist(name) {
  const pl = { id: 'pl' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), name, tracks: [], created: Date.now() };
  L.playlists.push(pl);
  savePlaylists();
  return pl;
}
async function newPlaylist(withTrack) {
  const n = await prompt('Nouvelle playlist', `Playlist ${L.playlists.length + 1}`);
  if (!n) return;
  const pl = createPlaylist(n);
  if (withTrack) { pl.tracks.push(withTrack); savePlaylists(); toast(`Ajouté à « ${n} »`); }
  render();
}
function addToPlaylist(pl, p) {
  if (pl.tracks.some((x) => same(x, p))) { toast(`Déjà dans « ${pl.name} »`); return; }
  pl.tracks.push(p); savePlaylists(); toast(`Ajouté à « ${pl.name} »`);
  if (view === 'lists') render();
}

// ---------- Menus ----------
function menu(items, x, y) {
  const m = $('menu');
  m.innerHTML = '';
  for (const it of items) {
    if (!it) continue;
    if (it === '-') { m.appendChild(document.createElement('hr')); continue; }
    if (it.title) { const h = document.createElement('h6'); h.textContent = it.title; m.appendChild(h); continue; }
    const el = document.createElement('div');
    el.className = 'mi' + (it.red ? ' red' : '');
    el.innerHTML = (it.icon || '') + '<span></span>';
    el.querySelector('span').textContent = it.label;
    el.onclick = () => { hideMenu(); it.do(); };
    m.appendChild(el);
  }
  m.hidden = false;
  const r = m.getBoundingClientRect();
  m.style.left = Math.max(6, Math.min(x, innerWidth - r.width - 6)) + 'px';
  m.style.top = Math.max(6, Math.min(y, innerHeight - r.height - 6)) + 'px';
}
function hideMenu() { $('menu').hidden = true; }
window.addEventListener('mousedown', (e) => { if (!$('menu').hidden && !$('menu').contains(e.target)) hideMenu(); }, true);
function playlistItems(p) {
  return [{ title: 'Ajouter à une playlist' }, ...L.playlists.map((pl) => ({ label: pl.name, icon: ICON.queue, do: () => addToPlaylist(pl, p) })), { label: 'Nouvelle playlist…', icon: ICON.plus, do: () => newPlaylist(p) }];
}
function trackMenu(p, i, x, y) {
  const inPl = view === 'lists' && openList ? L.playlists.find((pl) => pl.id === openList) : null;
  menu([
    { label: 'Lire', icon: ICON.play, do: () => { if (view === 'queue') play(i); else setQueue(shown, shown.indexOf(p)); } },
    { label: 'Lire ensuite', icon: ICON.next, do: () => { insertNext(p); toast('Sera lu juste après'); } },
    { label: 'Ajouter à la file', icon: ICON.queue, do: () => { queue.push(p); saveSession(); if (view === 'queue') render(); toast('Ajouté à la file'); if (cur < 0) play(queue.length - 1); } },
    { label: isFav(p) ? 'Retirer des favoris' : 'Ajouter aux favoris', icon: ICON.heart, do: () => toggleFav(p) },
    '-',
    ...playlistItems(p),
    '-',
    { label: 'Afficher dans Fichiers Island', icon: ICON.folder, do: () => api.fx('reveal', { path: p }) },
    view === 'queue' ? { label: 'Retirer de la file', icon: ICON.x, red: true, do: () => removeFromQueue(i) } : null,
    inPl ? { label: `Retirer de « ${inPl.name} »`, icon: ICON.x, red: true, do: () => { inPl.tracks = inPl.tracks.filter((t) => !same(t, p)); savePlaylists(); render(); } } : null,
    view === 'recent' ? { label: 'Retirer des récents', icon: ICON.x, red: true, do: () => { L.history = L.history.filter((h) => !same(h.p, p)); saveLib({ history: L.history }); render(); } } : null
  ], x, y);
}
$('np-fav').onclick = () => { if (cur >= 0) toggleFav(queue[cur]); };
$('np-add').onclick = (e) => { if (cur < 0) return; const r = e.currentTarget.getBoundingClientRect(); menu(playlistItems(queue[cur]), r.left, r.bottom + 4); };
$('np-more').onclick = (e) => { if (cur < 0) return; const r = e.currentTarget.getBoundingClientRect(); trackMenu(queue[cur], cur, r.left, r.bottom + 4); };

// Petite fenêtre de saisie (nom de playlist)
function prompt(title, value) {
  return new Promise((resolve) => {
    $('m-title').textContent = title;
    $('m-input').value = value || '';
    $('modal').hidden = false;
    $('m-input').focus(); $('m-input').select();
    const done = (v) => { $('modal').hidden = true; $('m-ok').onclick = $('m-no').onclick = null; $('m-input').onkeydown = null; resolve(v); };
    $('m-ok').onclick = () => done($('m-input').value.trim());
    $('m-no').onclick = () => done(null);
    $('m-input').onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') done($('m-input').value.trim()); if (e.key === 'Escape') done(null); };
  });
}

// ---------- File d'attente ----------
function setQueue(list, index) {
  if (!list.length) return;
  queue = [...list]; back = []; cur = -1;
  view = 'queue'; openList = null; $('q').value = '';
  play(Math.max(0, index));
}
function insertNext(p) {
  if (cur < 0) { queue.push(p); play(queue.length - 1); return; }
  queue.splice(cur + 1, 0, p);
  saveSession();
  if (view === 'queue') render();
}
function removeFromQueue(i) {
  if (i === cur) { queue.splice(i, 1); if (!queue.length) { audio.pause(); cur = -1; render(); saveSession(); return; } cur = -1; play(Math.min(i, queue.length - 1)); return; }
  queue.splice(i, 1);
  if (i < cur) cur--;
  render(); saveSession();
}

// ---------- Lecture ----------
function setFill(r) { const max = Number(r.max) || 1; r.style.setProperty('--p', (Number(r.value) / max * 100) + '%'); }
function syncNowPlaying() {
  const p = queue[cur];
  $('np-fav').classList.toggle('on', !!p && isFav(p));
  $('np-fav').title = p && isFav(p) ? 'Retirer des favoris' : 'Ajouter aux favoris';
}
async function play(i, startAt = 0, autoplay = true) {
  if (i < 0 || i >= queue.length) return;
  if (cur >= 0 && cur !== i) back.push(cur);
  cur = i;
  const p = queue[i];
  $('err').hidden = true;
  $('pos').value = 0; $('pos').max = 1; setFill($('pos')); $('cur').textContent = '0:00'; $('dur').textContent = '0:00';
  audio.src = fileUrl(p);
  if (startAt) audio.addEventListener('loadedmetadata', () => { audio.currentTime = startAt; }, { once: true });
  if (autoplay) audio.play().catch(() => { });
  $('title').textContent = titleOf(p);
  $('sub').textContent = subOf(p);
  document.title = titleOf(p) + ' – Lecteur Island';
  syncNowPlaying();
  render();
  saveSession();
  // Écoutés récemment
  L.history = [{ p, at: Date.now() }, ...L.history.filter((h) => !same(h.p, p))].slice(0, 200);
  saveLib({ history: L.history });
  const m = await api.fx('audioMeta', { path: p }).catch(() => ({})) || {};
  if (queue[cur] !== p) return;
  L.meta[p] = { t: m.title || '', a: m.artist || '', al: m.album || '', y: m.year || '' };
  saveLib({ meta: { [p]: L.meta[p] } });
  $('title').textContent = titleOf(p);
  $('sub').textContent = subOf(p) || 'Artiste inconnu';
  document.title = titleOf(p) + ' – Lecteur Island';
  if (m.cover) { $('cover').src = m.cover; $('bg').style.backgroundImage = `url("${m.cover}")`; }
  else { $('cover').removeAttribute('src'); $('bg').style.backgroundImage = ''; }
  const row = $('list').querySelector(`.row[data-i="${i}"]`);
  if (row) { row.querySelector('.t b').textContent = titleOf(p); row.querySelector('.t small').textContent = subOf(p) || baseName(p); }
  // Windows (pilule Island, écran de verrouillage, touches multimédia) sait ce qui joue
  if ('mediaSession' in navigator) {
    try { navigator.mediaSession.metadata = new MediaMetadata({ title: titleOf(p), artist: m.artist || '', album: m.album || '', artwork: m.cover ? [{ src: m.cover, sizes: '512x512' }] : [] }); } catch { }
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
  if (shuffle && back.length) { const j = back.pop(); cur = -1; play(j); return; }
  play(cur > 0 ? cur - 1 : (repeat === 'all' ? queue.length - 1 : 0));
}
function toggle() { if (!audio.src) { if (queue.length) play(Math.max(0, cur)); return; } if (audio.paused) audio.play().catch(() => { }); else audio.pause(); }

audio.addEventListener('ended', () => next(false));
audio.addEventListener('play', () => { document.body.classList.remove('paused'); $('i-play').innerHTML = '<path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z"/>'; });
audio.addEventListener('pause', () => { document.body.classList.add('paused'); $('i-play').innerHTML = '<path d="M8 5v14l11-7z"/>'; saveSession(); });
audio.addEventListener('loadedmetadata', () => { $('pos').max = audio.duration || 0; $('dur').textContent = fmt(audio.duration); });
let seeking = false;
audio.addEventListener('timeupdate', () => {
  if (seeking) return;
  $('pos').value = audio.currentTime;
  $('cur').textContent = fmt(audio.currentTime);
  setFill($('pos'));
  if ('mediaSession' in navigator && audio.duration) { try { navigator.mediaSession.setPositionState({ duration: audio.duration, position: audio.currentTime, playbackRate: 1 }); } catch { } }
});
setInterval(() => { if (!audio.paused) saveSession(); }, 10000);
audio.addEventListener('error', () => {
  const p = queue[cur];
  if (!p || !audio.getAttribute('src')) return;
  bad.add(p);
  const code = audio.error ? audio.error.code : 0;
  const why = { 1: 'Lecture interrompue.', 2: 'Le fichier ne peut pas être lu (déplacé, disque, réseau ?).', 3: 'Le fichier semble abîmé.', 4: 'Ce format n\'est pas pris en charge, ou le fichier a été déplacé.' }[code] || 'Lecture impossible.';
  $('err-text').textContent = `${why} « ${baseName(p)} »`;
  $('err').hidden = false;
  render();
  api.log && api.log('[lecteur] erreur ' + code + ' : ' + p);
  if (queue.some((q) => !bad.has(q))) setTimeout(() => { if (queue[cur] === p) next(false); }, 2500);
});
$('err-open').onclick = () => { const p = queue[cur]; if (p) api.fx('open', { path: p }); };
$('pos').addEventListener('input', () => { seeking = true; $('cur').textContent = fmt(Number($('pos').value)); setFill($('pos')); });
$('pos').addEventListener('change', () => { audio.currentTime = Number($('pos').value); seeking = false; });

// Volume (gardé d'une fois sur l'autre)
audio.volume = Number(localStorage.getItem('pl.vol') || 1);
$('vol').value = audio.volume; setFill($('vol'));
function volIcon() {
  const v = audio.muted ? 0 : audio.volume;
  $('i-vol').innerHTML = v === 0 ? '<path d="M11 5 6 9H3v6h3l5 4z"/><path d="M22 9l-6 6M16 9l6 6"/>' : v < .5 ? '<path d="M11 5 6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/>' : '<path d="M11 5 6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/>';
}
function setVol(v) { audio.volume = Math.max(0, Math.min(1, v)); audio.muted = false; $('vol').value = audio.volume; setFill($('vol')); volIcon(); localStorage.setItem('pl.vol', audio.volume); }
$('vol').addEventListener('input', () => setVol(Number($('vol').value)));
$('b-mute').onclick = () => { audio.muted = !audio.muted; volIcon(); };
volIcon();

// Aléatoire / répéter
function syncModes() {
  $('b-shuffle').classList.toggle('on', shuffle);
  $('b-repeat').classList.toggle('on', repeat !== 'off');
  $('b-repeat').classList.toggle('one', repeat === 'one');
  $('b-repeat').title = { off: 'Répéter : non', all: 'Répéter : toute la liste', one: 'Répéter : ce morceau' }[repeat];
}
$('b-shuffle').onclick = () => { shuffle = !shuffle; localStorage.setItem('pl.shuffle', shuffle ? '1' : '0'); syncModes(); toast(shuffle ? 'Lecture aléatoire' : 'Lecture dans l\'ordre'); };
$('b-repeat').onclick = () => { repeat = { off: 'all', all: 'one', one: 'off' }[repeat]; localStorage.setItem('pl.repeat', repeat); syncModes(); toast({ off: 'Pas de répétition', all: 'Répéter toute la liste', one: 'Répéter ce morceau' }[repeat]); };
syncModes();
$('b-play').onclick = toggle;
$('b-next').onclick = () => next(true);
$('b-prev').onclick = prev;
for (const b of document.querySelectorAll('.tb [data-w]')) b.onclick = () => { saveLib({ session: { queue, cur, time: audio.currentTime || 0 } }); api.fx('playerWin', { do: b.dataset.w }); };
window.addEventListener('beforeunload', () => saveLib({ session: { queue, cur, time: audio.currentTime || 0 } }));

// Touches multimédia, pilule Island, écran de verrouillage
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
  if (!$('modal').hidden) return;
  if (e.target.tagName === 'INPUT' && e.target.type !== 'range') { if (e.key === 'Escape') { e.target.value = ''; render(); e.target.blur(); } return; }
  const k = e.key;
  if (k === ' ') { e.preventDefault(); toggle(); }
  else if (k === 'ArrowRight' && e.ctrlKey) { e.preventDefault(); next(true); }
  else if (k === 'ArrowLeft' && e.ctrlKey) { e.preventDefault(); prev(); }
  else if (k === 'ArrowRight') { e.preventDefault(); audio.currentTime = Math.min(audio.duration || 0, audio.currentTime + 5); }
  else if (k === 'ArrowLeft') { e.preventDefault(); audio.currentTime = Math.max(0, audio.currentTime - 5); }
  else if (k === 'ArrowUp') { e.preventDefault(); setVol(audio.volume + .05); }
  else if (k === 'ArrowDown') { e.preventDefault(); setVol(audio.volume - .05); }
  else if (k === 'm' || k === 'M') { audio.muted = !audio.muted; volIcon(); }
  else if ((k === 'l' || k === 'L') && cur >= 0) toggleFav(queue[cur]);
  else if (k === 'f' && e.ctrlKey) { e.preventDefault(); $('q').focus(); }
  else if (k === 'Escape') { if (!$('menu').hidden) hideMenu(); else api.fx('playerWin', { do: 'min' }); }
});

// Glisser des musiques sur le lecteur : ajoutées à la file
window.addEventListener('dragover', (e) => { e.preventDefault(); document.body.classList.add('drop'); });
window.addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.body.classList.remove('drop'); });
window.addEventListener('drop', (e) => {
  e.preventDefault(); document.body.classList.remove('drop');
  const paths = [...(e.dataTransfer.files || [])].map((f) => api.pathForFile(f)).filter((p) => p && AUD.test(p));
  if (!paths.length) return;
  const was = queue.length;
  queue.push(...paths);
  view = 'queue'; render(); saveSession();
  toast(`${paths.length} morceau${paths.length > 1 ? 'x' : ''} ajouté${paths.length > 1 ? 's' : ''}`);
  if (cur < 0) play(was);
});

// Ordres de Fichiers Island : nouvelle liste, ajout, ou reprise de la dernière session
api.onFx('fx:player', async (d) => {
  await ready;
  if (d.restore) {
    const s = L.session;
    if (s && Array.isArray(s.queue) && s.queue.length) { queue = s.queue; play(Math.max(0, Math.min(queue.length - 1, s.cur || 0)), s.time || 0, false); }
    else { view = 'lib'; render(); }
    return;
  }
  const items = (d.list || []).filter(Boolean);
  if (!items.length) return;
  if (d.next) {   // lire juste après le morceau en cours, dans l'ordre choisi
    if (cur < 0) { setQueue(items, 0); return; }
    queue.splice(cur + 1, 0, ...items); saveSession(); if (view === 'queue') render();
    toast(items.length > 1 ? `${items.length} morceaux seront lus juste après` : 'Sera lu juste après'); return;
  }
  if (d.add) { queue.push(...items); saveSession(); if (view === 'queue') render(); if (cur < 0) play(queue.length - items.length); return; }
  setQueue(items, d.index || 0);
});

// Démarrage : on charge la bibliothèque avant les ordres de Fichiers Island
document.body.classList.add('paused');
const ready = api.fx('lib').then((lib) => { if (lib) L = { ...L, ...lib }; render(); }).catch(() => { });
