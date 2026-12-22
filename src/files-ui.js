// Fichiers Island : interface (onglets, panneaux, vues, sélection, menus, aperçu rapide…)
const api = window.islandApi;
const fx = (cmd, a) => api.fx(cmd, a);
const $ = (id) => document.getElementById(id);
const I = window.FX_ICONS;
const svg = (k, cls = '') => { const d = I[k] || I.folder; return `<svg class="${cls}" viewBox="0 0 24 24"${d[0] ? ` style="color:${d[0]}"` : ''}>${d[1]}</svg>`; };
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
window.addEventListener('error', (e) => api.log && api.log('[fichiers] ' + e.message + ' (ligne ' + e.lineno + ')'));
window.addEventListener('unhandledrejection', (e) => api.log && api.log('[fichiers] ' + (e.reason && e.reason.stack ? e.reason.stack.split('\n').slice(0, 3).join(' | ') : e.reason)));

let INIT = null;            // dossiers connus, épingles, étiquettes, préférences
let PREF = { hidden: false, ext: true };
let tabs = [], curTab = null;
let clip = null;            // { paths, cut, mtp? }
const undoStack = [];
let showInfo = true;

// ---------- Outils ----------
const WIN = /Windows/.test(navigator.userAgent);
const SEP = WIN ? '\\' : '/';
const isReal = (p) => WIN ? /^([a-z]:\\|\\\\[^\\]+\\[^\\]+)/i.test(p || '') : /^\//.test(p || '');
const isMtp = (p) => /^mtp:/.test(p || '');
const isServer = (p) => /^\\\\[^\\]+\\?$/.test(p || '');
const base = (p) => { const s = p.replace(/[\\/]+$/, ''); const i = s.lastIndexOf(SEP); return i >= 0 ? s.slice(i + 1) : s; };
const parentOf = (p) => {
  if (isMtp(p)) { const s = p.slice(4).split('/'); return s.length > 1 ? 'mtp:' + s.slice(0, -1).join('/') : 'island:pc'; }
  if (!isReal(p) && !isServer(p)) return null;
  if (!WIN) { if (p === '/') return 'island:pc'; const j = p.replace(/\/+$/, '').lastIndexOf('/'); return j <= 0 ? '/' : p.slice(0, j); }
  if (/^[a-z]:\\?$/i.test(p)) return 'island:pc';
  if (/^\\\\[^\\]+\\[^\\]+\\?$/.test(p)) return '\\\\' + p.split('\\')[2];
  if (isServer(p)) return 'island:network';
  const s = p.replace(/\\+$/, ''); const i = s.lastIndexOf(SEP);
  const par = s.slice(0, i);
  return /^[a-z]:$/i.test(par) ? par + SEP : par;
};
const join = (d, n) => d.endsWith(SEP) ? d + n : d + SEP + n;
const extOf = (n) => { const i = n.lastIndexOf('.'); return i > 0 ? n.slice(i + 1).toLowerCase() : ''; };
const driveOf = (p) => (p.match(/^([a-z]:)/i) || [, ''])[1].toLowerCase() || (p.match(/^\\\\[^\\]+\\[^\\]+/) || [''])[0].toLowerCase();
function fmtSize(b) {
  if (!b && b !== 0) return '';
  if (b < 1024) return b + ' o';
  const u = ['Ko', 'Mo', 'Go', 'To']; let i = -1;
  do { b /= 1024; i++; } while (b >= 1024 && i < u.length - 1);
  return (b >= 100 ? Math.round(b) : b.toFixed(1).replace('.', ',')) + ' ' + u[i];
}
function fmtDate(ms) {
  if (!ms) return '';
  const d = new Date(ms), now = new Date();
  const t = d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === now.toDateString()) return "aujourd'hui " + t;
  const y = new Date(now); y.setDate(now.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return 'hier ' + t;
  return d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' }) + ' ' + t;
}
const TYPE_NAMES = { pdf: 'Document PDF', doc: 'Document Word', docx: 'Document Word', xls: 'Feuille Excel', xlsx: 'Feuille Excel', ppt: 'Présentation', pptx: 'Présentation', txt: 'Texte', md: 'Texte Markdown', csv: 'Tableau CSV',
  jpg: 'Image JPEG', jpeg: 'Image JPEG', png: 'Image PNG', gif: 'Image GIF', webp: 'Image WebP', svg: 'Image SVG', heic: 'Photo HEIC', bmp: 'Image BMP',
  mp4: 'Vidéo MP4', mkv: 'Vidéo MKV', avi: 'Vidéo AVI', mov: 'Vidéo MOV', webm: 'Vidéo WebM', mp3: 'Audio MP3', wav: 'Audio WAV', flac: 'Audio FLAC', m4a: 'Audio M4A', ogg: 'Audio OGG',
  zip: 'Archive ZIP', rar: 'Archive RAR', '7z': 'Archive 7z', exe: 'Application', msi: 'Installateur', lnk: 'Raccourci', js: 'JavaScript', html: 'Page web', css: 'Feuille de style', json: 'JSON', py: 'Python', ps1: 'Script PowerShell', bat: 'Script', iso: 'Image disque' };
const typeName = (it) => it.kind === 'drive' ? 'Disque' : it.kind === 'computer' ? 'Ordinateur' : it.kind === 'share' ? 'Dossier partagé' : it.dir ? 'Dossier' : (TYPE_NAMES[extOf(it.name)] || (extOf(it.name) ? 'Fichier ' + extOf(it.name).toUpperCase() : 'Fichier'));
const IMG = /\.(jpe?g|png|gif|webp|bmp|svg|avif|ico)$/i, VID = /\.(mp4|webm|mkv|mov|m4v|ogv)$/i, AUD = /\.(mp3|wav|flac|m4a|aac|ogg|opus)$/i;
const TXT = /\.(txt|md|log|csv|json|js|ts|jsx|tsx|css|html?|xml|ya?ml|ini|cfg|conf|py|ps1|bat|cmd|sh|c|cpp|h|cs|java|go|rs|php|rb|sql|lua|kt|swift|toml|env|gitignore|rtf)$/i;
const fileUrl = (p) => {
  if (p.startsWith('\\\\')) return 'file:' + p.replace(/\\/g, '/').split('/').map((s, i) => i < 3 ? s : encodeURIComponent(s)).join('/');
  return 'file:///' + p.replace(/\\/g, '/').split('/').map((s, i) => i === 0 ? s : encodeURIComponent(s)).join('/');
};
function knownKind(p) {
  if (!INIT || !p) return null;
  const low = p.toLowerCase();
  for (const [k, v] of Object.entries(INIT.known)) if (v && v.toLowerCase() === low) return k === 'home' ? 'user' : k;
  return null;
}
function label(p) {
  if (!p) return '';
  if (p === 'island:home') return 'Accueil';
  if (p === 'island:pc') return 'Ce PC';
  if (p === 'island:gallery') return 'Galerie';
  if (p === 'island:network') return 'Réseau';
  if (p.startsWith('island:tag:')) { const t = FX_TAGS.find((x) => x[0] === p.slice(11)); return t ? t[1] : 'Étiquette'; }
  if (isMtp(p)) { const s = p.slice(4).split('/'); return s[s.length - 1]; }
  if (/^[a-z]:\\?$/i.test(p)) { const d = drivesCache.find((x) => x.path.toLowerCase() === p.slice(0, 2).toLowerCase() + '\\'); return (d && d.label ? d.label : 'Disque local') + ` (${p.slice(0, 2).toUpperCase()})`; }
  if (isServer(p)) return p.replace(/\\+$/, '').slice(2);
  const k = knownKind(p);
  if (k && k !== 'user') return { desktop: 'Bureau', documents: 'Documents', downloads: 'Téléchargements', pictures: 'Images', music: 'Musique', videos: 'Vidéos' }[k];
  return base(p);
}
function pathIcon(p) {
  p = p || '';
  if (p === 'island:home') return 'home';
  if (p === 'island:pc') return 'pc';
  if (p === 'island:gallery') return 'gallery';
  if (p === 'island:network' || isServer(p)) return 'network';
  if (p.startsWith('island:tag:')) return 'tag';
  if (isMtp(p)) return p.slice(4).includes('/') ? 'folder' : 'phone';
  if (/^[a-z]:\\?$/i.test(p)) return driveIcon(drivesCache.find((d) => d.path.toLowerCase() === p.slice(0, 2).toLowerCase() + '\\'));
  return knownKind(p) || 'folder';
}
function driveIcon(d) {
  if (!d) return 'drive';
  if (d.type === 2) return 'usb';
  if (d.type === 4) return 'netdrive';
  if (d.type === 5) return 'cd';
  if (/^c:/i.test(d.path)) return 'system';
  return 'drive';
}
function toast(text, opts = {}) {
  const t = document.createElement('div');
  t.className = 'toast' + (opts.err ? ' err' : '');
  const s = document.createElement('span'); s.textContent = text; t.appendChild(s);
  if (opts.action) { const b = document.createElement('button'); b.textContent = opts.action; b.onclick = () => { opts.onAction(); t.remove(); }; t.appendChild(b); }
  $('toasts').appendChild(t);
  setTimeout(() => t.remove(), opts.ms || (opts.err ? 7000 : 4000));
}
function showErrors(r, what) {
  if (r && r.errors && r.errors.length) toast(`${what} : ${r.errors.slice(0, 2).join(' · ')}${r.errors.length > 2 ? ` (+${r.errors.length - 2})` : ''}`, { err: true });
  else if (r && r.ok === false && r.error) toast(`${what} : ${r.error}`, { err: true });
}

// ---------- Icônes (chargées seulement quand elles deviennent visibles) ----------
const io = new IntersectionObserver((ents) => {
  for (const e of ents) {
    if (!e.isIntersecting) continue;
    const img = e.target;
    io.unobserve(img);
    Promise.race([fx('icon', { path: img.dataset.p, size: Number(img.dataset.s), dir: img.dataset.d === '1' }), sleep(4000).then(() => '')]).then((url) => {
      if (typeof url === 'string' && url.startsWith('data:image') && url.length > 200) { img.onload = () => img.classList.remove('ld'); img.src = url; return; }
      // Pas d'icône : symbole générique selon le type
      const n = img.dataset.p, k = IMG.test(n) ? 'pictures' : VID.test(n) ? 'videos' : AUD.test(n) ? 'music' : /\.(zip|rar|7z|tar|gz)$/i.test(n) ? 'zip' : 'documents';
      const s = document.createElement('span'); s.className = 'gly'; s.innerHTML = svg(k); img.replaceWith(s);
    });
  }
}, { rootMargin: '200px' });
function iconHtml(it, size) {
  if (it.kind === 'drive') return `<span class="gly">${svg(driveIcon(it.drive))}</span>`;
  if (it.kind === 'computer') return `<span class="gly">${svg('computer')}</span>`;
  if (it.kind === 'share') return `<span class="gly">${svg('share')}</span>`;
  if (it.kind === 'phone') return `<span class="gly">${svg('phone')}</span>`;
  if (it.dir) {
    const k = knownKind(it.path);
    const cls = size <= 24 ? 'sm' : size > 120 ? 'xl' : '';
    return `<i class="folder ${cls}">${k && I[k] ? `<svg viewBox="0 0 24 24">${I[k][1]}</svg>` : ''}</i>`;
  }
  if (isMtp(it.path)) return `<span class="gly">${svg('documents')}</span>`;
  const media = size > 32 && (IMG.test(it.name) || VID.test(it.name) || /\.(pdf|heic|heif)$/i.test(it.name));
  return `<img class="ld ${media ? 'thumb' : ''}" data-p="${esc(it.path)}" data-s="${size}" data-d="0">`;
}
function observeIcons(root) { for (const img of root.querySelectorAll('img[data-p]')) io.observe(img); }

