// Interface du dock : affiche les applis, envoie les clics au processus principal
const api = window.islandApi;
const $ = (id) => document.getElementById(id);
const SIZES = { small: 40, medium: 48, large: 56 };

let overflowKeys = [];

// Nombre d'applis visibles : on part du réglage, puis on retire des places tant que le dock
// déborde vraiment (widget de gauche, zone système à droite, taille de l'écran comprises).
let lastSt = null;
let fitMax = 0;          // limite trouvée en mesurant (0 = pas encore mesuré)
function fits() {
  const W = document.documentElement.clientWidth;
  const center = $('zone-center').scrollWidth;
  const right = $('zone-right').scrollWidth;
  if (document.body.classList.contains('full')) {
    // Le centre est au milieu : chaque côté doit pouvoir loger la zone système (et un widget lisible à gauche)
    return center <= W - 2 * Math.max(right, 190) - 30;
  }
  return $('dock').scrollWidth <= Math.min(W, window.screen.availWidth) - 8;
}
function render(st, again) {
  lastSt = st;
  if (!again) fitMax = 0;
  document.documentElement.style.setProperty('--cell', (SIZES[st.size] || 48) + 'px');
  document.body.classList.toggle('acrylic', st.style === 'acrylic');
  document.body.classList.toggle('replace', !!st.replace);
  document.body.classList.toggle('full', st.layout === 'full');
  if (st.sys) renderSys(st.sys);
  const launcher = st.startButton !== 'windows';
  $('ico-grid').hidden = !launcher;
  $('ico-win').hidden = launcher;
  $('start').title = launcher ? 'Démarrer (clic droit : menu de Windows)' : 'Démarrer (clic droit : menu Island)';

  // Comme Windows : un nombre de places, le reste derrière le bouton ⋯
  let visible = st.items;
  let hidden = [];
  const max = Math.max(1, fitMax || st.maxSlots || 12);
  if (st.items.length > max) {
    visible = st.items.slice(0, max);
    hidden = st.items.slice(max);
    // L'appli au premier plan reste toujours visible
    const act = hidden.find((i) => i.active);
    if (act) {
      const out = visible[visible.length - 1];
      visible = visible.slice(0, -1).concat(act);
      hidden = [out, ...hidden.filter((i) => i !== act)];
    }
  }
  overflowKeys = hidden.map((i) => i.key);

  const pinsBox = $('pins');
  const runBox = $('running');
  pinsBox.textContent = '';
  runBox.textContent = '';
  for (const it of visible) (it.pinned ? pinsBox : runBox).appendChild(DockCells.cellFor(it));
  $('sep2').hidden = !runBox.children.length || !pinsBox.children.length;
  $('more').hidden = !hidden.length;
  $('more').title = hidden.length + ' autre' + (hidden.length > 1 ? 's' : '') + ' appli' + (hidden.length > 1 ? 's' : '');
  $('more').classList.toggle('has-active', hidden.some((i) => i.windows.length));
  // Ça déborde ? Une place de moins (le reste passe derrière ⋯), et on remesure
  if (!fits() && max > 1 && st.items.length > 1) { fitMax = Math.min(max, st.items.length) - 1; render(st, true); return; }
  requestAnimationFrame(reportWidth);
  requestAnimationFrame(reportRects);
}
// L'écran ou la fenêtre change de taille : on recalcule
let refitTimer = null;
window.addEventListener('resize', () => { clearTimeout(refitTimer); refitTimer = setTimeout(() => { if (lastSt) render(lastSt); }, 150); });

// Position de chaque icône (pour l'effet Génie : la fenêtre est aspirée dans SON icône)
let lastRects = '';
function reportRects() {
  const rect = (el) => { const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) }; };
  const cells = [...document.querySelectorAll('#pins .cell, #running .cell')].map((c) => ({ key: c.dataset.key, ...rect(c) }));
  const more = $('more').hidden ? null : rect($('more'));
  const data = { cells, more, hidden: overflowKeys };
  const sig = JSON.stringify(data);
  if (sig !== lastRects) { lastRects = sig; api.dockRects(data); }
}

// Largeur réelle du contenu, renvoyée dès qu'elle change (batterie, heure, icônes…)
let lastW = 0;
function reportWidth() {
  const d = $('dock');
  d.style.minWidth = '0';
  const w = Math.ceil(d.scrollWidth) + 2;
  d.style.minWidth = '';
  if (Math.abs(w - lastW) > 1) { lastW = w; api.dockWidth(w); }
}
new ResizeObserver(() => { reportWidth(); requestAnimationFrame(reportRects); }).observe($('dock'));
setInterval(reportWidth, 1000);

