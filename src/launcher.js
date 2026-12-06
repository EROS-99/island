// Menu Démarrer Island : Épinglé, Toutes les applis, Recommandations, recherche, compte, alimentation
const api = window.islandApi;
const $ = (id) => document.getElementById(id);
const COLS = 6;
const ROWS = 3;
const PAGE = COLS * ROWS;

let data = { apps: [], startPins: [], recent: [], user: null, settings: [], loading: true };
let view = 'home';
let page = 0;
let sel = -1;              // élément choisi au clavier (dans la vue affichée)
let nav = [];              // éléments navigables de la vue : [{ el, run }]
let files = { q: '', items: [] };
let searchTimer = null;

// Recherche sans accents ni majuscules
const plain = (s) => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const appById = (id) => data.apps.find((a) => a.id === id);

function score(name, q) {
  const n = plain(name);
  if (n.startsWith(q)) return 4;
  if (n.split(/[\s\-_.()]+/).some((w) => w.startsWith(q))) return 3;
  return n.includes(q) ? 1 : 0;
}

function icon(src, label, cls = 'letter') {
  if (src) { const i = document.createElement('img'); i.src = src; i.alt = ''; return i; }
  const s = document.createElement('span');
  s.className = cls;
  s.textContent = (label || '?').charAt(0).toUpperCase();
  return s;
}

function ago(t) {
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return 'À l\'instant';
  if (m < 60) return `Il y a ${m} min`;
  const h = Math.round(m / 60);
  if (h < 24) return `Il y a ${h} h`;
  const d = Math.floor(h / 24);
  if (d === 1) return 'Hier';
  if (d < 7) return `Il y a ${d} j`;
  return new Date(t).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
}
const folderOf = (p) => { const parts = p.split(/[\\/]/); parts.pop(); return parts.slice(-2).join('\\'); };

// ---------- Vues ----------
function show(v) {
  view = v;
  for (const id of ['home', 'all', 'more', 'search']) $('v-' + id).hidden = id !== v;
  $('letters').hidden = true;
  closePop();
  sel = -1;
  render();
}

function render() {
  nav = [];
  if (view === 'home') renderHome();
  else if (view === 'all') renderAll();
  else if (view === 'more') renderRecs($('more'), data.recent, 100);
  else renderSearch();
  markSel();
}

function renderHome() {
  const ids = data.startPins.filter((id) => appById(id));
  const pages = Math.max(1, Math.ceil(ids.length / PAGE));
  page = Math.min(page, pages - 1);
  const box = $('pins');
  box.textContent = '';
  if (!ids.length) {
    const p = document.createElement('p');
    p.className = 'empty';
    p.textContent = data.loading ? 'Chargement des applis…' : 'Clic droit sur une appli (Toutes les applis) pour l\'épingler ici';
    box.appendChild(p);
  }
  ids.slice(page * PAGE, page * PAGE + PAGE).forEach((id) => {
    const a = appById(id);
    const b = document.createElement('button');
    b.className = 'tile';
    b.title = a.name;
    b.dataset.id = id;
    b.draggable = true;
    const n = document.createElement('span');
    n.textContent = a.name;
    b.append(icon(a.icon, a.name), n);
    b.addEventListener('click', () => api.launcherOpen(id));
    b.addEventListener('contextmenu', (e) => { e.preventDefault(); appMenu(e, a, true); });
    dragPin(b);
    box.appendChild(b);
    nav.push({ el: b, run: () => api.launcherOpen(id) });
  });
  $('pins-wrap').style.height = (ROWS * 84 + (ROWS - 1) * 2) + 'px';
  const dots = $('dots');
  dots.textContent = '';
  if (pages > 1) for (let i = 0; i < pages; i++) {
    const d = document.createElement('button');
    d.className = i === page ? 'on' : '';
    d.title = 'Page ' + (i + 1);
    d.addEventListener('click', () => { page = i; render(); });
    dots.appendChild(d);
  }
  renderRecs($('recs'), data.recent, 6);
}

function renderRecs(box, list, max) {
  box.textContent = '';
  if (!list.length) {
    const p = document.createElement('p');
    p.className = 'empty';
    p.textContent = 'Les fichiers que tu ouvres apparaîtront ici';
    box.appendChild(p);
    return;
  }
  list.slice(0, max).forEach((f) => {
    const b = document.createElement('button');
    b.className = 'rec';
    b.title = f.path;
    const t = document.createElement('div');
    const name = document.createElement('b'); name.textContent = f.name;
    const sub = document.createElement('small'); sub.textContent = ago(f.time);
    t.append(name, sub);
    const ext = (f.name.split('.').pop() || '').slice(0, 4);
    b.append(icon(f.icon, ext), t);
    b.addEventListener('click', () => api.launcherFile(f.path));
    b.addEventListener('contextmenu', (e) => { e.preventDefault(); fileMenu(e, f); });
    box.appendChild(b);
    nav.push({ el: b, run: () => api.launcherFile(f.path) });
  });
}