// ---------- Onglets et panneaux ----------
let paneSeq = 0, tabSeq = 0;
function newPane(p) {
  return { id: ++paneSeq, path: null, hist: [], hi: -1, items: [], sel: new Set(), anchor: null, view: localStorage.getItem('fx.view') || 'icons', sort: JSON.parse(localStorage.getItem('fx.sort') || '{"key":"name","dir":1}'), search: null, el: null, scrollTop: {} };
}
function newTab(p, select) {
  const t = { id: ++tabSeq, panes: [newPane()], act: 0, split: false };
  tabs.push(t);
  switchTab(t);
  go(t.panes[0], p || startPath(), { select });
  return t;
}
const startPath = () => INIT && INIT.startAt === 'home' ? 'island:home' : 'island:pc';
const pane = () => curTab.panes[curTab.act];
function switchTab(t) {
  curTab = t;
  renderTabs();
  mountPanes();
  syncChrome();
}
function closeTab(t) {
  const i = tabs.indexOf(t);
  if (i < 0) return;
  tabs.splice(i, 1);
  for (const p of t.panes) fx('watch', { key: p.id, dir: null });
  if (!tabs.length) { fx('win', { do: 'close' }); return; }
  if (curTab === t) switchTab(tabs[Math.min(i, tabs.length - 1)]);
  else renderTabs();
}
function renderTabs() {
  const box = $('tabs');
  box.textContent = '';
  for (const t of tabs) {
    const p = t.panes[t.act];
    const el = document.createElement('div');
    el.className = 'tab' + (t === curTab ? ' on' : '');
    el.title = p.search ? `Recherche « ${p.search.q} »` : (isReal(p.path) ? p.path : label(p.path));
    el.innerHTML = `${svg(p.search ? 'eye' : pathIcon(p.path || ''))}<span></span><button class="x" title="Fermer (Ctrl+W)">✕</button>`;
    el.querySelector('span').textContent = p.search ? `Recherche : ${p.search.q || '…'}` : label(p.path);
    el.addEventListener('mousedown', (e) => { if (e.button === 1) { e.preventDefault(); closeTab(t); } else if (e.button === 0 && !e.target.closest('.x')) switchTab(t); });
    el.querySelector('.x').addEventListener('click', (e) => { e.stopPropagation(); closeTab(t); });
    // Déposer sur un onglet : dans son dossier
    el.addEventListener('dragover', (e) => { e.preventDefault(); el.classList.add('drop'); });
    el.addEventListener('dragleave', () => el.classList.remove('drop'));
    el.addEventListener('drop', (e) => { e.preventDefault(); e.stopPropagation(); el.classList.remove('drop'); dropFiles(e, t.panes[t.act].path); });
    box.appendChild(el);
  }
  document.title = 'Fichiers Island – ' + label(pane().path || '');
}
function mountPanes() {
  const box = $('panes');
  box.textContent = '';
  box.classList.toggle('split', curTab.split);
  curTab.panes.forEach((p, i) => {
    if (!p.el) buildPaneEl(p);
    p.el.classList.toggle('act', i === curTab.act);
    box.appendChild(p.el);
  });
  $('t-split').classList.toggle('on', curTab.split);
}
function setActive(p) {
  const i = curTab.panes.indexOf(p);
  if (i < 0 || i === curTab.act) return;
  curTab.act = i;
  curTab.panes.forEach((x, j) => x.el.classList.toggle('act', j === i));
  syncChrome();
}
function toggleSplit() {
  if (curTab.split) {
    const other = curTab.panes.splice(curTab.act === 0 ? 1 : 0, 1)[0];
    fx('watch', { key: other.id, dir: null });
    curTab.act = 0; curTab.split = false;
  } else {
    const p2 = newPane(); p2.view = pane().view;
    curTab.panes.push(p2); curTab.split = true;
    mountPanes();
    go(p2, pane().path);
  }
  mountPanes(); syncChrome();
}

function buildPaneEl(p) {
  const el = document.createElement('section');
  el.className = 'pane';
  el.innerHTML = '<div class="pane-head"></div><div class="scroll" tabindex="0"><div class="content"></div></div>';
  p.el = el;
  const sc = el.querySelector('.scroll');
  el.addEventListener('mousedown', () => setActive(p), true);
  // Clic : sélection ; double clic : ouvrir
  sc.addEventListener('mousedown', (e) => onPaneMouseDown(p, e));
  sc.addEventListener('dblclick', (e) => { const it = itemOf(p, e.target); if (it) openItem(p, it, e.ctrlKey); });
  sc.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    const it = itemOf(p, e.target);
    if (it && !p.sel.has(it.path)) { p.sel = new Set([it.path]); p.anchor = it.path; paintSel(p); }
    if (!it && p.sel.size) { p.sel.clear(); paintSel(p); }
    contextMenu(p, it, e.clientX, e.clientY);
  });
  // Glisser-déposer
  sc.addEventListener('dragstart', (e) => {
    const it = itemOf(p, e.target);
    e.preventDefault();
    if (!it) return;
    if (!p.sel.has(it.path)) { p.sel = new Set([it.path]); paintSel(p); }
    const paths = [...p.sel].filter(isReal);
    if (paths.length) fx('drag', { paths });
  });
  sc.addEventListener('dragover', (e) => {
    e.preventDefault();
    const it = itemOf(p, e.target);
    for (const x of sc.querySelectorAll('.item.drop')) x.classList.remove('drop');
    sc.classList.remove('drop');
    if (it && (it.dir || it.kind === 'drive')) e.target.closest('.item').classList.add('drop');
    else if (isReal(p.path) || isMtp(p.path)) sc.classList.add('drop');
    e.dataTransfer.dropEffect = e.ctrlKey ? 'copy' : 'move';
  });
  sc.addEventListener('dragleave', (e) => { if (!sc.contains(e.relatedTarget)) { sc.classList.remove('drop'); for (const x of sc.querySelectorAll('.item.drop')) x.classList.remove('drop'); } });
  sc.addEventListener('drop', (e) => {
    e.preventDefault();
    sc.classList.remove('drop');
    for (const x of sc.querySelectorAll('.item.drop')) x.classList.remove('drop');
    const it = itemOf(p, e.target);
    const dest = it && (it.dir || it.kind === 'drive') ? it.path : p.path;
    dropFiles(e, dest);
  });
  sc.addEventListener('scroll', () => { if (p.path) p.scrollTop[p.path] = sc.scrollTop; });
}
const scrollEl = (p) => p.el.querySelector('.scroll');
const contentEl = (p) => p.el.querySelector('.content');
function itemOf(p, target) {
  const el = target.closest && target.closest('[data-i]');
  if (!el || !p.el.contains(el)) return null;
  return p.shown ? p.shown[Number(el.dataset.i)] : null;
}

// ---------- Navigation ----------
async function go(p, target, opts = {}) {
  if (!target) return;
  if (p.search) stopSearch(p, true);
  // Chemin tapé : vérifier qu'il existe (et accepter un fichier = ouvrir son dossier)
  if (opts.typed && !/^island:|^mtp:/.test(target)) {
    if (isServer(target)) { /* liste des partages */ }
    else {
      const r = await fx('exists', { path: target });
      if (!r.ok) { toast(`Introuvable : ${target}`, { err: true }); return; }
      if (!r.dir) { opts.select = r.path; target = parentOf(r.path); } else target = r.path;
    }
  }
  if (!opts.history) {
    p.hist = p.hist.slice(0, p.hi + 1);
    if (p.hist[p.hist.length - 1] !== target) p.hist.push(target);
    p.hi = p.hist.length - 1;
  }
  p.path = target;
  p.sel = new Set(opts.select ? [opts.select] : []);
  p.anchor = opts.select || null;
  await load(p);
  if (opts.select) { const el = p.el.querySelector('.item.sel'); if (el) el.scrollIntoView({ block: 'center' }); }
  else scrollEl(p).scrollTop = p.scrollTop[target] || 0;
  fx('watch', { key: p.id, dir: isReal(target) ? target : null });
  if (curTab && curTab.panes.includes(p)) { renderTabs(); syncChrome(); }
}
function back(p = pane()) { if (p.hi > 0) { p.hi--; go(p, p.hist[p.hi], { history: true }); } }
function fwd(p = pane()) { if (p.hi < p.hist.length - 1) { p.hi++; go(p, p.hist[p.hi], { history: true }); } }
function up(p = pane()) { const par = parentOf(p.path); if (par) go(p, par, { select: isReal(p.path) || isMtp(p.path) || isServer(p.path) ? p.path : null }); }

let drivesCache = [], phonesCache = [];
async function loadDrives() {
  const list = await fx('drives');
  drivesCache = Array.isArray(list) ? list.filter((d) => d.type !== 5 || d.size > 0) : [];
  return drivesCache;
}
async function load(p) {
  const c = contentEl(p);
  const token = (p.loadTok = (p.loadTok || 0) + 1);
  const slow = setTimeout(() => { if (p.loadTok === token) c.innerHTML = '<div class="loading">Chargement…</div>'; }, 180);
  let items = [];
  p.err = null;
  try {
    if (p.path === 'island:home') { p.special = 'home'; p.recent = await fx('recent'); items = []; }
    else if (p.path === 'island:pc') {
      p.special = 'pc';
      const [drives, phones] = await Promise.all([loadDrives(), fx('phones')]);
      phonesCache = Array.isArray(phones) ? phones : [];
      items = [
        ...drives.map((d) => ({ name: label(d.path), path: d.path, dir: true, kind: 'drive', drive: d, size: d.size, free: d.free })),
        ...phonesCache.map((ph) => ({ name: ph.name, path: 'mtp:' + ph.name, dir: true, kind: 'phone' }))
      ];
      p.folders = ['desktop', 'documents', 'downloads', 'pictures', 'music', 'videos'].map((k) => INIT.known[k]).filter(Boolean).map((x) => ({ name: label(x), path: x, dir: true }));
    }
    else if (p.path === 'island:gallery') { p.special = 'gallery'; items = await fx('gallery'); }
    else if (p.path === 'island:network') {
      p.special = null;
      const [comps] = await Promise.all([fx('netview', {}), loadDrives()]);
      items = [
        ...drivesCache.filter((d) => d.type === 4).map((d) => ({ name: `${d.remote || d.label} (${d.path.slice(0, 2)})`, path: d.path, dir: true, kind: 'drive', drive: d })),
        ...(comps || []).map((x) => ({ name: x.name, path: '\\\\' + x.name, dir: true, kind: 'computer' }))
      ];
      if (!items.length) p.err = 'Aucun ordinateur trouvé. Tape \\\\nom-du-serveur dans la barre de chemin.';
    }
    else if (isServer(p.path)) {
      p.special = null;
      const srv = p.path.replace(/\\+$/, '');
      const shares = await fx('netview', { server: srv });
      items = (shares || []).map((s) => ({ name: s.name, path: srv + '\\' + s.name, dir: true, kind: 'share' }));
      if (!items.length) p.err = 'Aucun dossier partagé visible (ou accès refusé).';
    }
    else if (p.path.startsWith('island:tag:')) { p.special = null; items = await fx('tagged', { color: p.path.slice(11) }); }
    else if (isMtp(p.path)) {
      p.special = null;
      const segs = p.path.slice(4).split('/');
      const r = await fx('mtplist', { segs });
      if (!r || !r.ok) p.err = (r && r.error) || 'Téléphone illisible. Déverrouille-le et choisis « Transfert de fichiers ».';
      items = ((r && r.list) || []).map((x) => ({ ...x, path: p.path + '/' + x.name }));
    }
    else {
      p.special = null;
      const r = await fx('list', { dir: p.path, hidden: PREF.hidden });
      if (!r || !r.ok) p.err = (r && r.error) ? friendlyErr(r.error) : 'Dossier illisible';
      else { items = r.items; if (r.dir && r.dir !== p.path) p.path = r.dir; }
    }
  } catch (e) { p.err = e.message; }
  clearTimeout(slow);
  if (p.loadTok !== token) return;
  p.items = items;
  render(p);
}
function friendlyErr(e) {
  if (/EPERM|EACCES/.test(e)) return 'Accès refusé à ce dossier.';
  if (/ENOENT/.test(e)) return 'Ce dossier n\'existe plus.';
  if (/ENOTREADY|EBUSY/.test(e)) return 'Le disque n\'est pas prêt (clé retirée ?).';
  return e;
}
function sorted(p, items) {
  const { key, dir } = p.sort;
  const col = new Intl.Collator('fr', { numeric: true, sensitivity: 'base' });
  return [...items].sort((a, b) => {
    if (a.dir !== b.dir) return a.dir ? -1 : 1;
    let r = 0;
    if (key === 'mtime') r = (a.mtime || 0) - (b.mtime || 0);
    else if (key === 'size') r = (a.size || 0) - (b.size || 0);
    else if (key === 'type') r = col.compare(typeName(a), typeName(b));
    if (!r) r = col.compare(a.name, b.name);
    return r * dir;
  });
}