api.onDock(render);
$('start').addEventListener('click', () => api.dockStart(false));
$('start').addEventListener('contextmenu', (e) => { e.preventDefault(); api.dockStart(true); });
$('add').addEventListener('click', () => api.dockAddPin());
$('more').addEventListener('click', () => {
  const r = $('more').getBoundingClientRect();
  api.dockOverflow(overflowKeys, { x: r.x, y: r.y, width: r.width, height: r.height });
});

// Glisser-déposer : réordonner les épingles, ou ajouter un .exe / raccourci depuis l'Explorateur
const dock = $('dock');
dock.addEventListener('dragover', (e) => { e.preventDefault(); dock.classList.add('drop'); });
dock.addEventListener('dragleave', () => dock.classList.remove('drop'));
dock.addEventListener('drop', (e) => {
  e.preventDefault();
  dock.classList.remove('drop');
  const pinId = e.dataTransfer.getData('application/x-island-pin');
  if (pinId) {
    const target = e.target.closest('.cell[data-pin]');
    const ids = [...$('pins').children].map((c) => c.dataset.pin).filter((id) => id !== pinId);
    const at = target ? ids.indexOf(target.dataset.pin) : ids.length;
    ids.splice(at < 0 ? ids.length : at, 0, pinId);
    api.dockReorder(ids);
    return;
  }
  const paths = [...e.dataTransfer.files].map((f) => api.pathForFile(f)).filter(Boolean);
  if (paths.length) api.dockDropFiles(paths);
});

// ================= Zone système =================
$('peek').addEventListener('click', () => api.dockSys('peek'));
$('quick').addEventListener('click', () => api.dockSys('quick'));
$('quick').addEventListener('contextmenu', (e) => { e.preventDefault(); api.dockSys('quickWindows'); });
$('bat').addEventListener('click', () => api.dockSys('quick'));
$('clock').addEventListener('click', () => api.dockSys('notif'));
$('desk').addEventListener('click', () => api.dockSys('desktop'));

// Icônes de la zone système (dessinées selon l'état réel)
const NET_ICONS = {
  wifi: '<path d="M2 8.8a15 15 0 0 1 20 0M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0"/><circle cx="12" cy="19.5" r="1" fill="currentColor"/>',
  wifiLimited: '<path d="M2 8.8a15 15 0 0 1 20 0M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0"/><circle cx="12" cy="19.5" r="1" fill="currentColor"/><circle class="warn" cx="19.5" cy="18.5" r="3.5"/>',
  ethernet: '<rect x="4" y="4" width="16" height="12" rx="2"/><path d="M8 20h8M12 16v4M8 9v3M12 9v3M16 9v3"/>',
  ethernetLimited: '<rect x="4" y="4" width="16" height="12" rx="2"/><path d="M8 20h8M12 16v4M8 9v3M12 9v3M16 9v3"/><circle class="warn" cx="19.5" cy="18.5" r="3.5"/>',
  none: '<path d="M2 8.8a15 15 0 0 1 20 0M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0" opacity=".35"/><path d="M3 3l18 18"/>'
};
const VOL_BASE = '<path d="M4 9v6h4l5 4V5L8 9z"/>';
const VOL_ICONS = {
  mute: VOL_BASE + '<path d="M16 9l5 6M21 9l-5 6"/>',
  low: VOL_BASE + '<path d="M16.5 10a3 3 0 0 1 0 4"/>',
  mid: VOL_BASE + '<path d="M16.5 8.5a5 5 0 0 1 0 7"/>',
  high: VOL_BASE + '<path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/>'
};
let sysState = { battery: null, volume: -1, mute: false, net: null };

function renderSys(st) {
  if (st) sysState = { ...sysState, ...st };
  const s = sysState;

  // Réseau : état réel (hors ligne, sans Internet, Wi-Fi, câble)
  const n = s.net;
  let netKey = 'wifi';
  let netTitle = 'Réseau';
  if (n) {
    if (n.type === 'none') { netKey = 'none'; netTitle = 'Hors ligne'; }
    else if (n.type === 'unknown') { netKey = 'wifi'; netTitle = 'Connecté'; }
    else if (n.type === 'ethernet') { netKey = n.internet ? 'ethernet' : 'ethernetLimited'; netTitle = `Câble · ${n.name}`; }
    else { netKey = n.internet ? 'wifi' : 'wifiLimited'; netTitle = `Wi-Fi · ${n.name}`; }
    if (n.type !== 'none' && n.type !== 'unknown' && !n.internet) netTitle += ' · pas d\'accès à Internet';
  } else if (!navigator.onLine) { netKey = 'none'; netTitle = 'Hors ligne'; }
  $('net-icon').innerHTML = NET_ICONS[netKey];

  // Son : niveau réel du volume de Windows
  let volKey = 'high';
  let volTitle = 'Volume';
  if (s.volume >= 0) {
    volKey = s.mute || s.volume === 0 ? 'mute' : s.volume < 34 ? 'low' : s.volume < 67 ? 'mid' : 'high';
    volTitle = s.mute ? 'Son coupé' : `Volume ${s.volume} %`;
  }
  $('vol-icon').innerHTML = VOL_ICONS[volKey];
  $('quick').title = `${netTitle}\n${volTitle}\nClic : centre de contrôle · clic droit : réglages Windows · molette : volume · clic du milieu : muet`;
  renderBattery();
}
api.onDockSys(renderSys);