const letterOf = (name) => { const c = plain(name).charAt(0).toUpperCase(); return /[A-Z]/.test(c) ? c : '#'; };
function renderAll() {
  const box = $('all');
  box.textContent = '';
  const list = [...data.apps].sort((x, y) => x.name.localeCompare(y.name, 'fr', { sensitivity: 'base' }));
  let cur = null;
  for (const a of list) {
    const L = letterOf(a.name);
    if (L !== cur) {
      cur = L;
      const h = document.createElement('h3');
      h.textContent = L;
      h.id = 'L-' + L;
      h.addEventListener('click', showLetters);
      box.appendChild(h);
    }
    box.appendChild(appRow(a));
  }
  if (!list.length) {
    const p = document.createElement('p'); p.className = 'empty';
    p.textContent = data.loading ? 'Chargement des applis…' : 'Aucune appli trouvée';
    box.appendChild(p);
  }
}
function showLetters() {
  const box = $('letters');
  box.textContent = '';
  const have = new Set(data.apps.map((a) => letterOf(a.name)));
  for (const L of ['#', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ']) {
    const b = document.createElement('button');
    b.textContent = L;
    b.disabled = !have.has(L);
    b.addEventListener('click', () => { box.hidden = true; const h = $('L-' + L); if (h) h.scrollIntoView({ block: 'start' }); });
    box.appendChild(b);
  }
  box.hidden = false;
}

function appRow(a, kind) {
  const b = document.createElement('button');
  b.className = 'row';
  b.title = a.name;
  const t = document.createElement('span'); t.className = 'txt';
  const n = document.createElement('b'); n.textContent = a.name;
  t.appendChild(n);
  b.append(icon(a.icon, a.name), t);
  if (kind) { const k = document.createElement('span'); k.className = 'kind'; k.textContent = kind; b.appendChild(k); }
  b.addEventListener('click', () => api.launcherOpen(a.id));
  b.addEventListener('contextmenu', (e) => { e.preventDefault(); appMenu(e, a, data.startPins.includes(a.id)); });
  nav.push({ el: b, run: () => api.launcherOpen(a.id) });
  return b;
}

const SVG = {
  gear: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9 7 7M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1"/></svg>',
  web: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>'
};
function svgRow(svg, title, sub, run, kind) {
  const b = document.createElement('button');
  b.className = 'row';
  const ic = document.createElement('span'); ic.className = 'icon-svg'; ic.innerHTML = svg;
  const t = document.createElement('span'); t.className = 'txt';
  const n = document.createElement('b'); n.textContent = title; t.appendChild(n);
  if (sub) { const s = document.createElement('small'); s.textContent = sub; t.appendChild(s); }
  b.append(ic, t);
  if (kind) { const k = document.createElement('span'); k.className = 'kind'; k.textContent = kind; b.appendChild(k); }
  b.addEventListener('click', run);
  nav.push({ el: b, run });
  return b;
}
function fileRow(f) {
  const b = document.createElement('button');
  b.className = 'row';
  b.title = f.path;
  const t = document.createElement('span'); t.className = 'txt';
  const n = document.createElement('b'); n.textContent = f.name;
  const s = document.createElement('small'); s.textContent = folderOf(f.path);
  t.append(n, s);
  b.append(icon(f.icon, f.folder ? '📁' : (f.name.split('.').pop() || '')), t);
  const run = () => api.launcherFile(f.path);
  b.addEventListener('click', run);
  b.addEventListener('contextmenu', (e) => { e.preventDefault(); fileMenu(e, f); });
  nav.push({ el: b, run });
  return b;
}

function renderSearch() {
  const raw = $('q').value.trim();
  const q = plain(raw);
  const box = $('results');
  box.textContent = '';
  const section = (title) => { const h = document.createElement('h3'); h.textContent = title; box.appendChild(h); };

  const appsFound = data.apps.map((a) => ({ a, s: score(a.name, q) })).filter((x) => x.s > 0)
    .sort((x, y) => y.s - x.s || x.a.name.localeCompare(y.a.name, 'fr')).slice(0, 6).map((x) => x.a);
  const sets = data.settings.map((s) => ({ s, sc: Math.max(score(s.name, q), s.kw.split(' ').some((w) => w.startsWith(q)) ? 2 : 0) }))
    .filter((x) => x.sc > 0).sort((x, y) => y.sc - x.sc).slice(0, 4).map((x) => x.s);
  // Fichiers : récents qui correspondent, puis l'index de Windows
  const seen = new Set();
  const docs = [];
  for (const f of data.recent) if (plain(f.name).includes(q) && !seen.has(f.path)) { seen.add(f.path); docs.push(f); }
  if (plain(files.q) === q) for (const f of files.items) if (!seen.has(f.path)) { seen.add(f.path); docs.push(f); }

  if (appsFound.length) { section('Applis'); appsFound.forEach((a) => box.appendChild(appRow(a, 'Appli'))); }
  if (sets.length) {
    section('Paramètres');
    sets.forEach((s) => box.appendChild(svgRow(SVG.gear, s.name, '', () => api.launcherSetting(s.id), 'Paramètre')));
  }
  if (docs.length) { section('Documents'); docs.slice(0, 10).forEach((f) => box.appendChild(fileRow(f))); }
  section('Web');
  box.appendChild(svgRow(SVG.web, `Rechercher « ${raw} » sur le web`, 'Ouvre le navigateur', () => api.launcherWeb(raw)));
  if (sel < 0) sel = 0;   // Entrée = premier résultat
}

function markSel() {
  nav.forEach((n, i) => n.el.classList.toggle('sel', i === sel));
  if (nav[sel]) nav[sel].el.scrollIntoView({ block: 'nearest' });
}

// ---------- Glisser pour réordonner les épingles ----------
let dragId = null;
function dragPin(b) {
  b.addEventListener('dragstart', (e) => { dragId = b.dataset.id; b.classList.add('drag'); e.dataTransfer.effectAllowed = 'move'; });
  b.addEventListener('dragend', () => { dragId = null; b.classList.remove('drag'); document.querySelectorAll('.tile.over').forEach((t) => t.classList.remove('over')); });
  b.addEventListener('dragover', (e) => { if (dragId && dragId !== b.dataset.id) { e.preventDefault(); b.classList.add('over'); } });
  b.addEventListener('dragleave', () => b.classList.remove('over'));
  b.addEventListener('drop', (e) => {
    e.preventDefault();
    b.classList.remove('over');
    if (!dragId || dragId === b.dataset.id) return;
    const ids = data.startPins.filter((id) => id !== dragId);
    ids.splice(ids.indexOf(b.dataset.id), 0, dragId);
    data.startPins = ids;
    api.launcherReorder(ids);
    render();
  });
}

// ---------- Petits menus ----------
function openPop(items, x, y, above) {
  const pop = $('pop');
  pop.textContent = '';
  for (const it of items) {
    if (it === '-') { pop.appendChild(document.createElement('hr')); continue; }
    const b = document.createElement('button');
    b.textContent = it.label;
    if (it.danger) b.className = 'danger';
    b.addEventListener('click', () => { closePop(); it.run(); });
    pop.appendChild(b);
  }
  pop.hidden = false;
  const r = pop.getBoundingClientRect();
  const W = window.innerWidth, H = window.innerHeight;
  pop.style.left = Math.max(8, Math.min(x, W - r.width - 8)) + 'px';
  pop.style.top = Math.max(8, Math.min(above ? y - r.height - 6 : y, H - r.height - 8)) + 'px';
}
function closePop() { $('pop').hidden = true; }

function appMenu(e, a, inStart) {
  const items = [{ label: 'Ouvrir', run: () => api.launcherOpen(a.id) }, '-'];
  if (inStart) {
    if (data.startPins[0] !== a.id) items.push({ label: 'Placer en premier', run: () => api.launcherStartPin(a.id, 'first') });
    items.push({ label: 'Désépingler du menu Démarrer', run: () => api.launcherStartPin(a.id, 'remove') });
  } else items.push({ label: 'Épingler au menu Démarrer', run: () => api.launcherStartPin(a.id, 'add') });
  items.push({ label: a.pinned ? 'Retirer du dock' : 'Épingler au dock', run: () => api.launcherPin(a.id) });
  openPop(items, e.clientX, e.clientY);
}
function fileMenu(e, f) {
  openPop([
    { label: 'Ouvrir', run: () => api.launcherFile(f.path) },
    { label: 'Ouvrir l\'emplacement du fichier', run: () => api.launcherFile(f.path, 'folder') }
  ], e.clientX, e.clientY);
}
$('me').addEventListener('click', () => {
  const r = $('me').getBoundingClientRect();
  openPop([
    { label: 'Paramètres du compte', run: () => api.launcherPower('account') },
    { label: 'Verrouiller', run: () => api.launcherPower('lock') },
    { label: 'Se déconnecter', run: () => api.launcherPower('signout') }
  ], r.left, r.top, true);
});
$('power').addEventListener('click', () => {
  const r = $('power').getBoundingClientRect();
  openPop([
    { label: 'Verrouiller', run: () => api.launcherPower('lock') },
    { label: 'Mettre en veille', run: () => api.launcherPower('sleep') },
    '-',
    { label: 'Redémarrer', run: () => api.launcherPower('restart'), danger: true },
    { label: 'Arrêter', run: () => api.launcherPower('shutdown'), danger: true }
  ], r.right - 200, r.top, true);
});
document.querySelectorAll('[data-folder]').forEach((b) => b.addEventListener('click', () => api.launcherFolder(b.dataset.folder)));
$('set-btn').addEventListener('click', () => api.launcherSetting(data.settings.find((s) => s.name === 'Paramètres')?.id));
$('to-all').addEventListener('click', () => show('all'));
$('to-more').addEventListener('click', () => show('more'));
document.querySelectorAll('[data-back]').forEach((b) => b.addEventListener('click', () => show('home')));
document.addEventListener('mousedown', (e) => { if (!$('pop').contains(e.target)) closePop(); });
document.addEventListener('contextmenu', (e) => e.preventDefault());

// Molette sur Épinglé : page suivante / précédente
$('pins-wrap').addEventListener('wheel', (e) => {
  const pages = Math.ceil(data.startPins.filter((id) => appById(id)).length / PAGE);
  if (pages < 2) return;
  const p = Math.max(0, Math.min(pages - 1, page + Math.sign(e.deltaY)));
  if (p !== page) { page = p; render(); }
}, { passive: true });

// ---------- Recherche ----------
$('q').addEventListener('input', () => {
  const q = $('q').value.trim();
  sel = -1;
  if (!q) { show('home'); return; }
  if (view !== 'search') show('search'); else render();
  clearTimeout(searchTimer);
  if (q.length >= 2) searchTimer = setTimeout(() => api.launcherSearch(q), 220);
});
api.onLauncherResults((r) => {
  files = r || { q: '', items: [] };
  if (view === 'search' && plain(files.q) === plain($('q').value.trim())) { const s = sel; render(); sel = s; markSel(); }
});

// ---------- Clavier ----------
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (!$('pop').hidden) closePop();
    else if (!$('letters').hidden) $('letters').hidden = true;
    else if ($('q').value) { $('q').value = ''; show('home'); }
    else if (view !== 'home') show('home');
    else api.launcherClose();
    return;
  }
  if (e.key === 'Enter') { const n = nav[sel >= 0 ? sel : 0]; if (n) n.run(); return; }
  const grid = view === 'home' && sel < nav.length && nav[sel]?.el.classList.contains('tile');
  const step = { ArrowDown: grid ? COLS : 1, ArrowUp: grid ? -COLS : -1, ArrowRight: 1, ArrowLeft: -1 }[e.key];
  if (step === undefined) return;
  if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && document.activeElement === $('q') && view === 'search') return;
  e.preventDefault();
  sel = sel < 0 ? 0 : Math.max(0, Math.min(nav.length - 1, sel + step));
  markSel();
});

// ---------- Données ----------
api.onLauncher((d) => {
  data = { ...data, ...d };
  const u = data.user;
  if (u) {
    $('me-name').textContent = u.name || '';
    $('me-letter').textContent = (u.name || '?').charAt(0).toUpperCase();
    $('me-pic').hidden = !u.picture;
    if (u.picture) $('me-pic').src = u.picture;
    $('me-letter').hidden = !!u.picture;
  }
  const s = sel;
  render();
  sel = s; markSel();
});
window.addEventListener('focus', () => $('q').focus());
// Le menu est réutilisé : à chaque ouverture, il repart de l'accueil
api.onLauncherReset(() => {
  $('q').value = '';
  page = 0;
  files = { q: '', items: [] };
  closePop();
  show('home');
  const m = document.querySelector('.menu');
  m.style.animation = 'none'; void m.offsetWidth; m.style.animation = '';
  $('q').focus();
});
$('q').focus();
render();