// ---------- Affichage ----------
function render(p) {
  const c = contentEl(p);
  c.textContent = '';
  p.el.querySelector('.pane-head').innerHTML = `${svg(pathIcon(p.path || ''))}<span></span>`;
  p.el.querySelector('.pane-head span').textContent = p.search ? `Recherche « ${p.search.q} » dans ${label(p.path)}` : (isReal(p.path) ? p.path : label(p.path));
  if (p.special === 'home' && !p.search) return renderHome(p, c);
  if (p.special === 'pc' && !p.search) return renderPc(p, c);
  if (p.err) { c.innerHTML = `<div class="empty">${svg('info')}<span></span></div>`; c.querySelector('.empty span').textContent = p.err; p.shown = []; updateStatus(); return; }
  const list = sorted(p, p.items);
  p.shown = list;
  if (!list.length) {
    c.innerHTML = `<div class="empty">${svg(p.search ? 'eye' : 'folder')}<span>${p.search ? (p.search.done ? 'Aucun résultat' : 'Recherche…') : 'Ce dossier est vide'}</span></div>`;
    updateStatus(); return;
  }
  const view = p.special === 'gallery' ? 'gallery' : p.view;
  const withLoc = !!p.search || p.path.startsWith('island:tag:');
  if (view === 'details') {
    const box = document.createElement('div');
    box.className = 'details' + (withLoc ? ' withloc' : '');
    const cols = [['name', 'Nom'], ...(withLoc ? [['loc', 'Emplacement']] : []), ['mtime', 'Modifié le'], ['type', 'Type'], ['size', 'Taille']];
    const head = document.createElement('div');
    head.className = 'head';
    for (const [k, t] of cols) {
      const s = document.createElement('span');
      s.textContent = t + (p.sort.key === k ? (p.sort.dir > 0 ? ' ▴' : ' ▾') : '');
      if (p.sort.key === k) s.classList.add('on');
      if (k === 'size') s.classList.add('r');
      if (k !== 'loc') s.addEventListener('click', () => setSort(p, k));
      head.appendChild(s);
    }
    box.appendChild(head);
    box.insertAdjacentHTML('beforeend', list.map((it, i) => `<div class="item${p.sel.has(it.path) ? ' sel' : ''}${isCut(it) ? ' cut' : ''}" data-i="${i}" draggable="true">
      <span class="name"><span class="ic">${iconHtml(it, 20)}</span><span class="nm">${esc(dispName(it))}</span>${tagDot(it)}</span>
      ${withLoc ? `<span title="${esc(it.parent || '')}">${esc(it.parent || '')}</span>` : ''}
      <span>${fmtDate(it.mtime)}</span><span>${esc(typeName(it))}</span><span class="r">${it.dir ? '' : fmtSize(it.size)}</span></div>`).join(''));
    c.appendChild(box);
  } else if (view === 'list') {
    const box = document.createElement('div');
    box.className = 'list';
    box.innerHTML = list.map((it, i) => `<div class="item${p.sel.has(it.path) ? ' sel' : ''}${isCut(it) ? ' cut' : ''}" data-i="${i}" draggable="true" title="${esc(it.name)}"><span class="ic">${iconHtml(it, 20)}</span><span class="nm">${esc(dispName(it))}</span>${tagDot(it)}</div>`).join('');
    c.appendChild(box);
  } else {
    const big = view === 'gallery';
    const box = document.createElement('div');
    box.className = 'grid' + (big ? ' big' : '');
    box.innerHTML = list.map((it, i) => `<div class="item${p.sel.has(it.path) ? ' sel' : ''}${isCut(it) ? ' cut' : ''}" data-i="${i}" draggable="true" title="${esc(it.name)}${it.parent && withLoc ? '\n' + esc(it.parent) : ''}">
      <span class="ic">${iconHtml(it, big ? 256 : 96)}</span><span class="nm">${esc(dispName(it))}</span>${withLoc ? `<span class="sub">${esc(label(it.parent || ''))}</span>` : ''}${tagDot(it)}</div>`).join('');
    c.appendChild(box);
  }
  observeIcons(c);
  updateStatus();
}
const dispName = (it) => (!PREF.ext && !it.dir && extOf(it.name) && it.name.lastIndexOf('.') > 0) ? it.name.slice(0, it.name.lastIndexOf('.')) : it.name;
const tagDot = (it) => INIT.tags[it.path] ? `<i class="tagdot" style="background:${INIT.tags[it.path]}"></i>` : '';
const isCut = (it) => clip && clip.cut && clip.paths.includes(it.path);

function renderPc(p, c) {
  const drives = p.items;
  p.shown = [...drives, ...p.folders];
  let h = `<div class="sec">Disques et appareils</div><div class="drives">`;
  drives.forEach((it, i) => {
    const d = it.drive;
    let line = '', bar = '';
    if (d && d.size) {
      const used = 1 - d.free / d.size;
      bar = `<div class="bar"><i class="${used > .95 ? 'crit' : used > .88 ? 'full' : ''}" style="width:${Math.round(used * 100)}%"></i></div>`;
      line = `${fmtSize(d.free)} libres sur ${fmtSize(d.size)}`;
    } else if (it.kind === 'phone') line = 'Téléphone (USB)';
    else if (d && d.type === 4) line = 'Lecteur réseau';
    h += `<div class="drv item${p.sel.has(it.path) ? ' sel' : ''}" data-i="${i}"><span class="gly">${svg(it.kind === 'phone' ? 'phone' : driveIcon(d))}</span><div><b>${esc(it.name)}</b>${bar}<small>${esc(line)}</small></div></div>`;
  });
  h += `</div><div class="sec">Dossiers</div><div class="grid">`;
  p.folders.forEach((it, j) => { h += `<div class="item${p.sel.has(it.path) ? ' sel' : ''}" data-i="${drives.length + j}" draggable="true"><span class="ic">${iconHtml(it, 96)}</span><span class="nm">${esc(it.name)}</span>${tagDot(it)}</div>`; });
  h += '</div>';
  c.innerHTML = h;
  updateStatus();
}
function renderHome(p, c) {
  const pins = INIT.pins.map((x) => ({ name: label(x), path: x, dir: true }));
  const rec = p.recent || [];
  p.shown = [...pins, ...rec];
  let h = `<div class="sec">${svg('pin')}Épinglés <small>clic droit sur un dossier → Épingler</small></div><div class="grid">`;
  pins.forEach((it, i) => { h += `<div class="item${p.sel.has(it.path) ? ' sel' : ''}" data-i="${i}" draggable="true" title="${esc(it.path)}"><span class="ic">${iconHtml(it, 96)}</span><span class="nm">${esc(it.name)}</span>${tagDot(it)}</div>`; });
  h += `</div><div class="sec" style="margin-top:20px">${svg('recent')}Fichiers récents</div>`;
  if (!rec.length) h += '<div class="empty" style="padding:20px">Rien pour le moment</div>';
  else {
    h += '<div class="recent">';
    rec.forEach((it, j) => { h += `<div class="item${p.sel.has(it.path) ? ' sel' : ''}" data-i="${pins.length + j}" draggable="true"><span class="name"><span class="ic">${iconHtml(it, 20)}</span><span class="nm">${esc(it.name)}</span></span><span>${esc(it.parent)}</span><span>${fmtDate(it.used || it.mtime)}</span></div>`; });
    h += '</div>';
  }
  c.innerHTML = h;
  observeIcons(c);
  updateStatus();
}
function setSort(p, key) {
  if (p.sort.key === key) p.sort.dir *= -1; else p.sort = { key, dir: key === 'name' || key === 'type' ? 1 : -1 };
  localStorage.setItem('fx.sort', JSON.stringify(p.sort));
  render(p);
}
function setView(v) {
  pane().view = v;
  localStorage.setItem('fx.view', v);
  render(pane());
  syncChrome();
}
function paintSel(p) {
  const shown = p.shown || [];
  for (const el of p.el.querySelectorAll('[data-i]')) { const it = shown[Number(el.dataset.i)]; el.classList.toggle('sel', !!it && p.sel.has(it.path)); }
  updateStatus();
  renderInfo();
}