// Molette sur Wi-Fi / son : volume +/- ; clic du milieu : couper le son
$('quick').addEventListener('wheel', (e) => {
  e.preventDefault();
  api.dockVolume({ delta: e.deltaY < 0 ? 4 : -4 });
}, { passive: false });
$('quick').addEventListener('auxclick', (e) => { if (e.button === 1) api.dockVolume({ mute: true }); });

function tick() {
  const now = new Date();
  $('clk-time').textContent = now.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  $('clk-date').textContent = now.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' });
}
tick();
setInterval(tick, 1000);

// Batterie : affichée même branchée ; couleur selon le niveau
let bat = null;
function renderBattery() {
  const b = bat;
  // PC fixe (pas de batterie) : rien à afficher
  if (!b || sysState.battery === false) { $('bat').hidden = true; return; }
  $('bat').hidden = false;
  const pct = Math.round(b.level * 100);
  $('bat-pct').textContent = pct + ' %';
  $('bat-fill').setAttribute('width', String(Math.max(1.5, 16 * b.level)));
  const c = $('bat').classList;
  c.toggle('charging', b.charging);
  c.toggle('full', b.charging);
  c.toggle('low', !b.charging && pct <= 15);
  c.toggle('mid', !b.charging && pct > 15 && pct <= 30);
  $('bat').title = `Batterie ${pct} %` + (b.charging ? (pct >= 100 ? ' · branchée, chargée' : ' · en charge') : '');
}
if (navigator.getBattery) {
  navigator.getBattery().then((b) => {
    bat = b;
    ['levelchange', 'chargingchange', 'chargingtimechange', 'dischargingtimechange'].forEach((ev) => b.addEventListener(ev, renderBattery));
    renderBattery();
  }).catch(() => {});
}
window.addEventListener('online', () => renderSys());
window.addEventListener('offline', () => renderSys());
renderSys();

// ================= Widget de gauche (mode pleine largeur) =================
const WX = [
  [[0], 'Ciel dégagé', '☀️', '🌙'], [[1], 'Plutôt dégagé', '🌤️', '🌙'], [[2], 'Partiellement nuageux', '⛅', '☁️'],
  [[3], 'Couvert', '☁️', '☁️'], [[45, 48], 'Brouillard', '🌫️', '🌫️'], [[51, 53, 55, 56, 57], 'Bruine', '🌦️', '🌧️'],
  [[61, 63, 65, 66, 67], 'Pluie', '🌧️', '🌧️'], [[71, 73, 75, 77, 85, 86], 'Neige', '❄️', '❄️'],
  [[80, 81, 82], 'Averses', '🌦️', '🌧️'], [[95, 96, 99], 'Orage', '⛈️', '⛈️']
];
const RING_W = 2 * Math.PI * 16;
const mmssW = (s) => Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
let widgetKind = null;