// ---------- Sélection à la souris (clic, Ctrl, Maj, rectangle) ----------
function onPaneMouseDown(p, e) {
  if (e.button === 3) { back(p); return; }
  if (e.button === 4) { fwd(p); return; }
  if (e.target.closest('.rename') || e.target.closest('.head')) return;
  const it = itemOf(p, e.target);
  const shown = p.shown || [];
  if (it) {
    if (e.button === 2) return;
    if (e.shiftKey && p.anchor) {
      const a = shown.findIndex((x) => x.path === p.anchor), b = shown.indexOf(it);
      if (!e.ctrlKey) p.sel.clear();
      for (let i = Math.min(a, b); i <= Math.max(a, b); i++) if (shown[i]) p.sel.add(shown[i].path);
    } else if (e.ctrlKey) {
      if (p.sel.has(it.path)) p.sel.delete(it.path); else p.sel.add(it.path);
      p.anchor = it.path;
    } else if (!p.sel.has(it.path)) { p.sel = new Set([it.path]); p.anchor = it.path; }
    else { p.pendingSingle = it.path; }   // clic sur un élément déjà sélectionné : on attend (glisser ?)
    paintSel(p);
    const upH = () => { if (p.pendingSingle === it.path) { p.sel = new Set([it.path]); p.anchor = it.path; paintSel(p); } p.pendingSingle = null; window.removeEventListener('mouseup', upH); };
    window.addEventListener('mouseup', upH);
    return;
  }
  if (e.button !== 0) return;
  // Rectangle de sélection
  const sc = scrollEl(p);
  if (e.offsetX > sc.clientWidth) return;   // barre de défilement
  const r0 = sc.getBoundingClientRect();
  const sx = e.clientX - r0.left + sc.scrollLeft, sy = e.clientY - r0.top + sc.scrollTop;
  const before = e.ctrlKey ? new Set(p.sel) : new Set();
  if (!e.ctrlKey) { p.sel.clear(); paintSel(p); }
  const band = document.createElement('div');
  band.className = 'band';
  let moved = false;
  const els = [...p.el.querySelectorAll('[data-i]')];
  const move = (ev) => {
    const x = ev.clientX - r0.left + sc.scrollLeft, y = ev.clientY - r0.top + sc.scrollTop;
    if (!moved && Math.hypot(x - sx, y - sy) < 4) return;
    if (!moved) { moved = true; sc.appendChild(band); }
    const L = Math.min(x, sx), T = Math.min(y, sy), W = Math.abs(x - sx), H = Math.abs(y - sy);
    Object.assign(band.style, { left: L + 'px', top: T + 'px', width: W + 'px', height: H + 'px' });
    const sel = new Set(before);
    for (const el of els) {
      const b = el.getBoundingClientRect();
      const bx = b.left - r0.left + sc.scrollLeft, by = b.top - r0.top + sc.scrollTop;
      if (bx < L + W && bx + b.width > L && by < T + H && by + b.height > T) { const it = shown[Number(el.dataset.i)]; if (it) sel.add(it.path); }
    }
    p.sel = sel;
    for (const el of els) { const it = shown[Number(el.dataset.i)]; el.classList.toggle('sel', !!it && sel.has(it.path)); }
    // défilement automatique près des bords
    if (ev.clientY > r0.bottom - 20) sc.scrollTop += 12; else if (ev.clientY < r0.top + 20) sc.scrollTop -= 12;
  };
  const upE = () => { window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', upE); band.remove(); updateStatus(); renderInfo(); };
  window.addEventListener('mousemove', move);
  window.addEventListener('mouseup', upE);
}
function selItems(p = pane()) { return (p.shown || []).filter((x) => p.sel.has(x.path)); }

// ---------- Ouvrir ----------
async function openItem(p, it, newTabToo) {
  if (it.dir || it.kind) {
    if (newTabToo) newTab(it.path);
    else go(p, it.path);
    return;
  }
  if (isMtp(it.path)) { toast('Copie le fichier sur le PC pour l\'ouvrir (glisse-le ou Copier / Coller).'); return; }
  if (ARCH.test(it.name) && isReal(it.path)) { askExtract(it); return; }
  if (AUD.test(it.name) && isReal(it.path)) { playMusic(p, it); return; }
  const r = await fx('open', { path: it.path });
  if (r && !r.ok) toast(`Impossible d'ouvrir : ${r.error}`, { err: true });
}

// ---------- Musique : Lecteur Island ----------
// Plusieurs musiques sélectionnées = cette liste ; sinon toutes les musiques du dossier, à partir de celle-ci
function playMusic(p, it) {
  const sel = selItems(p).filter((x) => AUD.test(x.name) && isReal(x.path));
  const list = sel.length > 1 && sel.some((x) => x.path === it.path) ? sel : (p.shown || []).filter((x) => AUD.test(x.name) && isReal(x.path));
  const index = Math.max(0, list.findIndex((x) => x.path === it.path));
  fx('player', { list: list.map((x) => x.path), index });
}

// ---------- Archives (ZIP, RAR, 7z…) ----------
const ARCH = /\.(zip|rar|7z|tar|gz|tgz|bz2|xz)$/i;
async function askExtract(it) {
  const name = it.name.replace(ARCH, '').replace(/\.tar$/i, '');
  const ch = await choose(`Extraire « ${it.name} » ?`, `Le contenu sera placé dans un nouveau dossier « ${name} », ouvert juste après.`,
    [['folder', 'Extraire et ouvrir'], ['here', 'Extraire ici'], ['win', 'Ouvrir avec Windows'], ['no', 'Annuler']]);
  if (ch === 'folder') {
    const r = await fx('unzip', { path: it.path, here: false });
    showErrors(r, 'Extraction');
    if (r && r.ok) { pushUndo(r.undo); go(pane(), r.path); }
  } else if (ch === 'here') doUnzip(it, true);
  else if (ch === 'win') fx('open', { path: it.path });
}
function extractSelected() {
  const it = selItems().find((x) => ARCH.test(x.name) && isReal(x.path));
  if (it) askExtract(it);
}

// ---------- Actions sur les fichiers ----------
const canWrite = (p) => isReal(p.path) || isMtp(p.path);
function pushUndo(u, text) {
  if (!u || !u.items || !u.items.length) return;
  undoStack.push(u);
  if (undoStack.length > 30) undoStack.shift();
  $('a-undo').disabled = false;
  if (text) toast(text, { action: 'Annuler', onAction: doUndo });
}
async function doUndo() {
  const u = undoStack.pop();
  $('a-undo').disabled = !undoStack.length;
  if (!u) { toast('Rien à annuler'); return; }
  const r = await fx('undo', { undo: u });
  if (r && r.ok) toast('Annulé'); else showErrors(r, 'Annulation');
  refreshAll();
}
async function doCopy(cut) {
  const p = pane();
  const items = selItems(p).filter((it) => !it.kind || it.kind === 'mtp');
  if (!items.length) return;
  if (isMtp(p.path)) { clip = { paths: items.map((i) => i.path), cut: false, mtp: { segs: p.path.slice(4).split('/'), names: items.map((i) => i.name) } }; toast(`${items.length} élément(s) du téléphone prêts à coller sur le PC`); return; }
  clip = { paths: items.map((i) => i.path), cut: !!cut, t: Date.now() };
  fx('clipSet', { paths: clip.paths, cut: !!cut });
  refreshCutMarks();
}
function refreshCutMarks() { for (const t of tabs) for (const p of t.panes) if (p.el) for (const el of p.el.querySelectorAll('[data-i]')) { const it = (p.shown || [])[Number(el.dataset.i)]; el.classList.toggle('cut', !!it && isCut(it)); } }
async function doPaste(destOverride) {
  const p = pane();
  const dest = destOverride || p.path;
  if (!isReal(dest) && !isMtp(dest)) { toast('Ouvre d\'abord un dossier pour coller.'); return; }
  // Presse-papiers de Windows (copie faite dans l'Explorateur…) ou le nôtre
  let src = clip;
  const win = await fx('clipGet');
  if (win && win.paths && win.paths.length && (!clip || clip.mtp || win.paths.join('|') !== clip.paths.join('|'))) src = { paths: win.paths, cut: win.cut };
  if (!src || !src.paths || !src.paths.length) { toast('Rien à coller'); return; }
  if (src.mtp) {
    if (!isReal(dest)) { toast('Colle les fichiers du téléphone dans un dossier du PC.'); return; }
    await fx('mtpget', { segs: src.mtp.segs, names: src.mtp.names, dest });
    refreshAll(); return;
  }
  if (isMtp(dest)) { await fx('mtpput', { segs: dest.slice(4).split('/'), paths: src.paths }); refreshAll(); return; }
  await transfer(src.cut ? 'move' : 'copy', src.paths, dest);
  if (src.cut) { clip = null; fx('clipSet', { paths: [], cut: false }); }
}
async function transfer(kind, items, dest) {
  items = items.filter((x) => isReal(x));
  if (!items.length) return;
  let policy = 'keep';
  const conf = await fx('conflicts', { items, dest });
  if (conf && conf.length) {
    const ch = await choose(`${conf.length} élément(s) existent déjà`, `Dans « ${label(dest)} » : ${conf.slice(0, 4).join(', ')}${conf.length > 4 ? '…' : ''}`, [['replace', 'Remplacer'], ['keep', 'Garder les deux'], ['skip', 'Ignorer'], ['cancel', 'Annuler']]);
    if (!ch || ch === 'cancel') return;
    policy = ch;
  }
  const r = await fx(kind, { items, dest, policy });
  showErrors(r, kind === 'move' ? 'Déplacement' : 'Copie');
  pushUndo(r && r.undo, null);
  refreshAll();
}
async function dropFiles(e, dest) {
  if (!dest) return;
  const files = [...(e.dataTransfer.files || [])];
  const paths = files.map((f) => api.pathForFile(f)).filter(Boolean);
  if (!paths.length) return;
  if (isMtp(dest)) { await fx('mtpput', { segs: dest.slice(4).split('/'), paths }); refreshAll(); return; }
  if (!isReal(dest)) { toast('Dépose dans un dossier.'); return; }
  if (paths.every((x) => (parentOf(x) || '').toLowerCase() === dest.toLowerCase()) && !e.ctrlKey) return;
  const kind = e.ctrlKey ? 'copy' : e.shiftKey ? 'move' : (driveOf(paths[0]) === driveOf(dest) ? 'move' : 'copy');
  await transfer(kind, paths, dest);
}
async function doDelete(permanent) {
  const p = pane();
  const items = selItems(p).filter((it) => isReal(it.path) && !it.kind);
  if (!items.length) return;
  if (permanent) {
    const ok = await choose('Supprimer définitivement ?', `${items.length === 1 ? `« ${items[0].name} »` : `${items.length} éléments`} ne pourront pas être récupérés.`, [['yes', 'Supprimer'], ['no', 'Annuler']]);
    if (ok !== 'yes') return;
    const r = await fx('delete', { items: items.map((i) => i.path) });
    showErrors(r, 'Suppression');
  } else {
    const r = await fx('trash', { items: items.map((i) => i.path) });
    showErrors(r, 'Corbeille');
    pushUndo(r && r.undo, `${items.length === 1 ? `« ${items[0].name} »` : `${items.length} éléments`} dans la corbeille`);
  }
  refreshAll();
}
function startRename(p = pane()) {
  const items = selItems(p);
  if (items.length > 1) return batchRename(items);
  const it = items[0];
  if (!it || it.kind || !isReal(it.path)) return;
  const el = p.el.querySelector(`[data-i="${p.shown.indexOf(it)}"] .nm`);
  if (!el) return;
  const inp = document.createElement('input');
  inp.className = 'rename';
  inp.value = it.name;
  inp.spellcheck = false;
  el.replaceWith(inp);
  inp.focus();
  const dot = it.dir ? -1 : it.name.lastIndexOf('.');
  inp.setSelectionRange(0, dot > 0 ? dot : it.name.length);
  let done = false;
  const finish = async (ok) => {
    if (done) return; done = true;
    const v = inp.value.trim();
    if (ok && v && v !== it.name) {
      const r = await fx('rename', { path: it.path, name: v });
      if (r && r.ok) { pushUndo(r.undo); p.sel = new Set([r.path]); p.anchor = r.path; }
      else showErrors(r, 'Renommer');
    }
    await load(p);
  };
  inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') finish(true); else if (e.key === 'Escape') finish(false); });
  inp.addEventListener('blur', () => finish(true));
  inp.addEventListener('mousedown', (e) => e.stopPropagation());
  inp.addEventListener('dblclick', (e) => e.stopPropagation());
}
async function newItem(file) {
  const p = pane();
  if (!isReal(p.path)) { toast('Ouvre d\'abord un dossier.'); return; }
  const r = await fx('mkdir', { dir: p.path, name: file ? 'Nouveau document texte.txt' : 'Nouveau dossier', file });
  if (!r || !r.ok) { showErrors(r, 'Création'); return; }
  pushUndo(r.undo);
  p.sel = new Set([r.path]); p.anchor = r.path;
  await load(p);
  const el = p.el.querySelector('.item.sel'); if (el) el.scrollIntoView({ block: 'nearest' });
  startRename(p);
}
async function doZip() {
  const items = selItems().filter((x) => isReal(x.path) && !x.kind);
  if (!items.length) return;
  const r = await fx('zip', { items: items.map((i) => i.path) });
  showErrors(r, 'Compression');
  if (r && r.ok) { pushUndo(r.undo); pane().sel = new Set([r.path]); }
  refreshAll();
}
async function doUnzip(it, here) {
  const r = await fx('unzip', { path: it.path, here });
  showErrors(r, 'Extraction');
  if (r && r.ok) { pushUndo(r.undo); if (!here) pane().sel = new Set([r.path]); }
  refreshAll();
}
function setTag(paths, color) { fx('tag', { paths, color }); }
function togglePin(pth) {
  const pins = [...INIT.pins];
  const i = pins.findIndex((x) => x.toLowerCase() === pth.toLowerCase());
  if (i >= 0) pins.splice(i, 1); else pins.push(pth);
  fx('pins', { pins });
}
function refreshAll() { for (const t of tabs) for (const p of t.panes) if (p.path && !p.search && t === curTab) load(p); }

// ---------- Menus ----------
let menuClose = null;
function menu(items, x, y) {
  const m = $('menu');
  m.textContent = '';
  const build = (box, list) => {
    for (const it of list) {
      if (!it) continue;
      if (it === '-') { box.appendChild(document.createElement('hr')); continue; }
      if (it.colors) {
        const row = document.createElement('div'); row.className = 'row';
        const none = document.createElement('i'); none.className = 'none'; none.title = 'Aucune'; none.onclick = () => { hideMenu(); it.colors(null); }; row.appendChild(none);
        for (const [c, n] of FX_TAGS) { const d = document.createElement('i'); d.style.background = c; d.title = n; if (it.current === c) d.classList.add('on'); d.onclick = () => { hideMenu(); it.colors(c); }; row.appendChild(d); }
        box.appendChild(row); continue;
      }
      const el = document.createElement('div');
      el.className = 'mi' + (it.disabled ? ' dis' : '');
      el.innerHTML = `${it.check !== undefined ? `<span class="ck">${it.check ? svg('check') : ''}</span>` : it.dot ? `<span class="dot" style="background:${it.dot}"></span>` : it.icon ? svg(it.icon) : '<span class="ck"></span>'}<span></span>${it.key ? `<span class="k">${esc(it.key)}</span>` : ''}${it.sub ? `<span class="k">${svg('arrow')}</span>` : ''}`;
      el.querySelector('span:nth-of-type(' + (it.check !== undefined || it.dot || !it.icon ? 2 : 1) + ')').textContent = it.label;
      if (it.sub) {
        el.addEventListener('mouseenter', () => {
          for (const o of m.querySelectorAll('.menu.sub')) o.remove();
          for (const o of box.querySelectorAll('.mi.open')) o.classList.remove('open');
          el.classList.add('open');
          const s = document.createElement('div'); s.className = 'menu sub';
          build(s, it.sub);
          m.appendChild(s);
          const r = el.getBoundingClientRect();
          s.style.left = (r.right + 2) + 'px'; s.style.top = (r.top - 5) + 'px';
          const sr = s.getBoundingClientRect();
          if (sr.right > innerWidth) s.style.left = (r.left - sr.width - 2) + 'px';
          if (sr.bottom > innerHeight) s.style.top = Math.max(4, innerHeight - sr.height - 4) + 'px';
        });
      } else {
        el.addEventListener('mouseenter', () => { if (box === m) { for (const o of m.querySelectorAll('.menu.sub')) o.remove(); for (const o of box.querySelectorAll('.mi.open')) o.classList.remove('open'); } });
        el.addEventListener('click', () => { hideMenu(); it.do && it.do(); });
      }
      box.appendChild(el);
    }
  };
  build(m, items);
  m.hidden = false;
  m.style.left = '0px'; m.style.top = '0px';
  const r = m.getBoundingClientRect();
  m.style.left = Math.min(x, innerWidth - r.width - 6) + 'px';
  m.style.top = Math.min(y, innerHeight - r.height - 6) + 'px';
  setTimeout(() => {
    menuClose = (e) => { if (!m.contains(e.target)) hideMenu(); };
    window.addEventListener('mousedown', menuClose, true);
  });
}
function hideMenu() {
  $('menu').hidden = true;
  $('menu').textContent = '';
  if (menuClose) { window.removeEventListener('mousedown', menuClose, true); menuClose = null; }
}
const sortMenu = (p) => [['name', 'Nom'], ['mtime', 'Date de modification'], ['type', 'Type'], ['size', 'Taille']].map(([k, l]) => ({ label: l, check: p.sort.key === k, do: () => setSort(p, k) }))
  .concat(['-', { label: 'Croissant', check: p.sort.dir > 0, do: () => { p.sort.dir = 1; render(p); } }, { label: 'Décroissant', check: p.sort.dir < 0, do: () => { p.sort.dir = -1; render(p); } }]);
const viewMenu = () => [
  { label: 'Grandes icônes', check: pane().view === 'icons', do: () => setView('icons'), key: 'Ctrl+1' },
  { label: 'Liste', check: pane().view === 'list', do: () => setView('list'), key: 'Ctrl+2' },
  { label: 'Détails', check: pane().view === 'details', do: () => setView('details'), key: 'Ctrl+3' },
  '-',
  { label: 'Fichiers cachés', check: PREF.hidden, do: () => fx('settings', { key: 'files.hidden', value: !PREF.hidden }) },
  { label: 'Extensions (.pdf, .docx…)', check: PREF.ext, do: () => fx('settings', { key: 'files.ext', value: !PREF.ext }) },
  { label: 'Panneau d\'aperçu', check: showInfo, do: toggleInfo },
  { label: 'Double panneau', check: curTab.split, do: toggleSplit, key: 'F6' }
];
const newMenu = () => [
  { label: 'Dossier', icon: 'newfolder', do: () => newItem(false), key: 'Ctrl+Maj+N' },
  { label: 'Document texte', icon: 'newfile', do: () => newItem(true) }
];
function contextMenu(p, it, x, y) {
  const sel = selItems(p);
  const real = isReal(p.path);
  if (!it) {
    menu([
      { label: 'Affichage', icon: 'window', sub: viewMenu() },
      { label: 'Trier par', icon: 'multi', sub: sortMenu(p) },
      { label: 'Actualiser', icon: 'refresh', do: () => load(p), key: 'F5' },
      '-',
      { label: 'Coller', icon: 'paste', do: () => doPaste(), key: 'Ctrl+V', disabled: !canWrite(p) },
      { label: 'Annuler', icon: 'restore', do: doUndo, key: 'Ctrl+Z', disabled: !undoStack.length },
      { label: 'Nouveau', icon: 'plus', sub: newMenu(), disabled: !real },
      '-',
      real && { label: 'Ouvrir un terminal ici', icon: 'term', do: () => fx('terminal', { dir: p.path }) },
      real && { label: 'Copier le chemin', icon: 'link', do: () => fx('copyPath', { paths: [p.path] }) },
      real && { label: 'Analyser l\'espace', icon: 'chart', do: () => analyze(p.path) },
      real && { label: INIT.pins.some((x) => x.toLowerCase() === p.path.toLowerCase()) ? 'Désépingler ce dossier' : 'Épingler ce dossier', icon: 'pin', do: () => togglePin(p.path) },
      real && '-',
      real && { label: 'Propriétés', icon: 'info', do: () => fx('props', { path: p.path }) }
    ], x, y);
    return;
  }
  const one = sel.length === 1 ? sel[0] : null;
  const files = sel.filter((s) => isReal(s.path) && !s.kind);
  const archive = one && /\.(zip|rar|7z|tar|gz|tgz|bz2|xz)$/i.test(one.name);
  const items = [];
  if (it.kind === 'drive' || it.kind === 'phone' || it.kind === 'computer' || it.kind === 'share') {
    items.push({ label: 'Ouvrir', icon: 'open', do: () => openItem(p, it) }, { label: 'Ouvrir dans un nouvel onglet', icon: 'tab', do: () => newTab(it.path) });
    if (it.kind === 'drive') items.push('-', { label: 'Analyser l\'espace', icon: 'chart', do: () => analyze(it.path) }, { label: 'Propriétés', icon: 'info', do: () => fx('props', { path: it.path }) });
    menu(items, x, y); return;
  }
  items.push({ label: 'Ouvrir', icon: 'open', do: () => sel.forEach((s) => openItem(p, s)), key: 'Entrée' });
  if (one && one.dir) items.push({ label: 'Ouvrir dans un nouvel onglet', icon: 'tab', do: () => newTab(one.path) }, { label: 'Ouvrir dans une nouvelle fenêtre', icon: 'window', do: () => fx('win', { do: 'new', path: one.path }) });
  if (one && !one.dir && isReal(one.path)) items.push({ label: 'Ouvrir avec…', icon: 'open', do: () => fx('openWith', { path: one.path }) }, { label: 'Aperçu rapide', icon: 'eye', do: () => quickLook(p), key: 'Espace' });
  const songs = sel.filter((x) => AUD.test(x.name) && isReal(x.path));
  if (songs.length) items.push({ label: songs.length > 1 ? `Lire ces ${songs.length} musiques` : 'Lire dans le Lecteur Island', icon: 'music', do: () => playMusic(p, songs[0]) },
    { label: 'Lire ensuite', icon: 'music', do: () => { fx('player', { list: songs.map((x) => x.path), next: true }); toast(songs.length > 1 ? 'Seront lues juste après' : 'Sera lue juste après'); } },
    { label: 'Ajouter à la file du Lecteur', icon: 'plus', do: () => { fx('player', { list: songs.map((x) => x.path), add: true }); toast('Ajouté à la file du Lecteur'); } });
  if (!files.length) { menu(items.concat(['-', { label: 'Copier', icon: 'copy', do: () => doCopy(false), key: 'Ctrl+C' }]), x, y); return; }
  items.push('-',
    { label: 'Couper', icon: 'cut', do: () => doCopy(true), key: 'Ctrl+X' },
    { label: 'Copier', icon: 'copy', do: () => doCopy(false), key: 'Ctrl+C' },
    one && one.dir ? { label: 'Coller dans ce dossier', icon: 'paste', do: () => doPaste(one.path) } : null,
    { label: files.length > 1 ? 'Renommer en lot…' : 'Renommer', icon: files.length > 1 ? 'multi' : 'rename', do: () => startRename(p), key: 'F2' },
    { label: 'Supprimer', icon: 'trash', do: () => doDelete(false), key: 'Suppr' },
    '-',
    { label: 'Compresser en ZIP', icon: 'zip', do: doZip },
    archive ? { label: 'Extraire ici', icon: 'unzip', do: () => doUnzip(one, true) } : null,
    archive ? { label: `Extraire dans « ${one.name.replace(/\.[^.]+$/, '')} »`, icon: 'unzip', do: () => doUnzip(one, false) } : null,
    '-',
    { label: 'Étiquette', icon: 'tag', sub: [{ colors: (c) => setTag(files.map((f) => f.path), c), current: INIT.tags[files[0].path] }] },
    one && one.dir ? { label: INIT.pins.some((x) => x.toLowerCase() === one.path.toLowerCase()) ? 'Désépingler' : 'Épingler', icon: 'pin', do: () => togglePin(one.path) } : null,
    { label: 'Ajouter à l\'étagère Island', icon: 'shelf', do: () => { fx('shelf', { paths: files.map((f) => f.path) }); toast('Ajouté à l\'étagère'); } },
    { label: 'Copier le chemin', icon: 'link', do: () => fx('copyPath', { paths: files.map((f) => f.path) }), key: 'Ctrl+Maj+C' },
    one && one.dir ? { label: 'Ouvrir un terminal ici', icon: 'term', do: () => fx('terminal', { dir: one.path }) } : null,
    one && one.dir ? { label: 'Analyser l\'espace', icon: 'chart', do: () => analyze(one.path) } : null,
    '-',
    { label: 'Propriétés', icon: 'info', do: () => fx('props', { path: files[0].path }), key: 'Alt+Entrée' });
  menu(items, x, y);
}

// ---------- Fenêtres de dialogue ----------
function modal(html, wide) {
  const box = $('modal-box');
  box.className = 'modal-box' + (wide ? ' wide' : '');
  box.innerHTML = html;
  $('modal').hidden = false;
  return box;
}
function closeModal() { $('modal').hidden = true; $('modal-box').innerHTML = ''; }
$('modal').addEventListener('mousedown', (e) => { if (e.target === $('modal')) closeModal(); });
function choose(title, text, buttons) {
  return new Promise((resolve) => {
    const box = modal(`<h4></h4><p></p><div class="acts"></div>`);
    box.querySelector('h4').textContent = title;
    box.querySelector('p').textContent = text;
    buttons.forEach(([v, l], i) => {
      const b = document.createElement('button'); b.className = 'btn' + (i === 0 ? ' pri' : ''); b.textContent = l;
      b.onclick = () => { closeModal(); resolve(v); };
      box.querySelector('.acts').appendChild(b);
    });
    const esc = (e) => { if (e.key === 'Escape') { closeModal(); resolve(null); window.removeEventListener('keydown', esc, true); } };
    window.addEventListener('keydown', esc, true);
    box.querySelector('.btn').focus();
  });
}
// Renommer plusieurs fichiers d'un coup
function batchRename(items) {
  items = items.filter((x) => isReal(x.path) && !x.kind);
  if (!items.length) return;
  const box = modal(`<h4>Renommer ${items.length} éléments</h4>
    <div class="seg"><button data-m="num" class="on">Numéroter</button><button data-m="rep">Remplacer</button><button data-m="add">Ajouter</button></div>
    <div id="br-num"><div class="row2"><div><span class="lbl">Nouveau nom</span><input class="fld" id="br-base" value="${esc(items[0].name.replace(/\.[^.]+$/, '').replace(/[\s_-]*\d+$/, '') || 'Fichier')}"></div>
      <div style="flex:.5"><span class="lbl">Premier n°</span><input class="fld" id="br-start" type="number" value="1" min="0"></div><div style="flex:.5"><span class="lbl">Chiffres</span><input class="fld" id="br-pad" type="number" value="2" min="1" max="6"></div></div></div>
    <div id="br-rep" hidden><div class="row2"><div><span class="lbl">Chercher</span><input class="fld" id="br-find"></div><div><span class="lbl">Remplacer par</span><input class="fld" id="br-with"></div></div></div>
    <div id="br-add" hidden><div class="row2"><div><span class="lbl">Au début</span><input class="fld" id="br-pre"></div><div><span class="lbl">À la fin (avant l'extension)</span><input class="fld" id="br-suf"></div></div></div>
    <span class="lbl">Aperçu</span><div class="prev" id="br-prev"></div>
    <div class="acts"><button class="btn" id="br-no">Annuler</button><button class="btn pri" id="br-ok">Renommer</button></div>`, true);
  let mode = 'num';
  const v = (id) => box.querySelector('#' + id).value;
  const compute = () => items.map((it, i) => {
    const dot = it.dir ? -1 : it.name.lastIndexOf('.');
    const stem = dot > 0 ? it.name.slice(0, dot) : it.name, ext = dot > 0 ? it.name.slice(dot) : '';
    let n = it.name;
    if (mode === 'num') n = `${v('br-base')}_${String(Number(v('br-start') || 0) + i).padStart(Number(v('br-pad') || 1), '0')}${ext}`;
    else if (mode === 'rep' && v('br-find')) n = stem.split(v('br-find')).join(v('br-with')) + ext;
    else if (mode === 'add') n = v('br-pre') + stem + v('br-suf') + ext;
    return { from: it.path, old: it.name, name: n };
  });
  const prev = () => {
    const list = compute();
    box.querySelector('#br-prev').innerHTML = list.slice(0, 50).map((r) => `<div><span>${esc(r.old)}</span><span>→</span><span>${esc(r.name)}</span></div>`).join('');
  };
  box.querySelectorAll('.seg button').forEach((b) => b.onclick = () => {
    mode = b.dataset.m;
    box.querySelectorAll('.seg button').forEach((x) => x.classList.toggle('on', x === b));
    for (const m of ['num', 'rep', 'add']) box.querySelector('#br-' + m).hidden = m !== mode;
    prev();
  });
  box.querySelectorAll('input').forEach((i) => i.addEventListener('input', prev));
  box.querySelector('#br-no').onclick = closeModal;
  box.querySelector('#br-ok').onclick = async () => {
    const pairs = compute().filter((r) => r.name && r.name !== r.old);
    if (pairs.some((r) => /[\\/:*?"<>|]/.test(r.name))) { toast('Caractères interdits : \\ / : * ? " < > |', { err: true }); return; }
    closeModal();
    const r = await fx('renameMany', { pairs: pairs.map(({ from, name }) => ({ from, name })) });
    showErrors(r, 'Renommer');
    pushUndo(r && r.undo, `${pairs.length} éléments renommés`);
    refreshAll();
  };
  prev();
  box.querySelector('#br-base').focus();
}
// Analyse de l'espace disque
let anSeq = 1000;
function analyze(root) {
  const id = ++anSeq;
  const box = modal(`<h4>Ce qui prend de la place</h4><div class="an-head"><span id="an-path"></span><span class="grow"></span><span id="an-state">Calcul…</span></div><div class="an-list" id="an-list"></div>
    <div class="acts"><button class="btn" id="an-up">Dossier parent</button><button class="btn" id="an-open">Ouvrir ici</button><button class="btn pri" id="an-close">Fermer</button></div>`, true);
  box.querySelector('#an-path').textContent = root;
  box.querySelector('#an-close').onclick = () => { fx('cancel', { id }); closeModal(); };
  box.querySelector('#an-open').onclick = () => { fx('cancel', { id }); closeModal(); go(pane(), root); };
  box.querySelector('#an-up').onclick = () => { const par = parentOf(root); if (par && isReal(par)) { fx('cancel', { id }); analyze(par); } };
  anCurrent = { id, root, box };
  fx('analyze', { id, root });
}
let anCurrent = null;
api.onFx('fx:analyze', (d) => {
  if (!anCurrent || d.id !== anCurrent.id) return;
  const box = anCurrent.box;
  if (d.error) { box.querySelector('#an-state').textContent = friendlyErr(d.error); return; }
  const rows = [...d.rows].sort((a, b) => b.size - a.size);
  const total = rows.reduce((s, r) => s + r.size, 0) || 1;
  box.querySelector('#an-state').textContent = (d.done ? '' : 'Calcul… ') + fmtSize(total);
  const list = box.querySelector('#an-list');
  list.innerHTML = rows.slice(0, 200).map((r, i) => `<div class="an-row" data-k="${i}" title="${esc(r.path)}">${r.dir ? '<i class="folder sm"></i>' : svg('documents')}<span class="nm">${esc(r.name)}${r.dir ? ` <small style="opacity:.5">· ${r.files} fichiers</small>` : ''}</span><span class="r">${r.done || !r.dir ? fmtSize(r.size) : '…'}</span><div class="bar"><i style="width:${(r.size / total * 100).toFixed(1)}%"></i></div></div>`).join('');
  list.querySelectorAll('.an-row').forEach((el) => el.ondblclick = el.onclick = () => { const r = rows[Number(el.dataset.k)]; if (r.dir) { fx('cancel', { id: anCurrent.id }); analyze(r.path); } });
});

// ---------- Aperçu rapide (barre Espace) ----------
// qlList : les éléments qu'on parcourt — la sélection si plusieurs fichiers sont sélectionnés
// (ex. plusieurs musiques = liste de lecture), sinon tout le dossier
let qlIndex = -1, qlPane = null, qlList = [], qlSelMode = false;
function quickLook(p = pane(), start = null) {
  const shown = p.shown || [];
  const sel = selItems(p);
  if (!sel.length) return;
  qlPane = p;
  qlSelMode = sel.length > 1;
  qlList = qlSelMode ? sel : shown;
  qlIndex = Math.max(0, qlList.indexOf(start && qlList.includes(start) ? start : (qlSelMode ? sel[0] : sel[0])));
  showQl();
}
const qlStep = (d) => { qlIndex = Math.max(0, Math.min(qlList.length - 1, qlIndex + d)); showQl(); };
// Morceau suivant (audio seulement) à la fin d'une musique
function qlNextAudio() {
  for (let j = qlIndex + 1; j < qlList.length; j++) if (AUD.test(qlList[j].name)) { qlIndex = j; showQl(); return; }
}
async function showQl() {
  const it = qlList[qlIndex];
  if (!it) return closeQl();
  if (!qlSelMode) { qlPane.sel = new Set([it.path]); qlPane.anchor = it.path; paintSel(qlPane); }
  const ql = $('ql');
  ql.hidden = false;
  ql.innerHTML = `<div class="ql-bar"><b></b><small></small><button class="btn" id="ql-open">Ouvrir</button><button class="btn" id="ql-with">Ouvrir avec…</button><button class="btn" id="ql-x">Fermer</button></div><div class="ql-body"></div>
    <button class="ql-nav ql-prev">‹</button><button class="ql-nav ql-next">›</button>`;
  ql.querySelector('b').textContent = it.name;
  const count = qlList.length > 1 && (qlSelMode || AUD.test(it.name)) ? `${qlIndex + 1} / ${qlList.length} · ` : '';
  ql.querySelector('small').textContent = count + (it.dir ? 'Dossier' : `${typeName(it)} · ${fmtSize(it.size)} · ${fmtDate(it.mtime)}`);
  ql.querySelector('#ql-x').onclick = closeQl;
  ql.querySelector('#ql-open').onclick = () => { closeQl(); if (AUD.test(it.name) || ARCH.test(it.name)) fx('open', { path: it.path }); else openItem(qlPane, it); };
  ql.querySelector('#ql-with').hidden = it.dir || !!it.kind || !isReal(it.path);
  ql.querySelector('#ql-with').onclick = () => { closeQl(); fx('openWith', { path: it.path }); };
  ql.querySelector('.ql-prev').onclick = () => qlStep(-1);
  ql.querySelector('.ql-next').onclick = () => qlStep(1);
  ql.querySelector('.ql-prev').hidden = qlIndex <= 0;
  ql.querySelector('.ql-next').hidden = qlIndex >= qlList.length - 1;
  const body = ql.querySelector('.ql-body');
  const u = fileUrl(it.path);
  if (it.dir || it.kind || isMtp(it.path)) body.innerHTML = `<div class="card">${iconHtml(it, 140)}<span>${esc(it.name)}</span></div>`;
  else if (IMG.test(it.name)) body.innerHTML = `<img src="${esc(u)}">`;
  else if (VID.test(it.name)) body.innerHTML = `<video src="${esc(u)}" controls autoplay></video>`;
  else if (AUD.test(it.name)) {
    body.innerHTML = `<div class="card"><div class="cover"><img alt="">${svg('music')}</div><b></b><small class="artist"></small><button class="btn pri" id="ql-play">▶  Lire dans le Lecteur Island</button></div>`;
    body.querySelector('b').textContent = it.name.replace(/\.[^.]+$/, '');
    body.querySelector('#ql-play').onclick = () => { closeQl(); playMusic(qlPane, it); };
    fx('audioMeta', { path: it.path }).then((m) => {
      if (!m || qlList[qlIndex] !== it) return;
      if (m.title) body.querySelector('b').textContent = m.title;
      body.querySelector('.artist').textContent = [m.artist, m.album].filter(Boolean).join(' · ');
      if (m.cover) { const im = body.querySelector('.cover img'); im.src = m.cover; im.style.display = 'block'; }
    });
  }
  else if (/\.pdf$/i.test(it.name)) body.innerHTML = `<iframe src="${esc(u)}"></iframe>`;
  else if (TXT.test(it.name) || it.size < 2000 && !/\.(exe|dll|bin|dat)$/i.test(it.name)) {
    const pre = document.createElement('pre');
    pre.textContent = 'Lecture…';
    body.appendChild(pre);
    const t = await fx('readText', { path: it.path, max: 300000 });
    pre.textContent = typeof t === 'string' ? t + (it.size > 300000 ? '\n\n… (aperçu limité au début du fichier)' : '') : 'Illisible';
  } else body.innerHTML = `<div class="card"><img class="ld" data-p="${esc(it.path)}" data-s="256" data-d="0"><span>Pas d'aperçu pour ce type de fichier</span></div>`;
  observeIcons(body);
}
// Le clic tombe-t-il sur l'image / la vidéo elle-même, ou dans les bandes vides autour ?
function onMedia(el, e) {
  const r = el.getBoundingClientRect();
  const w = el.naturalWidth || el.videoWidth, h = el.naturalHeight || el.videoHeight;
  if (!w || !h) return true;
  const k = Math.min(r.width / w, r.height / h), dw = w * k, dh = h * k;
  const x = r.left + (r.width - dw) / 2, y = r.top + (r.height - dh) / 2;
  // une vidéo garde sa barre de contrôle cliquable
  return e.clientX >= x && e.clientX <= x + dw && e.clientY >= y && e.clientY <= y + dh;
}
function closeQl() {
  const ql = $('ql');
  for (const m of ql.querySelectorAll('audio, video')) { try { m.pause(); m.removeAttribute('src'); m.load(); } catch { } }
  ql.hidden = true; ql.innerHTML = '';
}

// ---------- Panneau d'aperçu (à droite) ----------
let infoTok = 0;
async function renderInfo() {
  const box = $('info');
  if (!showInfo) return;
  const p = pane();
  const sel = selItems(p);
  const tok = ++infoTok;
  box.textContent = '';
  if (!sel.length) {
    box.innerHTML = `<div class="big"><span class="gly">${svg(pathIcon(p.path || ''))}</span></div><b></b><small></small>`;
    box.querySelector('b').textContent = p.search ? 'Résultats de recherche' : label(p.path || '');
    box.querySelector('small').textContent = `${(p.shown || []).length} élément(s)`;
    return;
  }
  if (sel.length > 1) {
    const size = sel.reduce((s, x) => s + (x.dir ? 0 : x.size || 0), 0);
    box.innerHTML = `<div class="big"><span class="gly">${svg('multi')}</span></div><b>${sel.length} éléments sélectionnés</b><small>${fmtSize(size)}${sel.some((x) => x.dir) ? ' + dossiers' : ''}</small>`;
    infoTags(box, sel);
    return;
  }
  const it = sel[0];
  box.innerHTML = `<div class="big">${it.dir || it.kind ? iconHtml(it, 140) : `<img data-p="${esc(it.path)}" data-s="256" data-d="0" class="ld">`}</div><b></b><small></small><dl></dl>`;
  box.querySelector('b').textContent = it.name;
  box.querySelector('small').textContent = typeName(it);
  observeIcons(box);
  const dl = box.querySelector('dl');
  const row = (k, v) => { const dt = document.createElement('dt'); dt.textContent = k; const dd = document.createElement('dd'); dd.textContent = v; dl.append(dt, dd); return dd; };
  if (it.kind === 'drive' && it.drive) {
    row('Libre', fmtSize(it.drive.free)); row('Total', fmtSize(it.drive.size)); if (it.drive.fs) row('Format', it.drive.fs);
    return;
  }
  if (!isReal(it.path)) { if (it.size) row('Taille', fmtSize(it.size)); return; }
  const sizeDd = row('Taille', it.dir ? '' : fmtSize(it.size));
  if (it.dir) {
    const b = document.createElement('button'); b.className = 'link'; b.textContent = 'Calculer';
    b.onclick = async () => { b.textContent = 'Calcul…'; const r = await fx('folderSize', { path: it.path, id: 'fs' + tok }); if (tok === infoTok && r) sizeDd.textContent = `${fmtSize(r.size)} · ${r.files} fichiers`; };
    sizeDd.appendChild(b);
  }
  const st = await fx('stat', { path: it.path });
  if (tok !== infoTok) return;
  if (st && st.ok) { if (!it.dir) sizeDd.textContent = fmtSize(st.size); row('Modifié', fmtDate(st.mtime)); row('Créé', fmtDate(st.ctime)); }
  row('Emplacement', parentOf(it.path) || '');
  infoTags(box, [it]);
  const btns = document.createElement('div'); btns.className = 'btns';
  const ob = document.createElement('button'); ob.className = 'btn pri'; ob.textContent = 'Ouvrir'; ob.onclick = () => openItem(p, it);
  btns.appendChild(ob);
  if (!it.dir) { const qb = document.createElement('button'); qb.className = 'btn'; qb.innerHTML = svg('eye') + 'Aperçu'; qb.onclick = () => quickLook(p); btns.appendChild(qb); }
  box.appendChild(btns);
}
function infoTags(box, items) {
  if (!items.every((x) => isReal(x.path) && !x.kind)) return;
  const t = document.createElement('div'); t.className = 'tags';
  for (const [c, n] of FX_TAGS) {
    const d = document.createElement('i'); d.style.background = c; d.title = n;
    if (items.every((x) => INIT.tags[x.path] === c)) d.classList.add('on');
    d.onclick = () => setTag(items.map((x) => x.path), d.classList.contains('on') ? null : c);
    t.appendChild(d);
  }
  box.appendChild(t);
}
function toggleInfo() {
  showInfo = !showInfo;
  localStorage.setItem('fx.info', showInfo ? '1' : '0');
  $('info').hidden = !showInfo;
  $('t-info').classList.toggle('on', showInfo);
  renderInfo();
}

// ---------- Barre latérale ----------
async function renderSide() {
  const box = $('side');
  const cur = pane() && pane().path;
  const a = (p, name, icon, extra = '', cls = '') => `<a class="${cls}${cur === p ? ' on' : ''}" data-p="${esc(p)}" title="${esc(isReal(p) ? p : name)}">${icon}<span>${esc(name)}</span>${extra}</a>`;
  let h = a('island:home', 'Accueil', svg('home')) + a('island:gallery', 'Galerie', svg('gallery')) + '<hr>';
  for (const p of INIT.pins) h += a(p, label(p), svg(knownKind(p) || 'folder'), `<em>${svg('pin')}</em>`, 'pin');
  h += '<hr>' + a('island:pc', 'Ce PC', svg('pc'));
  for (const d of drivesCache) if (d.type !== 4) h += a(d.path, label(d.path), svg(driveIcon(d)), '', 'sub');
  for (const ph of phonesCache) h += a('mtp:' + ph.name, ph.name, svg('phone'), '', 'sub');
  h += a('island:network', 'Réseau', svg('network'));
  for (const d of drivesCache) if (d.type === 4) h += a(d.path, label(d.path), svg('netdrive'), '', 'sub');
  h += '<hr>';
  for (const [c, n] of FX_TAGS) h += `<a class="${cur === 'island:tag:' + c ? 'on' : ''}" data-p="island:tag:${c}"><i class="dot" style="background:${c}"></i><span>${n}</span></a>`;
  box.innerHTML = h;
  box.querySelectorAll('a').forEach((el) => {
    const p = el.dataset.p;
    el.addEventListener('click', (e) => { if (e.ctrlKey) newTab(p); else go(pane(), p); });
    el.addEventListener('auxclick', (e) => { if (e.button === 1) newTab(p); });
    el.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      const items = [{ label: 'Ouvrir dans un nouvel onglet', icon: 'tab', do: () => newTab(p) }];
      if (el.classList.contains('pin')) items.push({ label: 'Désépingler', icon: 'pin', do: () => togglePin(p) });
      if (isReal(p)) items.push({ label: 'Analyser l\'espace', icon: 'chart', do: () => analyze(p) }, { label: 'Propriétés', icon: 'info', do: () => fx('props', { path: p }) });
      menu(items, e.clientX, e.clientY);
    });
    if (isReal(p) || isMtp(p)) {
      el.addEventListener('dragover', (e) => { e.preventDefault(); el.classList.add('drop'); });
      el.addEventListener('dragleave', () => el.classList.remove('drop'));
      el.addEventListener('drop', (e) => { e.preventDefault(); el.classList.remove('drop'); dropFiles(e, p); });
    }
  });
}

// ---------- Chemin cliquable / modifiable ----------
function renderCrumbs() {
  const box = $('crumbs');
  if (box.classList.contains('editing')) return;
  const p = pane();
  box.textContent = '';
  if (!p || !p.path) return;
  const segs = [];
  let cur = p.path;
  if (isReal(cur)) {
    let x = cur;
    while (x && isReal(x)) { segs.unshift(x); const par = parentOf(x); if (!par || par === x) break; x = par; }
    segs.unshift('island:pc');
    if (/^\\\\/.test(cur)) segs.splice(0, 1, 'island:network', '\\\\' + cur.split('\\')[2]);
  } else if (isMtp(cur)) {
    const s = cur.slice(4).split('/');
    segs.push('island:pc'); s.forEach((_, i) => segs.push('mtp:' + s.slice(0, i + 1).join('/')));
  } else if (isServer(cur)) segs.push('island:network', cur);
  else segs.push(cur);
  segs.forEach((s, i) => {
    if (i) { const ar = document.createElement('span'); ar.className = 'arr'; ar.innerHTML = svg('arrow'); box.appendChild(ar); }
    const c = document.createElement('span');
    c.className = 'c';
    c.innerHTML = i === 0 ? svg(pathIcon(s)) : '';
    c.appendChild(document.createTextNode(label(s)));
    c.addEventListener('click', (e) => { e.stopPropagation(); go(pane(), s); });
    if (isReal(s)) {
      c.addEventListener('dragover', (e) => { e.preventDefault(); c.classList.add('drop'); });
      c.addEventListener('dragleave', () => c.classList.remove('drop'));
      c.addEventListener('drop', (e) => { e.preventDefault(); c.classList.remove('drop'); dropFiles(e, s); });
    }
    box.appendChild(c);
  });
  const fill = document.createElement('span'); fill.className = 'fill'; box.appendChild(fill);
  box.scrollLeft = box.scrollWidth;
}
function editPath() {
  const box = $('crumbs');
  const p = pane();
  box.classList.add('editing');
  box.textContent = '';
  const inp = document.createElement('input');
  inp.value = isReal(p.path) || isServer(p.path) ? p.path : '';
  inp.placeholder = 'Tape un chemin : C:\\Dossier, \\\\serveur\\partage, %USERPROFILE%…';
  inp.spellcheck = false;
  box.appendChild(inp);
  inp.focus(); inp.select();
  const done = (goTo) => {
    if (!box.classList.contains('editing')) return;
    box.classList.remove('editing');
    const v = inp.value.trim();
    renderCrumbs();
    if (goTo && v && v !== p.path) go(p, v, { typed: true });
  };
  inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') done(true); else if (e.key === 'Escape') done(false); });
  inp.addEventListener('blur', () => done(false));
}
$('crumbs').addEventListener('click', (e) => { if (!e.target.closest('.c') && !$('crumbs').classList.contains('editing')) editPath(); });

// ---------- Recherche ----------
let searchSeq = 0, searchTimer = null;
function filtersVal() { return { type: $('f-type').value, date: $('f-date').value, size: $('f-size').value }; }
function startSearch() {
  const p = pane();
  const q = $('q').value.trim();
  const f = filtersVal();
  const hasF = f.type !== 'all' || f.date !== 'all' || f.size !== 'all';
  $('q-x').hidden = !q && !hasF;
  if (!q && !hasF) { if (p.search) { stopSearch(p); load(p); } $('filters').hidden = true; return; }
  if (p.search) fx('cancel', { id: p.search.id });
  const root = isReal(p.path) ? p.path : INIT.known.home;
  const id = ++searchSeq;
  p.search = { id, q, f, root, done: false, found: 0 };
  p.items = []; p.sel.clear();
  $('filters').hidden = false;
  $('f-state').textContent = `Recherche dans ${label(root)}…`;
  render(p);
  renderTabs();
  fx('search', { id, root, q, filters: f });
}
function stopSearch(p, silent) {
  if (!p.search) return;
  fx('cancel', { id: p.search.id });
  p.search = null;
  setTimeout(() => { renderTabs(); syncChrome(); });
  if (!silent) { $('q').value = ''; $('q-x').hidden = true; $('filters').hidden = true; $('f-type').value = $('f-date').value = $('f-size').value = 'all'; }
}
api.onFx('fx:search', (d) => {
  for (const t of tabs) for (const p of t.panes) {
    if (!p.search || p.search.id !== d.id) continue;
    p.items.push(...d.items);
    p.search.done = d.done;
    if (p === pane()) $('f-state').textContent = d.done ? `${p.items.length} résultat(s)` : `Recherche… ${p.items.length} trouvé(s) · ${d.dirs} dossiers parcourus`;
    if (t === curTab) render(p);
  }
});
$('q').addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(startSearch, 350); });
$('q').addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') { clearTimeout(searchTimer); startSearch(); } if (e.key === 'Escape') { const p = pane(); stopSearch(p); load(p); $('q').blur(); } });
for (const id of ['f-type', 'f-date', 'f-size']) $(id).addEventListener('change', startSearch);
$('q-x').addEventListener('click', () => { const p = pane(); stopSearch(p); load(p); });
$('f-stop').addEventListener('click', () => { const p = pane(); if (p.search) { fx('cancel', { id: p.search.id }); p.search.done = true; $('f-state').textContent = `${p.items.length} résultat(s) (arrêtée)`; } });

// ---------- Barre d'outils, état ----------
function syncChrome() {
  const p = pane();
  if (!p) return;
  $('b-back').disabled = p.hi <= 0;
  $('b-fwd').disabled = p.hi >= p.hist.length - 1;
  $('b-up').disabled = !parentOf(p.path || '');
  $('q').placeholder = `Rechercher dans ${label(isReal(p.path) ? p.path : (INIT && INIT.known.home) || '')}`;
  if (!p.search) { if (document.activeElement !== $('q')) $('q').value = ''; $('filters').hidden = true; $('q-x').hidden = true; }
  else { $('q').value = p.search.q; $('filters').hidden = false; }
  for (const b of document.querySelectorAll('.views button')) b.classList.toggle('on', b.dataset.view === p.view);
  const real = isReal(p.path) || isMtp(p.path);
  for (const b of document.querySelectorAll('.actions [data-act]')) if (b.dataset.act !== 'undo') b.disabled = !real && b.dataset.act !== 'copy';
  $('a-new').disabled = !isReal(p.path);
  $('a-undo').disabled = !undoStack.length;
  renderCrumbs();
  renderSide();
  updateStatus();
  renderInfo();
}
function updateStatus() {
  const p = pane();
  if (!p) return;
  const arch = selItems(p).filter((x) => ARCH.test(x.name) && isReal(x.path));
  $('a-extract').hidden = arch.length !== 1;
  const n = (p.shown || []).length;
  const sel = selItems(p);
  const size = sel.reduce((s, x) => s + (x.dir ? 0 : x.size || 0), 0);
  $('st-count').textContent = `${n} élément${n > 1 ? 's' : ''}` + (sel.length ? ` · ${sel.length} sélectionné${sel.length > 1 ? 's' : ''}${size ? ' · ' + fmtSize(size) : ''}` : '');
}
// Copies en cours
let opShown = null, opHide = null;
api.onFx('fx:op', (o) => {
  const box = $('st-op');
  clearTimeout(opHide);
  box.hidden = false;
  opShown = o.id;
  if (o.state === 'run') {
    $('st-op-text').textContent = `${o.label} : ${o.name || ''} — ${o.total > 1 ? o.pct + ' %' : '…'}${o.speed > 1e5 ? ' · ' + fmtSize(o.speed) + '/s' : ''}`;
    $('st-op-bar').style.width = (o.total > 1 ? o.pct : 50) + '%';
  } else {
    $('st-op-text').textContent = o.state === 'done' ? `${o.label} terminée` : o.state === 'cancel' ? `${o.label} annulée` : `${o.label} : erreur`;
    $('st-op-bar').style.width = '100%';
    opHide = setTimeout(() => { box.hidden = true; }, 2500);
    refreshAll();
  }
});
$('st-op-x').addEventListener('click', () => { if (opShown) fx('cancel', { id: opShown }); });