api.onDockWidget((w) => {
  const el = $('wg');
  widgetKind = w.kind;
  el.className = 'wg ' + w.kind;
  if (w.kind === 'music') {
    el.classList.toggle('playing', !!w.playing);
    el.classList.toggle('has-art', !!w.thumb);
    if (w.thumb) $('wg-img').src = w.thumb; else $('wg-img').removeAttribute('src');
    $('wg-ico').textContent = '♪';
    $('wg-title').textContent = w.title || 'Sans titre';
    $('wg-sub').textContent = w.artist || '';
    el.title = w.playing ? 'Clic : pause' : 'Clic : lecture';
  } else if (w.kind === 'timer') {
    el.classList.toggle('break', w.phase === 'break');
    el.classList.toggle('paused', !w.running);
    $('wg-prog').style.strokeDashoffset = String(RING_W * (1 - w.remaining / Math.max(1, w.total)));
    $('wg-title').textContent = mmssW(w.remaining);
    $('wg-sub').textContent = (w.phase === 'break' ? 'Pause' : 'Concentration') + (w.running ? '' : ' · en pause');
    el.title = 'Minuteur Focus · clic : pause / reprendre';
  } else {
    // Météo (quand rien ne joue)
    const info = WX.find((x) => x[0].includes(w.code));
    $('wg-ico').textContent = info ? (w.day === false ? info[3] : info[2]) : '🌡️';
    $('wg-title').textContent = Number.isFinite(w.temp) ? `${w.temp}° · ${info ? info[1] : ''}` : 'Météo…';
    $('wg-sub').textContent = w.place ? `${w.place}` + (Number.isFinite(w.feels) ? ` · ressenti ${w.feels}°` : '') : '';
    el.title = 'Météo';
  }
});
$('wg').addEventListener('click', () => {
  if (widgetKind === 'music') api.sideCmd({ media: 'toggle' });
  else if (widgetKind === 'timer') api.sideCmd({ timer: 'toggle' });
});

// Flèche de mise à jour : un clic cherche → télécharge → propose d'installer
const upd = { st: 'idle', ver: null, pct: 0, asked: false, t: null };
function updShow() {
  const b = $('dock-upd'), t = $('dock-upd-txt');
  const set = (cls, txt, title) => {
    b.className = 'sbtn dock-upd' + (cls ? ' ' + cls : '');
    t.hidden = !txt; t.textContent = txt || '';
    b.title = title;
    b.disabled = cls === 'busy';
    if (api.dockRefit) api.dockRefit(); else window.dispatchEvent(new Event('resize'));
  };
  clearTimeout(upd.t);
  const later = () => { upd.t = setTimeout(() => { upd.asked = false; upd.st = 'idle'; updShow(); }, 4000); };
  switch (upd.st) {
    case 'ready': return set('ready', `Installer ${upd.ver || ''}`.trim(), `Island ${upd.ver || ''} est prête : clique pour l'installer (Island se relance tout seul)`);
    case 'installing': return set('busy', 'Installation…', 'Island va se fermer puis se relancer');
    case 'checking': return set(upd.asked ? 'spin' : '', upd.asked ? 'Recherche…' : '', 'Recherche d\'une mise à jour…');
    case 'downloading': return set('dl', `${upd.ver || ''} · ${upd.pct} %`, `Téléchargement de la version ${upd.ver || ''} : ${upd.pct} %`);
    case 'none': if (upd.asked) { set('ok', 'À jour', 'Island est à jour'); return later(); } break;
    case 'error': if (upd.asked) { set('err', 'Échec', 'Impossible de vérifier (connexion ?) : clique pour réessayer'); return later(); } break;
    case 'dev': if (upd.asked) { set('err', 'Mode dev', 'Pas de mise à jour en mode développement'); return later(); } break;
  }
  set('', '', 'Rechercher une mise à jour d\'Island');
}
$('dock-upd').addEventListener('click', () => {
  if (upd.st === 'installing') return;
  if (upd.st === 'ready') {
    upd.st = 'installing'; updShow();
    api.appAction('install-update');
    // Toujours là au bout de 15 s : on permet de réessayer
    setTimeout(() => { if (upd.st === 'installing') { upd.st = 'ready'; updShow(); } }, 15000);
    return;
  }
  if (upd.st === 'downloading') return;
  upd.asked = true; upd.st = 'checking'; updShow();
  api.appAction('check-updates');
});
if (api.onUpdate) api.onUpdate((v) => { if (!v) return; upd.ver = v; if (upd.st !== 'installing') upd.st = 'ready'; updShow(); });
if (api.onUpdateStatus) api.onUpdateStatus((st) => {
  if (upd.st === 'installing' || (upd.st === 'ready' && st !== 'ready')) return;
  if (st === 'ready') return;          // la version arrive par onUpdate
  upd.st = st; updShow();
});
if (api.onUpdateProgress) api.onUpdateProgress((p) => {
  if (!p || upd.st === 'ready' || upd.st === 'installing') return;
  upd.st = 'downloading'; upd.ver = p.version || upd.ver; upd.pct = p.percent || 0; updShow();
});
if (api.appInfo) api.appInfo().then((i) => {
  if (!i) return;
  if (i.updateReady) { upd.ver = i.updateReady; upd.st = 'ready'; }
  else if (i.update === 'downloading' && i.updateProgress) { upd.st = 'downloading'; upd.ver = i.updateProgress.version; upd.pct = i.updateProgress.percent || 0; }
  updShow();
}).catch(() => { });