// ---------- Boutons ----------
$('b-back').onclick = () => back();
$('b-fwd').onclick = () => fwd();
$('b-up').onclick = () => up();
$('b-refresh').onclick = () => load(pane());
$('tab-add').onclick = () => newTab();
$('t-split').onclick = toggleSplit;
$('t-info').onclick = toggleInfo;
$('a-extract').onclick = extractSelected;
$('a-new').onclick = (e) => { const r = e.currentTarget.getBoundingClientRect(); menu(newMenu(), r.left, r.bottom + 4); };
$('a-sort').onclick = (e) => { const r = e.currentTarget.getBoundingClientRect(); menu(sortMenu(pane()), r.left, r.bottom + 4); };
$('a-view').onclick = (e) => { const r = e.currentTarget.getBoundingClientRect(); menu(viewMenu(), r.left, r.bottom + 4); };
$('a-more').onclick = (e) => {
  const r = e.currentTarget.getBoundingClientRect();
  const p = pane(), sel = selItems(p).filter((x) => isReal(x.path) && !x.kind);
  menu([
    { label: 'Tout sélectionner', icon: 'check', do: selectAll, key: 'Ctrl+A' },
    { label: 'Renommer en lot…', icon: 'multi', do: () => batchRename(sel), disabled: sel.length < 2 },
    { label: 'Compresser en ZIP', icon: 'zip', do: doZip, disabled: !sel.length },
    { label: 'Copier le chemin', icon: 'link', do: () => fx('copyPath', { paths: sel.length ? sel.map((x) => x.path) : [p.path] }), disabled: !isReal(p.path) },
    '-',
    { label: 'Ouvrir un terminal ici', icon: 'term', do: () => fx('terminal', { dir: p.path }), disabled: !isReal(p.path) },
    { label: 'Analyser l\'espace', icon: 'chart', do: () => analyze(isReal(p.path) ? p.path : 'C:\\'), disabled: !isReal(p.path) && p.path !== 'island:pc' },
    { label: 'Nouvelle fenêtre', icon: 'window', do: () => fx('win', { do: 'new', path: isReal(p.path) ? p.path : null }), key: 'Ctrl+N' },
    '-',
    { label: 'Réglages de Fichiers…', icon: 'settings', do: () => fx('openSettings') }
  ], r.left, r.bottom + 4);
};
for (const b of document.querySelectorAll('.actions [data-act]')) b.onclick = () => ({ cut: () => doCopy(true), copy: () => doCopy(false), paste: () => doPaste(), rename: () => startRename(), delete: () => doDelete(false), undo: doUndo }[b.dataset.act])();
for (const b of document.querySelectorAll('.views button')) b.onclick = () => setView(b.dataset.view);
for (const b of document.querySelectorAll('.wctl button')) b.onclick = () => fx('win', { do: b.dataset.w });
document.querySelector('.drag').addEventListener('dblclick', () => fx('win', { do: 'max' }));
api.onFx('fx:max', (m) => { $('w-max').innerHTML = m ? '<svg viewBox="0 0 12 12"><rect x="1.5" y="3.5" width="7" height="7" rx="1"/><path d="M3.5 3.5V1.5h7v7h-2"/></svg>' : '<svg viewBox="0 0 12 12"><rect x="1.5" y="1.5" width="9" height="9" rx="1"/></svg>'; });

function selectAll() { const p = pane(); p.sel = new Set((p.shown || []).map((x) => x.path)); paintSel(p); }

// ---------- Clavier ----------
let typeBuf = '', typeT = null;
window.addEventListener('keydown', (e) => {
  if (!$('ql').hidden) {
    if (e.key === ' ' || e.key === 'Escape') { e.preventDefault(); closeQl(); }
    else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); qlStep(1); }
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); qlStep(-1); }
    else if (e.key === 'Enter') { e.preventDefault(); const it = qlList[qlIndex]; closeQl(); if (AUD.test(it.name)) fx('open', { path: it.path }); else openItem(qlPane, it); }
    return;
  }
  if (!$('modal').hidden) { if (e.key === 'Escape') closeModal(); return; }
  if (!$('menu').hidden && e.key === 'Escape') { hideMenu(); return; }
  const t = e.target;
  if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA')) return;
  const p = pane();
  const k = e.key, ctrl = e.ctrlKey || e.metaKey;
  const handled = () => e.preventDefault();
  if (ctrl && e.shiftKey && (k === 'N' || k === 'n')) { handled(); newItem(false); return; }
  if (ctrl && e.shiftKey && (k === 'C' || k === 'c')) { handled(); const s = selItems(p); fx('copyPath', { paths: s.length ? s.map((x) => x.path) : [p.path] }); toast('Chemin copié'); return; }
  if (ctrl) {
    const m = { c: () => doCopy(false), x: () => doCopy(true), v: () => doPaste(), a: selectAll, z: doUndo, t: () => newTab(), w: () => closeTab(curTab), n: () => fx('win', { do: 'new', path: isReal(p.path) ? p.path : null }),
      l: editPath, f: () => $('q').focus(), e: () => $('q').focus(), '1': () => setView('icons'), '2': () => setView('list'), '3': () => setView('details'),
      Tab: () => { const i = tabs.indexOf(curTab); switchTab(tabs[(i + (e.shiftKey ? tabs.length - 1 : 1)) % tabs.length]); } }[k.length === 1 ? k.toLowerCase() : k];
    if (m) { handled(); m(); }
    return;
  }
  if (e.altKey) {
    if (k === 'ArrowLeft') { handled(); back(); } else if (k === 'ArrowRight') { handled(); fwd(); } else if (k === 'ArrowUp') { handled(); up(); }
    else if (k === 'Enter') { handled(); const s = selItems(p)[0]; fx('props', { path: s ? s.path : p.path }); }
    return;
  }
  switch (k) {
    case 'Backspace': handled(); back(); return;
    case 'F5': handled(); load(p); return;
    case 'F2': handled(); startRename(); return;
    case 'F6': handled(); if (curTab.split) setActive(curTab.panes[1 - curTab.act]); else toggleSplit(); return;
    case 'Delete': handled(); doDelete(e.shiftKey); return;
    case 'Enter': {
      handled();
      const sel = selItems(p);
      if (sel.length > 1 && sel.every((s) => AUD.test(s.name))) { playMusic(p, sel[0]); return; }
      sel.forEach((s) => openItem(p, s)); return;
    }
    case ' ': handled(); quickLook(p); return;
    case 'Escape': if (p.search) { stopSearch(p); load(p); } else { p.sel.clear(); paintSel(p); } return;
  }
  // Flèches : déplacer la sélection
  if (/^Arrow|^Home$|^End$/.test(k)) {
    handled();
    const shown = p.shown || [];
    if (!shown.length) return;
    let i = shown.findIndex((x) => x.path === p.anchor);
    const cols = (() => { const els = p.el.querySelectorAll('[data-i]'); if (p.view === 'details' || els.length < 2) return 1; const y = els[0].getBoundingClientRect().top; let n = 0; for (const el of els) { if (Math.abs(el.getBoundingClientRect().top - y) < 2) n++; else break; } return n || 1; })();
    if (i < 0) i = 0;
    else if (k === 'ArrowRight') i++; else if (k === 'ArrowLeft') i--;
    else if (k === 'ArrowDown') i += p.view === 'list' && false ? 1 : cols; else if (k === 'ArrowUp') i -= cols;
    else if (k === 'Home') i = 0; else if (k === 'End') i = shown.length - 1;
    i = Math.max(0, Math.min(shown.length - 1, i));
    if (e.shiftKey) p.sel.add(shown[i].path); else p.sel = new Set([shown[i].path]);
    p.anchor = shown[i].path;
    paintSel(p);
    const el = p.el.querySelector(`[data-i="${i}"]`); if (el) el.scrollIntoView({ block: 'nearest' });
    return;
  }
  // Taper les premières lettres : aller au fichier
  if (k.length === 1 && !e.altKey) {
    clearTimeout(typeT);
    typeBuf += k.toLowerCase();
    typeT = setTimeout(() => { typeBuf = ''; }, 900);
    const shown = p.shown || [];
    const it = shown.find((x) => x.name.toLowerCase().startsWith(typeBuf));
    if (it) { p.sel = new Set([it.path]); p.anchor = it.path; paintSel(p); const el = p.el.querySelector(`[data-i="${shown.indexOf(it)}"]`); if (el) el.scrollIntoView({ block: 'nearest' }); }
  }
});
// Boutons précédent / suivant de la souris
window.addEventListener('mouseup', (e) => { if (e.button === 3) back(); else if (e.button === 4) fwd(); });

// ---------- Rafraîchissement automatique ----------
// En plus de la surveillance de Windows : toutes les 2 s, on relit le dossier affiché et on ne
// redessine que s'il a changé (nouveau téléchargement, fichier supprimé ailleurs…)
const sigOf = (items) => items.map((x) => x.name + '|' + x.size + '|' + Math.round(x.mtime || 0)).sort().join('/');
async function softRefresh(p) {
  if (!p || p.search || !isReal(p.path) || document.querySelector('.rename')) return;
  const r = await fx('list', { dir: p.path, hidden: PREF.hidden });
  if (!r || !r.ok) return;
  if (sigOf(r.items) === sigOf(p.items || [])) return;
  const st = scrollEl(p).scrollTop;
  p.items = r.items;
  render(p);
  scrollEl(p).scrollTop = st;
}
setInterval(() => { if (!document.hidden && curTab) curTab.panes.forEach(softRefresh); }, 2000);
window.addEventListener('focus', () => { if (curTab) curTab.panes.forEach(softRefresh); });

// ---------- Messages d'Island ----------
// Détails des disques / téléphones arrivés plus tard : on met à jour Ce PC et la barre latérale
api.onFx('fx:drives', (list) => {
  drivesCache = (list || []).filter((d) => d.type !== 5 || d.size > 0);
  renderSide(); renderCrumbs(); renderTabs();
  for (const p of curTab.panes) if (p.path === 'island:pc' && !p.search) load(p);
});
api.onFx('fx:phones', (list) => {
  phonesCache = list || [];
  renderSide();
  for (const p of curTab.panes) if (p.path === 'island:pc' && !p.search) load(p);
});
api.onFx('fx:changed', (d) => { for (const t of tabs) for (const p of t.panes) if (p.id === Number(d.key) && !p.search && t === curTab) load(p); });
api.onFx('fx:open', (d) => { newTab(d.path, d.select); });
api.onFx('fx:state', (s) => {
  if (s.pins) INIT.pins = s.pins;
  if (s.tags) INIT.tags = s.tags;
  renderSide();
  for (const p of curTab.panes) if (s.tags || p.special === 'home') render(p);
  renderInfo();
});
api.onFx('fx:prefs', (s) => {
  const reload = s.hidden !== undefined && s.hidden !== PREF.hidden;
  Object.assign(PREF, s);
  applyTheme();
  if (reload) refreshAll(); else for (const p of curTab.panes) render(p);
});
function applyTheme() {
  const dark = PREF.theme === 'dark' || (PREF.theme !== 'light' && PREF.dark);
  document.body.classList.toggle('dark', dark);
  document.body.classList.toggle('light', !dark);
}
// Glisser des fichiers sur la fenêtre (hors dossier) : dans le dossier actif
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => { e.preventDefault(); if (!e.target.closest('.scroll') && !e.target.closest('.side') && !e.target.closest('.tab') && !e.target.closest('.crumbs')) dropFiles(e, pane().path); });

// ---------- Démarrage ----------
(async () => {
  INIT = await fx('init');
  PREF = { hidden: INIT.hidden, ext: INIT.ext, theme: INIT.theme, dark: INIT.dark };
  const q = new URLSearchParams(location.search);
  if (q.get('acrylic') !== '1') document.body.classList.add('solid');
  applyTheme();
  showInfo = localStorage.getItem('fx.info') !== '0';
  $('info').hidden = !showInfo;
  $('t-info').classList.toggle('on', showInfo);
  if (INIT.max) api.onFx && document.dispatchEvent(new Event('max'));
  // On affiche tout de suite ; disques et téléphones se complètent quand ils arrivent
  newTab(q.get('path') || null, q.get('select') || null);
  loadDrives().then(() => { renderSide(); renderCrumbs(); });
  fx('phones').then((ph) => { phonesCache = Array.isArray(ph) ? ph : []; renderSide(); });
})();
