// Dock Island : barre des tâches en verre, flottante et arrondie.
// - applis épinglées (importées de la barre Windows au premier lancement)
// - fenêtres ouvertes (via taskbar.ps1)
// - remplace la barre des tâches de Windows (cachée, remise comme avant en quittant)
const { app, BrowserWindow, screen, ipcMain, Menu, shell, nativeImage, dialog, net } = require('electron');
const { spawn } = require('child_process');
const readline = require('readline');
const fs = require('fs');
const path = require('path');

const SCRIPT = path.join(__dirname, 'taskbar.ps1').replace('app.asar', 'app.asar.unpacked');
const PINNED_DIR = path.join(process.env.APPDATA || '', 'Microsoft', 'Internet Explorer', 'Quick Launch', 'User Pinned', 'TaskBar');

const SIZES = { small: 40, medium: 48, large: 56 };   // hauteur d'une case d'icône
const system = require('./system');
const isFull = () => settings.get('dock.layout') === 'full';

let settings = null;
let log = console.log;
let win = null;
let overflowWin = null;     // panneau des applis en trop (bouton ⋯)
let sideWin = null;         // îlot à gauche du dock (musique, minuteur)
let launcherWin = null;     // menu Démarrer Island (bouton grille, touche Windows)
let ccWin = null;           // centre de contrôle (Wi-Fi / son)
const cc = { brightness: -1, bt: 'none', saver: -1, dark: false, note: '' };
let apps = null;            // [{ name, id }] applis du menu Démarrer
const appIcons = new Map(); // id -> icône (data URL), gardées sur le disque
const side = { media: null, thumb: null, thumbKey: '', timer: null, width: 220 };
let proc = null;
let stopping = false;
let windows = [];       // fenêtres ouvertes
let pins = [];          // [{ id, name, path (exe ou .lnk), exe (cible) }]
const icons = new Map();
const windowIcons = new Map();   // icône réelle des fenêtres ouvertes, par programme
const shellIcons = new Map();    // icône donnée par Windows pour un raccourci / fichier (null = demandée)
let hiddenForFullscreen = false;
let peeking = false;
// Zone système : batterie présente ?, volume, réseau
const sys = { battery: null, volume: -1, mute: false, net: null };
let lastBounds = '';

const pinsFile = () => path.join(app.getPath('userData'), 'dock.json');
const norm = (p) => (p || '').toLowerCase();
// PowerShell envoie un objet seul (pas une liste) quand il n'y a qu'un élément
const asList = (v) => (Array.isArray(v) ? v : v ? [v] : []);

// ---------- Applis épinglées ----------
// À chaque démarrage, le dock relit les épingles de la barre Windows (dans son ordre, applis du
// Store comprises) et suit ce qui a changé côté Windows depuis la dernière fois, sans toucher
// à ce que tu as rangé toi-même dans le dock.
const winPinsFile = () => path.join(app.getPath('userData'), 'dock-winpins.json');
function loadPins() {
  let saved = null;
  try { saved = JSON.parse(fs.readFileSync(pinsFile(), 'utf8')); } catch { }
  const fromWin = readWindowsPins();
  if (!Array.isArray(saved)) {
    pins = importWindowsPins(fromWin);
  } else {
    // Les raccourcis sont relus à chaque démarrage (cible et icône à jour)
    pins = saved.map((p) => (/\.lnk$/i.test(p.path || '') ? { ...p, ...resolve(p.path) } : p));
    syncWindowsPins(fromWin);
  }
  try { fs.writeFileSync(winPinsFile(), JSON.stringify(fromWin.map((e) => e.key))); } catch { }
  fixExplorerPins();
  savePins();
}

// L'Explorateur de fichiers arrive sous plusieurs formes (raccourci, identifiant « Microsoft.Windows.Explorer »,
// explorer.exe ajouté par Island) : une seule épingle, reconnue par son identifiant, qui prend aussi Fichiers Island
const EXPLORER_ID = 'Microsoft.Windows.Explorer';
const isExplorerPin = (p) => /(^|\\)explorer\.exe$/i.test(p.exe || '') || norm(p.appId) === norm(EXPLORER_ID) || norm(p.aumid) === norm(EXPLORER_ID)
  || /^(file explorer|explorateur( de fichiers)?)\.lnk$/i.test(path.basename(p.path || ''));
function fixExplorerPins() {
  if (process.platform !== 'win32') return;
  const explorer = path.join(process.env.WINDIR || 'C:\\Windows', 'explorer.exe');
  let first = null;
  pins = pins.filter((p) => {
    if (!isExplorerPin(p)) return true;
    if (first) { if (p.winKey && !first.winKey) first.winKey = p.winKey; return false; }   // doublon
    first = p;
    p.exe = explorer;
    p.aumid = EXPLORER_ID;
    if (!/\.lnk$/i.test(p.path || '')) p.path = explorer;
    delete p.appId;
    p.name = 'Explorateur de fichiers';
    return true;
  });
}

// Épingles de la barre Windows, dans l'ordre de la barre :
// raccourcis du dossier « User Pinned\TaskBar » + applis du Store, ordre lu dans le registre (Taskband)
function readWindowsPins() {
  if (process.platform !== 'win32') return [];
  let files = [];
  try { files = fs.readdirSync(PINNED_DIR).filter((f) => /\.lnk$/i.test(f)); } catch { }
  let text = '', half = 0;
  try {
    const out = require('child_process').execFileSync('reg.exe',
      ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Taskband', '/v', 'Favorites'],
      { encoding: 'utf8', windowsHide: true, timeout: 4000 });
    const m = out.match(/REG_BINARY\s+([0-9A-F]+)/i);
    if (m) {
      const buf = Buffer.from(m[1], 'hex');
      // Textes en UTF-16 : on lit aux deux alignements possibles
      const a = buf.toString('utf16le');
      half = a.length;
      text = a + '\u0000' + buf.subarray(1).toString('utf16le');
    }
  } catch { }
  const low = text.toLowerCase();
  const at = (i) => (i < 0 ? -1 : i > half ? i - half - 1 : i);   // position dans le registre (quel que soit l'alignement)
  const list = files.map((f) => ({ kind: 'lnk', key: 'lnk:' + f.toLowerCase(), path: path.join(PINNED_DIR, f), pos: at(low.indexOf(f.toLowerCase())) }));
  const seen = new Set();
  const re = /([A-Za-z0-9][A-Za-z0-9.\-]*_[a-z0-9]{13}![A-Za-z0-9.\-_]+)/g;
  let m;
  while ((m = re.exec(text))) {
    const id = m[1];
    if (seen.has(id.toLowerCase())) continue;
    seen.add(id.toLowerCase());
    list.push({ kind: 'uwp', key: 'uwp:' + id.toLowerCase(), appId: id, pos: at(m.index) });
  }
  // Ordre de la barre ; ce qui n'est pas trouvé dans le registre va à la fin
  list.sort((a, b) => (a.pos < 0 ? 1e9 : a.pos) - (b.pos < 0 ? 1e9 : b.pos));
  return list;
}
function pinFromWin(e) {
  if (e.kind === 'lnk') return { ...makePin(e.path), winKey: e.key };
  const known = (apps || []).find((a) => a.id === e.appId);
  const guess = e.appId.split('!')[0].replace(/_[a-z0-9]{13}$/, '').split('.').pop().replace(/([a-z])([A-Z])/g, '$1 $2');
  return { id: Date.now() + Math.random(), name: known ? known.name : guess, appId: e.appId,
    path: 'shell:AppsFolder\\' + e.appId, exe: exeOfApp(e.appId), icon: '', winKey: e.key };
}
const samePin = (p, e) => p.winKey === e.key || (e.kind === 'lnk' ? norm(p.path) === norm(e.path) : norm(p.appId) === norm(e.appId));
function syncWindowsPins(fromWin) {
  let before = null;
  try { before = new Set(JSON.parse(fs.readFileSync(winPinsFile(), 'utf8'))); } catch { }
  const now = new Set(fromWin.map((e) => e.key));
  // Les épingles venant de Windows sont reconnues (même celles importées par une ancienne version)
  for (const p of pins) { const e = fromWin.find((x) => samePin(p, x)); if (e) p.winKey = e.key; }
  // Retirées de la barre Windows depuis la dernière fois : retirées du dock aussi
  if (before) {
    const gone = pins.filter((p) => p.winKey && before.has(p.winKey) && !now.has(p.winKey));
    if (gone.length) { pins = pins.filter((p) => !gone.includes(p)); log('[dock] retirées comme dans la barre Windows :', gone.map((p) => p.name).join(', ')); }
  }
  // Nouvelles dans la barre Windows (ou jamais importées) : ajoutées à la même place que chez Windows
  const added = [];
  fromWin.forEach((e, i) => {
    if (before && before.has(e.key)) return;
    if (pins.some((p) => samePin(p, e))) return;
    const pin = pinFromWin(e);
    // juste après l'épingle Windows qui la précède, sinon à la fin
    let at = pins.length;
    for (let j = i - 1; j >= 0; j--) { const k = pins.findIndex((p) => p.winKey === fromWin[j].key); if (k >= 0) { at = k + 1; break; } }
    pins.splice(at, 0, pin);
    added.push(pin.name);
  });
  if (added.length) log('[dock] ajoutées depuis la barre Windows :', added.join(', '));
  fixExplorerPins();
}
function savePins() { try { fs.writeFileSync(pinsFile(), JSON.stringify(pins, null, 2)); } catch { } }

function resolve(p) {
  if (/\.lnk$/i.test(p) && process.platform === 'win32') {
    try {
      const l = shell.readShortcutLink(p);
      // Applis qui passent par un lanceur (Discord, Teams…) : « Update.exe --processStart Discord.exe »
      const ps = /--processStart\s+"?([^"\s]+\.exe)/i.exec(l.args || '');
      return { exe: l.target || '', icon: l.icon || '', iconIndex: Number.isFinite(l.iconIndex) ? l.iconIndex : 0, match: ps ? ps[1].toLowerCase() : '',
        aumid: l.appUserModelId || '' };
    } catch { }
  }
  return { exe: p, icon: '', iconIndex: 0 };
}

function makePin(p) {
  const r = resolve(p);
  return { id: Date.now() + Math.random(), name: path.basename(p).replace(/\.(lnk|exe)$/i, ''), path: p, ...r };
}

function importWindowsPins(fromWin) {
  const list = (fromWin || readWindowsPins()).map(pinFromWin);
  // L'Explorateur de fichiers n'est souvent pas dans ce dossier : on l'ajoute en premier
  const explorer = path.join(process.env.WINDIR || 'C:\\Windows', 'explorer.exe');
  if (process.platform === 'win32' && !list.some((p) => norm(p.exe).endsWith('explorer.exe') || isExplorerPin(p))) {
    list.unshift({ ...makePin(explorer), name: 'Explorateur de fichiers' });
  }
  log('[dock]', list.length, 'appli(s) épinglée(s) importée(s) depuis la barre Windows');
  return list;
}

// Meilleure icône disponible :
// 1. celle de la fenêtre ouverte  2. celle que Windows donne pour le raccourci
// 3. celle du programme (.exe)    sinon : une lettre
async function bestIcon(exe, shortcut, pin) {
  const w = windowIcons.get(norm(exe));
  if (w) return w;
  if (shortcut) {
    const sh = shellIcons.get(shortcut);
    if (sh) return sh;
    if (!shellIcons.has(shortcut)) {
      // Sans flèche de raccourci : d'abord l'icône désignée par le raccourci, puis le programme
      const sources = [];
      if (pin && pin.icon && !/\.lnk$/i.test(pin.icon)) sources.push({ path: pin.icon, index: pin.iconIndex || 0 });
      if (exe) sources.push({ path: exe, index: 0 });
      sources.push({ path: shortcut, index: 0 });
      askShellIcons([{ key: shortcut, sources }]);
    }
  }
  // Electron ne sait lire correctement que l'icône d'un .exe (pas celle d'un raccourci)
  if (exe && /\.exe$/i.test(exe)) return iconFor(exe);
  return null;
}

let iconQueue = [];
let iconTimer = null;
function askShellIcons(items) {
  for (const it of items) { shellIcons.set(it.key, null); iconQueue.push(it); }
  clearTimeout(iconTimer);
  iconTimer = setTimeout(() => {
    if (iconQueue.length) send({ cmd: 'icons', items: iconQueue });
    iconQueue = [];
  }, 100);
}

async function iconFor(p) {
  if (!p) return null;
  if (icons.has(p)) return icons.get(p);
  let url = null;
  try {
    const img = await app.getFileIcon(p, { size: 'large' });
    if (!img.isEmpty()) url = img.toDataURL();
  } catch { }
  icons.set(p, url);
  return url;
}

// ---------- Ce que le dock affiche ----------
// Une fenêtre appartient-elle à cette épingle ? (même programme, lanceur, ou appli du Store)
const GENERIC_EXE = new Set(['update.exe', 'launcher.exe', 'app.exe', 'electron.exe', 'java.exe', 'javaw.exe', 'python.exe',
  'pythonw.exe', 'cmd.exe', 'powershell.exe', 'rundll32.exe', 'dllhost.exe', 'applicationframehost.exe', 'chrome_proxy.exe',
  'brave_proxy.exe', 'msedge_proxy.exe']);
function pinMatches(p, w) {
  const we = norm(w.exe);
  if (!we) return false;
  if (p.exe && norm(p.exe) === we) return true;
  const wb = path.basename(we);
  if (p.match && wb === p.match) return true;
  const pb = path.basename(norm(p.exe));
  if (pb && !GENERIC_EXE.has(pb) && pb === wb) return true;
  // Appli du Store : « Nom_Éditeur!App » -> dossier « Nom_version_archi__Éditeur »
  if (p.appId && p.appId.includes('!')) {
    const fam = p.appId.split('!')[0].toLowerCase();
    const i = fam.lastIndexOf('_');
    if (i > 0 && we.includes('\\' + fam.slice(0, i) + '_') && we.includes('__' + fam.slice(i + 1))) return true;
  }
  return false;
}

// Appli web installée depuis un navigateur (YouTube depuis Brave…) : identifiant « …_crx_… »
const isWebApp = (w) => /_crx_/i.test(w.aumid || '');
// Appli du Store (« Famille_éditeur!App ») : reconnue par son identifiant, icône lue dans l'appli
const isPkgApp = (w) => /![^!]+$/.test(w.aumid || '') && !isWebApp(w);
const pinAumid = (p) => norm(p.aumid || (p.appId && (p.appId.includes('_crx_') || p.appId.includes('!')) ? p.appId : '') || '');
function pkgIcon(aumid) {
  if (!aumid) return null;
  for (const [k, v] of appIcons) if (v && norm(k) === norm(aumid)) return v;
  if (!appIcons.has(aumid)) { appIcons.set(aumid, null); send({ cmd: 'appicons', ids: [aumid] }); }
  return null;
}
const pkgName = (aumid) => { const a = (apps || []).find((x) => norm(x.id) === norm(aumid)); return a ? a.name : null; };
async function state() {
  const items = [];
  const used = new Set();
  // 1) Même identifiant d'appli que l'épingle : c'est forcément elle (comme la barre Windows)
  const byAumid = new Map();
  for (const p of pins) {
    const id = pinAumid(p);
    if (!id) continue;
    for (const w of windows) if (!used.has(w.hwnd) && norm(w.aumid) === id) { used.add(w.hwnd); if (!byAumid.has(p.id)) byAumid.set(p.id, []); byAumid.get(p.id).push(w); }
  }
  for (const p of pins) {
    // 2) Sinon par programme… sauf les applis web, qui ne vont jamais dans l'icône du navigateur
    // (une épingle d'appli web ne prend que ses propres fenêtres, jamais celles du navigateur)
    const webPin = /_crx_/i.test(pinAumid(p));
    const wins = (byAumid.get(p.id) || []).concat(webPin ? [] : windows.filter((w) => !used.has(w.hwnd) && !isWebApp(w) && pinMatches(p, w)));
    wins.forEach((w) => used.add(w.hwnd));
    items.push({
      key: 'pin:' + p.id, pinId: p.id, name: p.name, pinned: true,
      icon: (p.appId && (appIcons.get(p.appId) || (p.appId.includes('!') && pkgIcon(p.appId)))) || await bestIcon(p.exe, p.appId ? null : p.path, p),
      windows: wins.map(slim), active: wins.some((w) => w.active)
    });
  }
  // Fenêtres ouvertes d'applis non épinglées, regroupées par programme
  const groups = new Map();
  for (const w of windows) {
    if (used.has(w.hwnd)) continue;
    const k = isWebApp(w) || isPkgApp(w) ? 'aumid:' + norm(w.aumid) : norm(w.exe) || 'hwnd:' + w.hwnd;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(w);
  }
  for (const [k, wins] of groups) {
    const exe = wins[0].exe;
    const web = k.startsWith('aumid:');
    const pkg = web && isPkgApp(wins[0]);
    items.push({
      key: 'run:' + k, exe,
      name: pkg ? (pkgName(wins[0].aumid) || wins[0].title) : web ? (wins[0].title.split(/ [-–—] /).pop() || wins[0].title) : exe ? path.basename(exe).replace(/\.exe$/i, '') : wins[0].title, pinned: false,
      icon: (pkg && pkgIcon(wins[0].aumid)) || (web && windowIcons.get(k)) || await bestIcon(exe, null), windows: wins.map(slim), active: wins.some((w) => w.active)
    });
  }
  return {
    items, size: settings.get('dock.size'), style: settings.get('dock.style'),
    replace: settings.get('dock.replace'), maxSlots: maxSlots(), sys, startButton: settings.get('dock.startButton'),
    layout: settings.get('dock.layout')
  };
}
const slim = (w) => ({ hwnd: w.hwnd, title: w.title, minimized: w.minimized, active: w.active });

let lastItems = [];     // dernières cases envoyées (pour retrouver ce qui a été cliqué)
async function push() {
  if (!win || win.isDestroyed()) return;
  const st = await state();
  lastItems = st.items;
  win.webContents.send('dock:state', st);
  // Le panneau ⋯ suit en direct (signes « ouverte », nouvelles fenêtres…)
  if (overflowWin && !overflowWin.isDestroyed() && overflowKeysOpen.length) {
    overflowWin.webContents.send('dock:overflowItems', { items: lastItems.filter((i) => overflowKeysOpen.includes(i.key)), size: settings.get('dock.size') });
  }
  // L'aperçu ouvert suit aussi (fenêtre fermée, titre changé…)
  if (pv) showPreview(pv.key, pv.anchor);
  sendGenieTargets();
}

// ---------- Nombre d'applis visibles (comme Windows : au-delà, bouton ⋯) ----------
function maxSlots() {
  const chosen = settings.get('dock.maxApps');
  if (chosen) return chosen;
  // Automatique : ce qui tient dans 70 % de la largeur de l'écran, une fois retirés
  // Démarrer, la zone système et les boutons + / ⋯
  const d = screen.getPrimaryDisplay();
  const cell = (SIZES[settings.get('dock.size')] || SIZES.medium) + 4;
  if (isFull()) {
    // Pleine largeur : le centre doit laisser la place au widget (gauche) et au système (droite), de chaque côté
    const sideZone = Math.max(330, 290);
    const free = d.bounds.width - 2 * sideZone - cell * 3 - 40;
    return Math.max(4, Math.min(24, Math.floor(free / cell)));
  }
  const fixed = 380 + cell * 3 + (settings.get('dock.side') ? 250 : 0);   // + place de l'îlot
  return Math.max(4, Math.min(24, Math.floor((d.workArea.width * 0.7 - fixed) / cell)));
}

// ---------- Effet Génie : où est l'icône de chaque fenêtre ----------
let cellRects = null;                 // positions des icônes dans le dock (envoyées par l'interface)
let genieSig = '';
function toPhys(r) {
  // Rectangle en points d'écran -> pixels réels (mise à l'échelle comprise)
  try { if (screen.dipToScreenRect) return screen.dipToScreenRect(win, r); } catch { }
  const s = screen.getDisplayMatching(r).scaleFactor || 1;
  return { x: Math.round(r.x * s), y: Math.round(r.y * s), width: Math.round(r.width * s), height: Math.round(r.height * s) };
}
let genieTimer = null;
function sendGenieTargets() {
  clearTimeout(genieTimer);
  genieTimer = setTimeout(() => {
    if (!win || win.isDestroyed() || !cellRects) return;
    const b = win.getBounds();
    const abs = (r) => { const p = toPhys({ x: b.x + r.x, y: b.y + r.y, width: r.width, height: r.height }); return [p.x, p.y, p.x + p.width, p.y + p.height]; };
    const data = [];
    const add = (key, box) => { const it = lastItems.find((i) => i.key === key); if (it) for (const w of it.windows) data.push(w.hwnd, ...box); };
    for (const c of cellRects.cells || []) add(c.key, abs(c));
    if (cellRects.more) { const box = abs(cellRects.more); for (const k of cellRects.hidden || []) add(k, box); }
    const fallback = abs({ x: b.width / 2 - 20, y: 6, width: 40, height: 40 });
    const sig = JSON.stringify([data, fallback]);
    if (sig === genieSig) return;
    genieSig = sig;
    send({ cmd: 'genieTargets', data, fallback });
  }, 80);
}
ipcMain.on('dock:rects', (e, r) => { if (win && e.sender === win.webContents) { cellRects = r; sendGenieTargets(); } });

// ---------- Aperçu des fenêtres au survol (comme Windows) ----------
let previewWin = null;
let pv = null;                         // { key, anchor, sig }
let hoverTimer = null, pvPoll = null, pvOut = 0;
const PV = { w: 214, h: 150, gap: 8, pad: 10, max: 6 };
function hidePreview() {
  clearTimeout(hoverTimer);
  clearInterval(pvPoll); pvPoll = null;
  pv = null;
  send({ cmd: 'preview', slots: [] });
  if (previewWin && !previewWin.isDestroyed()) previewWin.hide();
}
function ensurePreviewWin() {
  if (previewWin && !previewWin.isDestroyed()) return previewWin;
  previewWin = new BrowserWindow({
    width: 300, height: 170, frame: false, transparent: true, resizable: false, movable: false,
    minimizable: false, maximizable: false, skipTaskbar: true, alwaysOnTop: true, show: false,
    hasShadow: false, focusable: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false }
  });
  previewWin.setAlwaysOnTop(true, 'pop-up-menu');
  previewWin.loadFile(path.join(__dirname, 'dock-preview.html'));
  previewWin.on('closed', () => { previewWin = null; });
  return previewWin;
}
function showPreview(key, anchor) {
  if (!settings.get('dock.previews')) return;
  const it = lastItems.find((i) => i.key === key);
  if (!it || !it.windows.length) { hidePreview(); return; }
  const wins = it.windows.slice(0, PV.max);
  const sig = key + JSON.stringify(wins);
  if (pv && pv.sig === sig && previewWin && previewWin.isVisible()) { pv.anchor = anchor; return; }
  const n = wins.length;
  const W = n * PV.w + (n - 1) * PV.gap + 2 * PV.pad;
  const H = PV.h + 2 * PV.pad;
  const area = screen.getDisplayMatching(anchor).workArea;
  const bounds = screen.getDisplayMatching(anchor).bounds;
  const x = Math.round(Math.min(Math.max(anchor.x + anchor.width / 2 - W / 2, bounds.x + 6), bounds.x + bounds.width - W - 6));
  const y = Math.round(Math.max(area.y + 4, anchor.y - H - 8));
  const w = ensurePreviewWin();
  w.setBounds({ x, y, width: W, height: H });
  pv = { key, anchor, sig };
  const data = { name: it.name, icon: it.icon, windows: wins };
  const go = () => { if (!pv || pv.key !== key) return; w.webContents.send('preview:data', data); w.showInactive(); };
  if (w.webContents.isLoading()) w.webContents.once('did-finish-load', go); else go();
  // On le ferme quand la souris n'est plus ni sur l'icône ni sur l'aperçu
  if (!pvPoll) pvPoll = setInterval(() => {
    if (!pv || !previewWin || previewWin.isDestroyed()) { hidePreview(); return; }
    const c = screen.getCursorScreenPoint();
    const inR = (r, m) => c.x >= r.x - m && c.x <= r.x + r.width + m && c.y >= r.y - m && c.y <= r.y + r.height + m;
    const pb = previewWin.getBounds();
    const bridge = { x: Math.min(pb.x, pv.anchor.x), y: pb.y + pb.height - 4, width: Math.max(pb.width, pv.anchor.width), height: pv.anchor.y - (pb.y + pb.height) + 8 };
    if (inR(pb, 4) || inR(pv.anchor, 4) || (inR(bridge, 0) && c.x >= pv.anchor.x - 30 && c.x <= pv.anchor.x + pv.anchor.width + 30)) pvOut = 0;
    else if ((pvOut += 100) >= 300) hidePreview();
  }, 100);
}
ipcMain.on('dock:hover', (e, key, r) => {
  const host = BrowserWindow.fromWebContents(e.sender);
  if (!host || host.isDestroyed()) return;
  const b = host.getBounds();
  const anchor = { x: b.x + Math.round(r.x), y: b.y + Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) };
  clearTimeout(hoverTimer);
  // Premier survol : petit délai (comme Windows) ; ensuite on passe d'une icône à l'autre tout de suite
  hoverTimer = setTimeout(() => showPreview(key, anchor), previewWin && previewWin.isVisible() ? 0 : 420);
});
ipcMain.on('dock:hoverOut', () => clearTimeout(hoverTimer));
// L'aperçu a placé ses vignettes : Windows les dessine en direct à ces endroits
ipcMain.on('preview:slots', (e, slots) => {
  if (!previewWin || e.sender !== previewWin.webContents || !pv) return;
  const b = previewWin.getBounds();
  const flat = [];
  for (const s of slots || []) {
    const p = (() => { try { return screen.dipToScreenRect ? screen.dipToScreenRect(previewWin, { x: b.x + s.x, y: b.y + s.y, width: s.width, height: s.height }) : null; } catch { return null; } })()
      || toPhys({ x: b.x + s.x, y: b.y + s.y, width: s.width, height: s.height });
    flat.push(s.hwnd, p.x, p.y, p.x + p.width, p.y + p.height);
  }
  send({ cmd: 'preview', slots: flat });
});
function previewActivate(hwnd) {
  hidePreview();
  send({ cmd: 'activate', hwnd });
  if (overflowWin) closeOverflow();
}
ipcMain.on('preview:action', (_e, what, hwnd) => {
  hwnd = Number(hwnd);
  if (!hwnd || !lastItems.some((i) => i.windows.some((w) => w.hwnd === hwnd))) return;
  if (what === 'activate') previewActivate(hwnd);
  else if (what === 'close') { send({ cmd: 'close', hwnd }); send({ cmd: 'preview', slots: [] }); if (pv) pv.sig = ''; }
});

// ---------- Panneau ⋯ ----------
let overflowKeysOpen = [];
function openOverflow(keys, anchor) {
  closeOverflow();
  if (!win || !keys || !keys.length) return;
  overflowKeysOpen = keys;
  const cell = (SIZES[settings.get('dock.size')] || SIZES.medium) + 6;
  const cols = Math.min(keys.length, 6);
  const rows = Math.ceil(keys.length / cols);
  const w = cols * cell + 24;
  const h = rows * cell + 24;
  const db = win.getBounds();
  const cx = db.x + (anchor ? anchor.x + anchor.width / 2 : db.width / 2);
  const d = screen.getPrimaryDisplay().workArea;
  const x = Math.round(Math.min(Math.max(cx - w / 2, d.x + 8), d.x + d.width - w - 8));
  overflowWin = new BrowserWindow({
    x, y: db.y - h - 8, width: w, height: h,
    frame: false, transparent: true, resizable: false, movable: false, minimizable: false, maximizable: false,
    skipTaskbar: true, alwaysOnTop: true, show: false, hasShadow: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false }
  });
  overflowWin.setAlwaysOnTop(true, 'pop-up-menu');
  overflowWin.loadFile(path.join(__dirname, 'dock-overflow.html'));
  overflowWin.once('ready-to-show', () => {
    if (!overflowWin) return;
    overflowWin.webContents.send('dock:overflowItems', {
      items: lastItems.filter((i) => keys.includes(i.key)), size: settings.get('dock.size')
    });
    overflowWin.show();
    overflowWin.focus();
  });
  overflowWin.on('blur', closeOverflow);   // clic ailleurs : le panneau se ferme
  overflowWin.on('closed', () => { overflowWin = null; });
}
function closeOverflow() {
  if (overflowWin && !overflowWin.isDestroyed()) overflowWin.close();
  overflowWin = null;
  overflowKeysOpen = [];
}

// ---------- Fenêtre du dock ----------
let lastWidth = 0;
let expected = null;   // position voulue du dock (remise en place si quelque chose le déplace)
function place(width) {
  if (!win || win.isDestroyed()) return;
  if (width) lastWidth = width;
  const d = screen.getPrimaryDisplay();
  const cell = SIZES[settings.get('dock.size')] || SIZES.medium;
  const h = cell + 20;
  const margin0 = settings.get('dock.margin');
  // Pleine largeur : toute la largeur de l'écran (avec la même marge sur les côtés)
  const w = isFull() ? d.bounds.width - 2 * Math.max(margin0, 6)
    : Math.min(Math.max(Math.round(lastWidth || 200), 120), d.workArea.width - 40);
  // L'îlot (s'il est affiché) et le dock sont centrés ensemble, sans jamais sortir de l'écran
  const sideW = sideShown && !isFull() ? Math.round(side.width) + 10 : 0;
  const groupX = Math.max(d.bounds.x + 8, Math.round(d.bounds.x + (d.bounds.width - w - sideW) / 2));
  const margin = settings.get('dock.margin');
  // À la place de la barre Windows (bas de l'écran), ou au-dessus si on la garde
  const bottom = settings.get('dock.replace') ? d.bounds.y + d.bounds.height : d.workArea.y + d.workArea.height;
  const b = { x: Math.min(groupX + sideW, d.bounds.x + d.bounds.width - w - 8), y: bottom - h - margin, width: w, height: h };
  if (isFull()) b.x = d.bounds.x + Math.max(margin0, 6);
  expected = b;
  const key = JSON.stringify(b);
  if (key === lastBounds) return;
  lastBounds = key;
  win.setBounds(b);
  placeSide();
  genieSig = '';
  sendGenieTargets();
  lastDockHeight = h + margin;
  reserveSpace(lastDockHeight);
}
let lastDockHeight = 0;

// Réserve la hauteur du dock en bas de l'écran (mode « remplacer la barre Windows »)
let reservedFor = '';
function hwndOf(w) {
  const buf = w.getNativeWindowHandle();
  return buf.length >= 8 ? Number(buf.readBigUInt64LE(0)) : buf.readUInt32LE(0);
}
// Place du dock en bas de l'écran : les fenêtres agrandies s'arrêtent juste au-dessus.
// On s'inscrit auprès de Windows comme une barre des tâches (« AppBar ») sur l'écran du dock,
// avec ses vraies mesures en pixels (mise à l'échelle 100 %, 125 %, 150 %… comprise).
let reservedDip = 0;        // hauteur réservée en bas (en points d'écran), 0 = rien
const appbarFile = () => path.join(app.getPath('userData'), 'appbar.json');
function dockDisplay() { return win && !win.isDestroyed() ? screen.getDisplayMatching(win.getBounds()) : screen.getPrimaryDisplay(); }
function physRect(d) {
  const s = d.scaleFactor || 1;
  return { l: Math.round(d.bounds.x * s), t: Math.round(d.bounds.y * s), r: Math.round((d.bounds.x + d.bounds.width) * s), b: Math.round((d.bounds.y + d.bounds.height) * s) };
}
function reserveSpace(heightDip) {
  if (!win || win.isDestroyed()) return;
  const on = settings.get('dock.replace') && settings.get('dock.reserve') && heightDip > 0;
  const d = dockDisplay();
  const s = d.scaleFactor || 1;
  // Garde-fou : jamais plus de 20 % de l'écran
  const dip = on ? Math.min(Math.round(heightDip), Math.round(d.bounds.height * 0.2)) : 0;
  const px = Math.ceil(dip * s);
  const key = on ? `${hwndOf(win)}:${d.id}:${s}:${px}` : 'off';
  if (key === reservedFor) return;
  reservedFor = key;
  reservedDip = dip;
  if (on) {
    send({ cmd: 'appbar2', on: true, hwnd: hwndOf(win), height: px });
    // On note la fenêtre inscrite : si Island est fermé de force, on l'efface au prochain démarrage
    try {
      const list = new Set(JSON.parse(fs.readFileSync(appbarFile(), 'utf8') || '[]'));
      list.add(hwndOf(win));
      fs.writeFileSync(appbarFile(), JSON.stringify([...list].slice(-10)));
    } catch { try { fs.writeFileSync(appbarFile(), JSON.stringify([hwndOf(win)])); } catch { } }
    log(`[dock] place réservée : ${dip} pt = ${px} px · écran ${d.bounds.width}×${d.bounds.height} pt, échelle ${Math.round(s * 100)} %`);
  } else send({ cmd: 'appbar2', on: false });
}
// Au démarrage : efface les inscriptions laissées par une session précédente
function cleanOldAppBars() {
  let list = [];
  try { list = JSON.parse(fs.readFileSync(appbarFile(), 'utf8') || '[]'); } catch { }
  const mine = win && !win.isDestroyed() ? hwndOf(win) : 0;
  const old = list.filter((h) => h && h !== mine);
  if (old.length) { send({ cmd: 'appbarclean', hwnds: old }); log('[dock] anciennes réservations effacées :', old.length); }
  try { fs.writeFileSync(appbarFile(), JSON.stringify(mine ? [mine] : [])); } catch { }
}
// Vérification régulière : la zone de travail doit finir pile au-dessus du dock.
// 1er essai : on se réinscrit. Si Windows ne suit toujours pas, on règle la zone directement.
let lastFix = 0, fixes = 0;
function checkWorkArea() {
  if (!win || win.isDestroyed() || !reservedDip || Date.now() - lastFix < 2500) return;
  if (fixes >= 6) { if (Date.now() - lastFix > 5 * 60 * 1000) fixes = 0; else return; }
  const d = dockDisplay();
  const want = d.bounds.y + d.bounds.height - reservedDip;
  const got = d.workArea.y + d.workArea.height;
  if (Math.abs(got - want) <= 3 && d.workArea.y === d.bounds.y) { fixes = 0; return; }
  lastFix = Date.now();
  fixes++;
  log(`[dock] zone de travail : bas à ${got} pt au lieu de ${want} pt (${got > want ? 'les fenêtres passent sous le dock' : 'trop de place réservée'}) : correction ${fixes}`);
  if (fixes === 1) { reservedFor = ''; reserveSpace(reservedDip); return; }
  const r = physRect(d);
  send({ cmd: 'workarea', on: true, rect: { ...r, b: r.b - Math.ceil(reservedDip * (d.scaleFactor || 1)) } });
}

let guardTimer = null;
function guardPosition() {
  clearTimeout(guardTimer);
  guardTimer = setTimeout(() => {
    if (!win || win.isDestroyed() || !expected) return;
    const b = win.getBounds();
    if (Math.abs(b.x - expected.x) > 2 || Math.abs(b.y - expected.y) > 2) {
      log('[dock] déplacé par Windows (', b.x, b.y, ') : remis en place');
      win.setBounds(expected);
    }
  }, 150);
}

function createWindow() {
  const acrylic = settings.get('dock.style') === 'acrylic';
  win = new BrowserWindow({
    width: 300, height: 68,
    frame: false,
    transparent: !acrylic,
    backgroundColor: acrylic ? '#00000000' : undefined,
    resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false,
    skipTaskbar: true, alwaysOnTop: true, show: false, hasShadow: acrylic,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false }
  });
  // Flou réel de Windows 11 (si disponible)
  if (acrylic && typeof win.setBackgroundMaterial === 'function') {
    try { win.setBackgroundMaterial('acrylic'); } catch (e) { log('[dock] flou indisponible :', e.message); }
  }
  win.setAlwaysOnTop(true, 'pop-up-menu');
  win.on('moved', guardPosition);
  win.on('move', guardPosition);
  win.loadFile(path.join(__dirname, 'dock.html'));
  win.once('ready-to-show', () => { place(); if (!hiddenForFullscreen) win.showInactive(); push(); updateSide(); });
  win.on('closed', () => { win = null; });
}

// ---------- Pont avec Windows ----------
function send(cmd) {
  if (proc && proc.stdin.writable) proc.stdin.write(JSON.stringify(cmd) + '\n');
}

function startBridge() {
  if (process.platform !== 'win32' || proc) return;
  stopping = false;
  proc = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', SCRIPT,
    '-ParentPid', String(process.pid)], { windowsHide: true });
  readline.createInterface({ input: proc.stdout }).on('line', (line) => {
    let ev;
    try { ev = JSON.parse(line); } catch { return; }
    try { onBridgeEvent(ev); } catch (e) { log('[dock] événement ignoré :', e.message); }
  });
  proc.stderr.on('data', (d) => log('[dock]', d.toString().trim()));
  proc.on('exit', (code) => {
    proc = null;
    if (!stopping) { log('[dock] arrêté (code ' + code + '), relance dans 5 s'); setTimeout(startBridge, 5000); }
  });
}

function onBridgeEvent(ev) {
  {
    if (ev.type === 'ready') {
      log('[dock] actif · barre Windows', ev.autohide ? 'déjà masquée automatiquement' : 'visible', '· batterie :', ev.battery ? 'oui' : 'non');
      sys.battery = !!ev.battery;
      if (settings.get('dock.replace')) send({ cmd: 'replace', on: true });
      send({ cmd: 'winkey', on: !!settings.get('dock.winKey') });
      send({ cmd: 'genie', on: settings.get('dock.minAnim') === 'glide' });
      if (pins.some((p) => p.appId)) send({ cmd: 'apps' });   // noms et icônes des applis du Store épinglées
      setTimeout(() => { startNet(); netSend({ cmd: 'state' }); }, 6000);   // centre de contrôle prêt d'avance
      setTimeout(() => { if (win) ensureLauncher(); }, 4000);                // menu Démarrer prêt d'avance
      genieSig = '';
      sendGenieTargets();
      reservedFor = '';
      cleanOldAppBars();
      if (lastDockHeight) setTimeout(() => reserveSpace(lastDockHeight), 500);
      shellIcons.clear();
      push();
    } else if (ev.type === 'windows') {
      windows = asList(ev.list).filter((w) => w && w.hwnd);
      push();
    } else if (ev.type === 'apps') {
      apps = asList(ev.list).filter((a) => a && a.id && a.name);
      try { fs.writeFileSync(appsFile(), JSON.stringify(apps)); } catch { }
      // Vrais noms des applis du Store épinglées depuis la barre Windows
      let renamed = false;
      for (const p of pins) { const a = p.appId && apps.find((x) => x.id === p.appId); if (a && p.name !== a.name) { p.name = a.name; renamed = true; } }
      if (renamed) { savePins(); push(); }
      const missing = apps.filter((a) => !appIcons.has(a.id)).map((a) => a.id);
      for (const id of missing) appIcons.set(id, null);
      // les épingles du lanceur d'abord, puis le reste
      const pinned = pins.filter((p) => p.appId).map((p) => p.appId);
      missing.sort((a, b) => pinned.includes(b) - pinned.includes(a));
      if (missing.length) send({ cmd: 'appicons', ids: missing });
      seedStartPins();
      sendLauncher();
    } else if (ev.type === 'winkey') {
      if (settings.get('dock.winKey')) openLauncher(true);
    } else if (ev.type === 'search') {
      onSearchResults(ev).catch(() => { });
    } else if (ev.type === 'appicon') {
      if (ev.png) {
        appIcons.set(ev.id, 'data:image/png;base64,' + ev.png);
        saveAppIcons();
        sendLauncherSoon();
        if (pins.some((p) => p.appId === ev.id) || windows.some((w) => norm(w.aumid) === norm(ev.id))) push();
      }
    } else if (ev.type === 'peek') {
      // Panneau des icônes cachées de Windows : le dock s'efface pour ne pas se superposer à la barre Windows
      peeking = !!ev.on;
      if (win && !win.isDestroyed()) {
        if (peeking) { win.hide(); if (sideWin && !sideWin.isDestroyed()) sideWin.hide(); }
        else if (!hiddenForFullscreen) { win.showInactive(); updateSide(); }
      }
    } else if (ev.type === 'cc') {
      cc.brightness = ev.brightness;
      cc.bt = ev.bt;
      if (ev.saver !== undefined) cc.saver = ev.saver;
      if (ev.dark !== undefined) cc.dark = !!ev.dark;
      cc.note = '';
      if (ev.saverWanted !== undefined && ev.saver !== (ev.saverWanted ? 1 : 0)) {
        log('[cc] économie d\'énergie refusée par Windows (voulu :', ev.saverWanted, ', état :', ev.saver, ')');
        cc.note = ev.saverWanted ? "Windows n'a pas activé l'économie d'énergie. Sur secteur, il faut Windows 11 24H2 ou plus récent ; sinon débranche le chargeur." : "Windows n'a pas désactivé l'économie d'énergie (batterie faible ?).";
        cc.noteAt = Date.now();
      }
      sendCC();
    } else if (ev.type === 'volume') {
      sys.volume = ev.level;
      sys.mute = !!ev.mute;
      if (win && !win.isDestroyed()) win.webContents.send('dock:sysState', sys);
      sendCC();
    } else if (ev.type === 'fileicon') {
      shellIcons.set(ev.path, ev.png ? 'data:image/png;base64,' + ev.png : null);
      if (ev.png) push();
    } else if (ev.type === 'icon') {
      if (ev.png) { windowIcons.set(ev.aumid ? 'aumid:' + norm(ev.aumid) : norm(ev.exe), 'data:image/png;base64,' + ev.png); push(); }
    } else if (ev.type === 'workarea') {
      log('[dock] zone de travail', ev.on ? 'réglée directement' : 'remise à la normale', '(pixels :', ev.result + ')');
    } else if (ev.type === 'thumbclick') {
      previewActivate(Number(ev.hwnd));
    } else if (ev.type === 'thumbclose') {
      send({ cmd: 'close', hwnd: Number(ev.hwnd) });
    } else if (ev.type === 'appbar') {
      if (ev.on) log('[dock] Windows :', ev.result);
    } else if (ev.type === 'error') log('[dock] erreur :', ev.message);
  }
}

function stopBridge() {
  stopping = true;
  if (proc) {
    // On ferme l'entrée : le script remet la barre Windows comme avant, puis s'arrête
    try { proc.stdin.write(JSON.stringify({ cmd: 'restore' }) + '\n'); proc.stdin.end(); } catch { }
    const p = proc;
    setTimeout(() => { try { p.kill(); } catch { } }, 3000);
    proc = null;
  }
}

// ---------- Actions ----------
function launch(pin) {
  const target = pin.path || pin.exe;
  log('[dock] lancement :', pin.name);
  if (onFolder && isExplorer(target) && onFolder(null)) return;
  if (onFolder && !/\.\w{2,5}$/.test(target) && !/^shell:/i.test(target) && fs.existsSync(target) && fs.statSync(target).isDirectory() && onFolder(target)) return;
  if (/^shell:/i.test(target)) { launchShell(target); return; }
  shell.openPath(target).then((err) => { if (err) log('[dock] impossible de lancer', target, ':', err); });
}
function launchShell(target) {
  try { spawn('explorer.exe', [target], { detached: true, stdio: 'ignore' }).unref(); }
  catch (e) { log('[dock] impossible de lancer', target, ':', e.message); }
}

// ---------- Lanceur d'applis ----------
const appsFile = () => path.join(app.getPath('userData'), 'apps.json');
const appIconsFile = () => path.join(app.getPath('userData'), 'app-icons-v2.json');   // v2 : vraies icônes des applis du Store
let iconSaveTimer = null;

function loadAppCache() {
  try { apps = JSON.parse(fs.readFileSync(appsFile(), 'utf8')); } catch { apps = null; }
  try { for (const [k, v] of Object.entries(JSON.parse(fs.readFileSync(appIconsFile(), 'utf8')))) appIcons.set(k, v); } catch { }
}
function saveAppIcons() {
  clearTimeout(iconSaveTimer);
  iconSaveTimer = setTimeout(() => {
    try { fs.writeFileSync(appIconsFile(), JSON.stringify(Object.fromEntries([...appIcons].filter(([, v]) => v)))); } catch { }
  }, 2000);
}

// Programme derrière une appli du menu Démarrer (pour reconnaître ses fenêtres ouvertes)
const KNOWN = {
  '{6D809377-6AF0-444B-8957-A3773F02200E}': process.env.ProgramW6432 || 'C:\\Program Files',
  '{7C5A40EF-A0FB-4BFC-874A-C0F2E0B9FA8E}': process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)',
  '{F38BF404-1D43-42F2-9305-67DE0B28FC23}': process.env.WINDIR || 'C:\\Windows',
  '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}': path.join(process.env.WINDIR || 'C:\\Windows', 'System32')
};
function exeOfApp(id) {
  if (!/\.exe$/i.test(id)) return '';
  const m = id.match(/^(\{[0-9A-F-]+\})\\(.*)$/i);
  if (m && KNOWN[m[1].toUpperCase()]) return path.join(KNOWN[m[1].toUpperCase()], m[2]);
  return /^[a-z]:\\/i.test(id) ? id : '';
}

// ---------- Ouvrir l'appli d'une notification ----------
// 1) une fenêtre de l'appli est ouverte : on la met devant
// 2) sinon on lance l'appli (par son identifiant Windows, ou son programme)
function focusApp(appId) {
  if (!appId) return false;
  const id = norm(appId);
  const exe = norm(exeOfApp(appId));
  const base = id.split('!')[0];
  const mine = (w) => {
    const a = norm(w.aumid);
    if (a && (a === id || a.startsWith(id + '.') || (base.includes('_') && a.split('!')[0] === base))) return true;
    if (exe && norm(w.exe) === exe) return true;
    // Appli du Store : « Nom_Éditeur!App » -> dossier « Nom_version__Éditeur »
    const i = base.lastIndexOf('_');
    if (i > 0 && base.includes('.')) { const we = norm(w.exe); return we.includes('\\' + base.slice(0, i) + '_') && we.includes('__' + base.slice(i + 1)); }
    // Pas d'identifiant précis (« Brave », « Chrome »…) : le programme du même nom
    return !a && !exe && !base.includes('\\') && path.basename(norm(w.exe)) === id + '.exe';
  };
  const wins = windows.filter(mine);
  if (wins.length) {
    const w = wins.find((x) => x.active) || wins.find((x) => !x.minimized) || wins[0];
    send({ cmd: 'activate', hwnd: w.hwnd });
    log('[notifs] appli mise devant :', appId);
    return true;
  }
  if (exe) { shell.openPath(exe).catch(() => { }); log('[notifs] appli lancée :', exe); return true; }
  if (!/[\\/]/.test(appId)) { launchShell('shell:AppsFolder\\' + appId); log('[notifs] appli lancée :', appId); return true; }
  return false;
}

// ---------- Menu Démarrer Island ----------
// Épinglé (à part du dock), toutes les applis, recommandations (fichiers récents),
// recherche (applis, paramètres, fichiers de l'index Windows, web), compte et alimentation.
const startPinsFile = () => path.join(app.getPath('userData'), 'start-pins.json');
let startPins = null;          // [appId] ; null = pas encore créé (rempli au premier chargement des applis)
let recent = [];               // [{ path, name, time, icon }]
let recentAt = 0;
let user = null;               // { name, picture }
let lastSearch = { q: '', items: [] };
const fileIcons = new Map();   // icônes de fichiers (par extension, ou par fichier pour .exe / .ico)

function loadStartPins() { try { startPins = JSON.parse(fs.readFileSync(startPinsFile(), 'utf8')); } catch { startPins = null; } }
function saveStartPins() { try { fs.writeFileSync(startPinsFile(), JSON.stringify(startPins || [], null, 2)); } catch { } }
// Première fois : quelques applis courantes + celles déjà épinglées au dock
function seedStartPins() {
  if (startPins || !apps || !apps.length) return;
  const want = [/MSEdge/i, /immersivecontrolpanel/i, /Microsoft\.Windows\.Explorer/i, /WhatsApp/i, /ZuneMusic|MediaPlayer/i,
    /Claude/i, /WindowsStore/i, /Microsoft\.Windows\.Photos/i, /WindowsCalculator/i, /WindowsNotepad/i, /Microsoft\.Paint/i,
    /WindowsTerminal/i, /OUTLOOK|WINWORD|EXCEL|POWERPNT/i];
  const ids = [];
  for (const re of want) { const a = apps.find((x) => re.test(x.id)); if (a && !ids.includes(a.id)) ids.push(a.id); }
  for (const p of pins) if (p.appId && apps.some((a) => a.id === p.appId) && !ids.includes(p.appId)) ids.push(p.appId);
  startPins = ids.slice(0, 18);
  saveStartPins();
}

// Paramètres Windows proposés dans la recherche (mots-clés sans accents)
const SETTINGS_LIST = [
  ['Wi-Fi', 'ms-settings:network-wifi', 'wifi reseau internet sans fil'],
  ['Bluetooth et appareils', 'ms-settings:bluetooth', 'bluetooth ecouteurs casque souris clavier appareils'],
  ['Son', 'ms-settings:sound', 'son volume audio haut-parleur micro'],
  ['Affichage', 'ms-settings:display', 'ecran affichage luminosite resolution echelle'],
  ['Arrière-plan', 'ms-settings:personalization-background', 'fond ecran arriere-plan wallpaper'],
  ['Couleurs et mode sombre', 'ms-settings:colors', 'couleur mode sombre clair theme'],
  ['Thèmes', 'ms-settings:themes', 'theme curseur icones'],
  ['Windows Update', 'ms-settings:windowsupdate', 'mise a jour update windows'],
  ['Applications installées', 'ms-settings:appsfeatures', 'applications desinstaller programmes installees'],
  ['Applications par défaut', 'ms-settings:defaultapps', 'par defaut navigateur ouvrir avec'],
  ['Applications au démarrage', 'ms-settings:startupapps', 'demarrage lancement automatique'],
  ['Alimentation et batterie', 'ms-settings:powersleep', 'batterie alimentation veille economie energie'],
  ['Stockage', 'ms-settings:storagesense', 'stockage disque espace nettoyage'],
  ['Notifications', 'ms-settings:notifications', 'notifications ne pas deranger concentration'],
  ['Date et heure', 'ms-settings:dateandtime', 'date heure fuseau horaire'],
  ['Langue et région', 'ms-settings:regionlanguage', 'langue region clavier francais'],
  ['Saisie et clavier', 'ms-settings:typing', 'clavier saisie correction'],
  ['Souris', 'ms-settings:mousetouchpad', 'souris pointeur'],
  ['Pavé tactile', 'ms-settings:devices-touchpad', 'pave tactile touchpad'],
  ['Imprimantes et scanners', 'ms-settings:printers', 'imprimante scanner'],
  ['Vos informations', 'ms-settings:yourinfo', 'compte photo profil utilisateur'],
  ['Options de connexion', 'ms-settings:signinoptions', 'mot de passe code pin connexion empreinte'],
  ['Confidentialité et sécurité', 'ms-settings:privacy', 'confidentialite autorisations camera micro localisation'],
  ['Sécurité Windows', 'windowsdefender:', 'antivirus securite defender pare-feu'],
  ['VPN', 'ms-settings:network-vpn', 'vpn'],
  ['Point d\'accès mobile', 'ms-settings:network-mobilehotspot', 'point acces partage connexion hotspot'],
  ['Mode avion', 'ms-settings:network-airplanemode', 'avion'],
  ['Ethernet', 'ms-settings:network-ethernet', 'ethernet cable reseau'],
  ['Proxy', 'ms-settings:network-proxy', 'proxy'],
  ['Accessibilité', 'ms-settings:easeofaccess', 'accessibilite loupe narrateur taille texte'],
  ['Espace développeurs', 'ms-settings:developers', 'developpeur mode developpeur'],
  ['Informations système', 'ms-settings:about', 'a propos systeme pc nom processeur ram'],
  ['Paramètres', 'ms-settings:', 'parametres reglages settings']
].map(([name, uri, kw], i) => ({ id: 's' + i, name, uri, kw }));

// Icône d'un fichier (par extension, sauf .exe/.ico qui ont chacun la leur)
async function fileIcon(p, folder) {
  const ext = folder ? '<dossier>' : (path.extname(p).toLowerCase() || '<sans>');
  const key = /^\.(exe|ico|lnk|url|appref-ms)$/.test(ext) ? p : ext;
  if (fileIcons.has(key)) return fileIcons.get(key);
  let url = null;
  try { const img = await app.getFileIcon(p, { size: 'normal' }); if (!img.isEmpty()) url = img.toDataURL(); } catch { }
  fileIcons.set(key, url);
  return url;
}

// Fichiers récents de Windows (dossier « Récent »)
async function loadRecent() {
  if (process.platform !== 'win32' || Date.now() - recentAt < 15000) return;
  recentAt = Date.now();
  const dir = path.join(process.env.APPDATA || '', 'Microsoft', 'Windows', 'Recent');
  let list = [];
  try {
    list = fs.readdirSync(dir).filter((f) => /\.lnk$/i.test(f)).map((f) => {
      try { return { f: path.join(dir, f), t: fs.statSync(path.join(dir, f)).mtimeMs }; } catch { return null; }
    }).filter(Boolean).sort((a, b) => b.t - a.t).slice(0, 60);
  } catch { }
  const out = [];
  const seen = new Set();
  for (const { f, t } of list) {
    if (out.length >= 24) break;
    let target = '';
    try { target = shell.readShortcutLink(f).target; } catch { }
    if (!target || seen.has(target.toLowerCase())) continue;
    let st;
    try { st = fs.statSync(target); } catch { continue; }
    if (!st.isFile()) continue;
    seen.add(target.toLowerCase());
    out.push({ path: target, name: path.basename(target), time: t, icon: await fileIcon(target) });
  }
  recent = out;
}

// Nom et photo du compte Windows (lus une fois)
function loadUser() {
  if (user || process.platform !== 'win32') { if (!user) user = { name: require('os').userInfo().username, picture: null }; return; }
  user = { name: process.env.USERNAME || require('os').userInfo().username, picture: null };
  const ps = `
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
$sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
$name = (Get-CimInstance Win32_UserAccount -Filter "SID='$sid'").FullName
if (-not $name) { try { Add-Type -AssemblyName System.DirectoryServices.AccountManagement; $name = [System.DirectoryServices.AccountManagement.UserPrincipal]::Current.DisplayName } catch { } }
$pic = ''
$key = "HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\AccountPicture\\Users\\$sid"
foreach ($k in 'Image192', 'Image240', 'Image448', 'Image96') { $p = (Get-ItemProperty $key).$k; if ($p -and (Test-Path $p)) { $pic = $p; break } }
@{ name = [string]$name; picture = [string]$pic } | ConvertTo-Json -Compress`;
  let out = '';
  try {
    const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand',
      Buffer.from(ps, 'utf16le').toString('base64')], { windowsHide: true });
    const kill = setTimeout(() => { try { p.kill(); } catch { } }, 15000);
    p.stdout.on('data', (d) => { out += d; });
    p.on('exit', () => {
      clearTimeout(kill);
      try {
        const r = JSON.parse(out.trim().split(/\r?\n/).pop());
        if (r.name) user.name = r.name;
        if (r.picture) { const img = nativeImage.createFromPath(r.picture); if (!img.isEmpty()) user.picture = img.resize({ width: 72, height: 72, quality: 'best' }).toDataURL(); }
        log('[menu] compte :', user.name, user.picture ? '(avec photo)' : '(sans photo)');
        sendLauncher();
      } catch { }
    });
  } catch { }
}

function launcherData() {
  const pinnedDock = new Set(pins.filter((p) => p.appId).map((p) => p.appId));
  return {
    apps: (apps || []).map((a) => ({ ...a, icon: appIcons.get(a.id) || null, pinned: pinnedDock.has(a.id) })),
    startPins: startPins || [],
    recent,
    user,
    settings: SETTINGS_LIST.map(({ id, name, kw }) => ({ id, name, kw })),
    loading: !apps
  };
}
function sendLauncher() {
  if (launcherWin && !launcherWin.isDestroyed()) launcherWin.webContents.send('launcher:data', launcherData());
}

// Le menu est préparé d'avance et caché au lieu d'être fermé : il s'affiche tout de suite,
// même après une longue pause (le recréer prenait 0,5 à 1 s).
let launcherShown = false;
let launcherOpenedAt = 0;
function ensureLauncher() {
  if (launcherWin && !launcherWin.isDestroyed()) return launcherWin;
  launcherWin = new BrowserWindow({
    width: 640, height: 600, frame: false, transparent: true, resizable: false, movable: false, minimizable: false, maximizable: false,
    skipTaskbar: true, alwaysOnTop: true, show: false, hasShadow: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, backgroundThrottling: false }
  });
  launcherWin.setAlwaysOnTop(true, 'pop-up-menu');
  launcherWin.loadFile(path.join(__dirname, 'launcher.html'));
  launcherWin.on('blur', () => { if (launcherShown && Date.now() - launcherOpenedAt > 300) closeLauncher(); });
  launcherWin.on('closed', () => { launcherWin = null; launcherShown = false; });
  return launcherWin;
}
function openLauncher(fromKey) {
  if (launcherShown) { closeLauncher(); return; }
  if (!win) return;
  closeOverflow();
  closeCC();
  hidePreview();
  const db = win.getBounds();
  const area = screen.getDisplayMatching(db).bounds;
  const W = 640;
  const H = Math.max(420, Math.min(720, db.y - area.y - 24));
  const lw = ensureLauncher();
  lw.setBounds({ x: Math.round(area.x + (area.width - W) / 2), y: db.y - H - 10, width: W, height: H });
  launcherShown = true;
  launcherOpenedAt = Date.now();
  const go = () => {
    if (!launcherShown || !launcherWin) return;
    launcherWin.webContents.send('launcher:reset');
    sendLauncher();
    launcherWin.show();
    launcherWin.focus();
    // Ouvert au clavier : Windows peut refuser de lui donner la main, on la force
    if (fromKey) send({ cmd: 'activate', hwnd: hwndOf(launcherWin) });
  };
  if (lw.webContents.isLoading()) lw.webContents.once('did-finish-load', go); else go();
  // Listes rafraîchies à chaque ouverture (nouvelles applis, nouveaux fichiers)
  send({ cmd: 'apps' });
  loadUser();
  loadRecent().then(sendLauncher).catch(() => { });
}
function closeLauncher() {
  if (launcherWin && !launcherWin.isDestroyed() && launcherShown) launcherWin.hide();
  launcherShown = false;
}

const findApp = (id) => (apps || []).find((x) => x.id === id);
ipcMain.on('launcher:open', (e, id) => {
  const a = findApp(id);
  if (!a) return;
  log('[menu] lancement :', a.name);
  launchShell('shell:AppsFolder\\' + a.id);
  closeLauncher();
});
// Épingler / retirer du dock
ipcMain.on('launcher:pin', (_e, id) => {
  const a = findApp(id);
  if (!a) return;
  if (pins.some((p) => p.appId === a.id)) pins = pins.filter((p) => p.appId !== a.id);
  else pins.push({ id: Date.now() + Math.random(), name: a.name, appId: a.id, path: 'shell:AppsFolder\\' + a.id, exe: exeOfApp(a.id), icon: '' });
  savePins();
  push();
  sendLauncher();
});
// Épingler / retirer du menu Démarrer, ou mettre en premier
ipcMain.on('launcher:startPin', (_e, id, how) => {
  if (!findApp(id)) return;
  startPins = (startPins || []).filter((x) => x !== id);
  if (how === 'first') startPins.unshift(id);
  else if (how === 'add') startPins.push(id);
  saveStartPins();
  sendLauncher();
});
ipcMain.on('launcher:reorder', (_e, ids) => {
  if (!Array.isArray(ids)) return;
  const keep = ids.filter((id) => (startPins || []).includes(id));
  startPins = [...keep, ...(startPins || []).filter((id) => !keep.includes(id))];
  saveStartPins();
});
// Fichiers : seulement ceux qu'on a proposés (récents, résultats de recherche, dossiers perso)
const FOLDERS = { documents: 'documents', downloads: 'downloads', pictures: 'pictures', music: 'music', videos: 'videos' };
function knownPath(p) {
  return recent.some((r) => r.path === p) || lastSearch.items.some((r) => r.path === p);
}
ipcMain.on('launcher:file', (_e, p, how) => {
  if (!knownPath(p)) return;
  if (how === 'folder') { if (!(onFolder && onFolder(p))) shell.showItemInFolder(p); }
  else shell.openPath(p).then((err) => { if (err) log('[menu] impossible d\'ouvrir', p, ':', err); });
  closeLauncher();
});
ipcMain.on('launcher:folder', (_e, which) => {
  if (which === 'explorer') { if (!(onFolder && onFolder(null))) launchShell('shell:MyComputerFolder'); }
  else if (FOLDERS[which]) { const p = app.getPath(FOLDERS[which]); if (!(onFolder && onFolder(p))) shell.openPath(p); }
  closeLauncher();
});
ipcMain.on('launcher:setting', (_e, id) => {
  const s = SETTINGS_LIST.find((x) => x.id === id);
  if (s) shell.openExternal(s.uri);
  closeLauncher();
});
ipcMain.on('launcher:web', (_e, q) => {
  if (typeof q === 'string' && q.trim()) shell.openExternal('https://www.google.com/search?q=' + encodeURIComponent(q.trim()));
  closeLauncher();
});
ipcMain.on('launcher:search', (_e, q) => {
  q = String(q || '').slice(0, 120);
  if (q.trim().length < 2) { lastSearch = { q, items: [] }; return; }
  send({ cmd: 'search', q: q.trim() });
});
ipcMain.on('launcher:power', (_e, action) => {
  if (action === 'account') { shell.openExternal('ms-settings:yourinfo'); closeLauncher(); return; }
  if (!['lock', 'sleep', 'restart', 'shutdown', 'signout'].includes(action)) return;
  log('[menu] action :', action);
  closeLauncher();
  if (action === 'lock' && onLock && onLock()) return;
  setTimeout(() => send({ cmd: 'power', action }), 300);
});
ipcMain.on('launcher:close', closeLauncher);
async function onSearchResults(ev) {
  const items = [];
  for (const r of asList(ev.list)) {
    if (!r || !r.path) continue;
    items.push({ name: r.name || path.basename(r.path), path: r.path, folder: !!r.folder, icon: await fileIcon(r.path, r.folder) });
  }
  lastSearch = { q: ev.q, items };
  if (launcherWin && !launcherWin.isDestroyed()) launcherWin.webContents.send('launcher:results', lastSearch);
}

// ---------- Connexions du centre de contrôle (Wi-Fi, Bluetooth, point d'accès) ----------
// Script à part : les recherches de réseaux prennent quelques secondes sans bloquer le dock.
const NET_SCRIPT = path.join(__dirname, 'connect.ps1').replace('app.asar', 'app.asar.unpacked');
let netProc = null, netKill = null;
const conn = { wifi: null, bt: null, hotspot: null, wifiMsg: null, btBusy: null, hotspotMsg: null, wifiBusy: null };
function startNet() {
  clearTimeout(netKill);
  if (netProc || process.platform !== 'win32') return;
  netProc = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', NET_SCRIPT,
    '-ParentPid', String(process.pid)], { windowsHide: true });
  readline.createInterface({ input: netProc.stdout }).on('line', (line) => {
    let ev;
    try { ev = JSON.parse(line); } catch { return; }
    try { onNetEvent(ev); } catch (e) { log('[connexions] événement ignoré :', e.message); }
  });
  netProc.stderr.on('data', (d) => log('[connexions]', d.toString().trim()));
  netProc.on('exit', () => { netProc = null; });
}
function netSend(o) { startNet(); if (netProc) { try { netProc.stdin.write(JSON.stringify(o) + '\n'); } catch { } } }
// Le script reste prêt tant que le dock tourne : le centre de contrôle répond tout de suite
function stopNetSoon() { }
function stopNet() { if (netProc) { try { netProc.stdin.end(); netProc.kill(); } catch { } netProc = null; } }
function onNetEvent(ev) {
  if (ev.type === 'state') {
    cc.wifi = ev.wifi; cc.bt = ev.bt;
  } else if (ev.type === 'wifi') {
    conn.wifi = { radio: ev.radio, adapter: ev.adapter, access: ev.access, connected: ev.connected || '', list: asList(ev.list) };
    conn.wifiBusy = null;
  } else if (ev.type === 'wifiResult') {
    conn.wifiBusy = null;
    const why = { InvalidCredential: 'Mot de passe incorrect', Timeout: 'Pas de réponse du réseau', NetworkNotAvailable: 'Réseau introuvable', AccessRevoked: 'Accès refusé par Windows' };
    conn.wifiMsg = ev.ok ? null : { ssid: ev.ssid, text: why[ev.status] || ('Connexion impossible (' + ev.status + ')') };
    log('[connexions] Wi-Fi', ev.ssid, ':', ev.ok ? 'connecté' : ev.status);
  } else if (ev.type === 'bt') {
    conn.bt = { radio: ev.radio, list: asList(ev.list) };
    cc.bt = ev.radio;
    conn.btBusy = null;
  } else if (ev.type === 'btResult') {
    if (!ev.ok) conn.btMsg = { name: ev.name, text: ev.on ? 'Connexion impossible : l\'appareil est-il allumé et à portée ?' : 'Déconnexion impossible' };
  } else if (ev.type === 'hotspot') {
    conn.hotspot = ev;
    // On reste « en cours » tant que Windows n'a pas fini de basculer
    if (ev.state !== 'busy' && (ev.state === 'none' || (ev.state === 'on') === !!conn.hotspotWant)) conn.hotspotBusy = false;
  } else if (ev.type === 'hotspotError') {
    conn.hotspotMsg = 'Impossible : ' + ev.message;
    conn.hotspotBusy = false;
    log('[connexions] point d\'accès :', ev.message);
  } else if (ev.type === 'error') log('[connexions] erreur :', ev.message);
  sendCC();
}

// ---------- Centre de contrôle ----------
function ccData() {
  let dark = false;
  try { dark = require('electron').nativeTheme.shouldUseDarkColors; } catch { }
  // juste après un clic sur « Mode sombre », Windows met un instant à changer : on garde ce qui a été demandé
  if (cc.darkAt && Date.now() - cc.darkAt < 4000) dark = cc.dark;
  return { sys, cc: { ...cc, dark }, net: conn, tiles: settings.get('cc.tiles'), timer: side.timer && side.timer.visible ? side.timer : null };
}
function sendCC() { if (ccWin && !ccWin.isDestroyed()) ccWin.webContents.send('cc:data', ccData()); }

function openCC() {
  if (ccWin) { closeCC(); return; }
  if (!win) return;
  closeOverflow();
  closeLauncher();
  const W = 360, H = 540;
  const db = win.getBounds();
  const wa = screen.getPrimaryDisplay().bounds;
  const x = Math.round(Math.min(db.x + db.width - W, wa.x + wa.width - W - 8));
  ccWin = new BrowserWindow({
    x, y: db.y - H - 10, width: W, height: H,
    frame: false, transparent: true, resizable: false, movable: false, minimizable: false, maximizable: false,
    skipTaskbar: true, alwaysOnTop: true, show: false, hasShadow: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false }
  });
  ccWin.setAlwaysOnTop(true, 'pop-up-menu');
  ccWin.loadFile(path.join(__dirname, 'control.html'));
  ccWin.once('ready-to-show', () => { if (!ccWin) return; sendCC(); ccWin.show(); ccWin.focus(); });
  ccWin.on('blur', closeCC);
  ccWin.on('closed', () => { ccWin = null; });
  send({ cmd: 'ccinfo' });
  netSend({ cmd: 'state' });
}
function closeCC() {
  if (ccWin && !ccWin.isDestroyed()) ccWin.close();
  ccWin = null;
  conn.wifiMsg = null; conn.btMsg = null; conn.hotspotMsg = null;
  stopNetSoon();
}

const SETTINGS_URI = {
  wifi: 'ms-settings:network-wifi', settings: 'ms-settings:', bluetooth: 'ms-settings:bluetooth', sound: 'ms-settings:sound',
  hotspot: 'ms-settings:network-mobilehotspot', location: 'ms-settings:privacy-location', btadd: 'ms-settings:connecteddevices'
};
ipcMain.on('cc:action', (_e, a) => {
  if (!a) return;
  switch (a.type) {
    case 'open': if (SETTINGS_URI[a.what]) shell.openExternal(SETTINGS_URI[a.what]); closeCC(); break;
    case 'volume': send({ cmd: 'volume', level: Math.round(a.level) }); break;
    case 'mute': send({ cmd: 'volume', mute: true }); break;
    case 'brightness': send({ cmd: 'brightness', level: Math.round(a.level) }); cc.brightness = Math.round(a.level); break;
    case 'bluetooth': netSend({ cmd: 'btRadio', on: cc.bt !== 'on' }); cc.bt = cc.bt === 'on' ? 'off' : 'on'; sendCC(); break;
    // Wi-Fi
    case 'wifiScan': conn.wifiBusy = 'scan'; sendCC(); netSend({ cmd: 'wifiScan' }); break;
    case 'wifiRadio': conn.wifiBusy = 'scan'; cc.wifi = a.on ? 'on' : 'off'; sendCC(); netSend({ cmd: 'wifiRadio', on: !!a.on }); break;
    case 'wifiConnect':
      if (typeof a.ssid !== 'string') break;
      conn.wifiBusy = a.ssid; conn.wifiMsg = null; sendCC();
      netSend({ cmd: 'wifiConnect', ssid: a.ssid, password: typeof a.password === 'string' ? a.password : '' });
      break;
    case 'wifiDisconnect': conn.wifiBusy = 'scan'; sendCC(); netSend({ cmd: 'wifiDisconnect' }); break;
    // Bluetooth
    case 'btList': netSend({ cmd: 'btList' }); break;
    case 'btConnect':
      if (typeof a.name !== 'string') break;
      conn.btBusy = a.name; conn.btMsg = null; sendCC();
      netSend({ cmd: 'btConnect', name: a.name, on: !!a.on });
      break;
    // Point d'accès mobile
    case 'hotspot':
      // L'interrupteur bascule tout de suite ; Windows confirme quelques secondes plus tard
      conn.hotspotBusy = true; conn.hotspotWant = !!a.on; conn.hotspotMsg = null;
      sendCC();
      netSend({ cmd: 'hotspot', on: !!a.on });
      break;
    case 'hotspotState': netSend({ cmd: 'hotspotState' }); break;
    case 'copy': if (typeof a.text === 'string') require('electron').clipboard.writeText(a.text); break;
    // Cases ajoutées avec le crayon
    case 'tiles': if (Array.isArray(a.list)) settings.set('cc.tiles', a.list); sendCC(); break;
    case 'saver': cc.saver = a.on ? 1 : 0; sendCC(); send({ cmd: 'saver', on: !!a.on }); break;
    case 'dark': cc.dark = !!a.on; cc.darkAt = Date.now(); setTimeout(sendCC, 4100); send({ cmd: 'dark', on: !!a.on }); sendCC(); break;
    case 'airplane': {
      // Mode avion : Wi-Fi et Bluetooth coupés (et rallumés en le désactivant)
      const on = !!a.on;
      cc.wifi = on ? 'off' : 'on';
      if (cc.bt !== 'none') cc.bt = on ? 'off' : 'on';
      sendCC();
      netSend({ cmd: 'wifiRadio', on: !on });
      if (cc.bt !== 'none') netSend({ cmd: 'btRadio', on: !on });
      break;
    }
    case 'project': closeCC(); setTimeout(() => send({ cmd: 'keys', vks: [0x5B, 0x50] }), 250); break;   // Windows + P
    case 'desktop': closeCC(); setTimeout(() => send({ cmd: 'keys', vks: [0x5B, 0x44] }), 250); break;   // Windows + D
    case 'emoji': closeCC(); setTimeout(() => send({ cmd: 'keys', vks: [0x5B, 0xBE] }), 350); break;     // Windows + .
    case 'capture': closeCC(); setTimeout(() => send({ cmd: 'keys', vks: [0x5B, 0x10, 0x53] }), 250); break;   // Windows + Maj + S
    case 'media': if (onMediaCmd) onMediaCmd(a.cmd); break;
    case 'timer': if (onTimerCmd) onTimerCmd(a.cmd); break;
    case 'power':
      if (['lock', 'sleep', 'restart', 'shutdown'].includes(a.action)) {
        log('[dock] action :', a.action);
        closeCC();
        if (a.action === 'lock' && onLock && onLock()) break;
        setTimeout(() => send({ cmd: 'power', action: a.action }), 300);
      }
      break;
    case 'close': closeCC(); break;
  }
});
let onMediaCmd = null;
let onLock = null;
let onFolder = null;   // Fichiers Island : renvoie true s'il a ouvert le dossier
function setFolderHandler(fn) { onFolder = fn; }
const isExplorer = (p) => /(^|\\)explorer\.exe$/i.test(p || '');
function setLockHandler(fn) { onLock = fn; }
let onTimerCmd = null;
function setCommands(media, timer) { onMediaCmd = media; onTimerCmd = timer; }

function clickItem(key) {
  const st = lastItems.find((i) => i.key === key);
  if (!st) return;
  if (!st.windows.length) {
    const pin = pins.find((p) => p.id === st.pinId);
    if (pin) launch(pin);
    return;
  }
  if (st.windows.length === 1) {
    const w = st.windows[0];
    // Déjà au premier plan : on réduit (comme la barre Windows)
    send({ cmd: w.active && !w.minimized ? 'minimize' : 'activate', hwnd: w.hwnd });
    return;
  }
  // Plusieurs fenêtres : on passe à la suivante
  const i = st.windows.findIndex((w) => w.active);
  const next = st.windows[(i + 1) % st.windows.length];
  send({ cmd: 'activate', hwnd: next.hwnd });
}

function contextMenu(key) {
  const st = lastItems.find((i) => i.key === key);
  if (!st || !win) return;
  const tpl = [];
  for (const w of st.windows) {
    tpl.push({ label: (w.title.length > 50 ? w.title.slice(0, 50) + '…' : w.title), click: () => send({ cmd: 'activate', hwnd: w.hwnd }) });
  }
  if (st.windows.length) tpl.push({ type: 'separator' });
  if (st.pinned) {
    const pin = pins.find((p) => p.id === st.pinId);
    tpl.push({ label: 'Ouvrir une nouvelle fenêtre', click: () => pin && launch(pin) });
    tpl.push({ label: 'Retirer du dock', click: () => { pins = pins.filter((p) => p.id !== st.pinId); savePins(); push(); } });
  } else if (st.exe) {
    tpl.push({ label: 'Épingler au dock', click: () => { pins.push({ ...makePin(st.exe), name: st.name }); savePins(); push(); } });
  }
  if (st.windows.length) {
    tpl.push({ label: st.windows.length > 1 ? 'Fermer toutes les fenêtres' : 'Fermer la fenêtre',
      click: () => st.windows.forEach((w) => send({ cmd: 'close', hwnd: w.hwnd })) });
  }
  Menu.buildFromTemplate(tpl).popup({ window: win });
}

async function addPinDialog(parent) {
  const res = await dialog.showOpenDialog(parent || win, {
    title: 'Ajouter une appli au dock', properties: ['openFile'],
    defaultPath: path.join(process.env.ProgramData || 'C:\\ProgramData', 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
    filters: [{ name: 'Applis et raccourcis', extensions: ['exe', 'lnk'] }]
  });
  if (res.canceled || !res.filePaths[0]) return false;
  pins.push(makePin(res.filePaths[0]));
  savePins();
  push();
  return true;
}

// ---------- IPC ----------
ipcMain.on('dock:click', (e, key) => { hidePreview(); clickItem(key); if (overflowWin && e.sender === overflowWin.webContents) closeOverflow(); });
ipcMain.on('dock:menu', (_e, key) => { hidePreview(); contextMenu(key); });
ipcMain.on('dock:overflow', (_e, keys, anchor) => (overflowWin ? closeOverflow() : openOverflow(keys, anchor)));
// Bouton grille : lanceur Island (ou menu Démarrer de Windows, au choix) ; clic droit : l'autre
ipcMain.on('dock:start', (_e, alt) => {
  const useLauncher = settings.get('dock.startButton') === 'launcher';
  if (useLauncher !== !!alt) openLauncher(); else send({ cmd: 'start' });
});
let launcherSoon = null;
function sendLauncherSoon() { clearTimeout(launcherSoon); launcherSoon = setTimeout(sendLauncher, 250); }
// Zone système du dock : raccourcis de Windows
const SYS_KEYS = {
  quick: [0x5B, 0x41],     // Windows + A : réglages rapides (Wi-Fi, son, Bluetooth…)
  notif: [0x5B, 0x4E],     // Windows + N : notifications et calendrier
  desktop: [0x5B, 0x44]    // Windows + D : afficher le bureau
};
ipcMain.on('dock:volume', (_e, v) => send({ cmd: 'volume', delta: Number(v && v.delta) || 0, mute: !!(v && v.mute) }));
ipcMain.on('dock:sys', (_e, what) => {
  if (what === 'quick' && settings.get('dock.controlCenter')) { openCC(); return; }
  if (what === 'quickWindows') { send({ cmd: 'keys', vks: SYS_KEYS.quick }); return; }
  if (what === 'peek') send({ cmd: 'peek' });
  else if (SYS_KEYS[what]) send({ cmd: 'keys', vks: SYS_KEYS[what] });
});
ipcMain.on('dock:width', (_e, w) => place(w));
ipcMain.on('dock:reorder', (_e, ids) => {
  const byId = new Map(pins.map((p) => [String(p.id), p]));
  const next = ids.map((id) => byId.get(String(id))).filter(Boolean);
  if (next.length === pins.length) { pins = next; savePins(); push(); }
});
ipcMain.on('dock:dropFiles', (_e, paths) => {
  for (const p of paths || []) if (/\.(exe|lnk)$/i.test(p) && fs.existsSync(p)) pins.push(makePin(p));
  savePins();
  push();
});
ipcMain.handle('dock:addPin', (e) => addPinDialog(BrowserWindow.fromWebContents(e.sender)));
ipcMain.on('dock:reimport', () => { pins = importWindowsPins(); savePins(); push(); });

// ---------- Démarrage / arrêt du module ----------
function enable() {
  if (!win) createWindow();
  startBridge();
}
function disable() {
  stopNet();
  hidePreview();
  if (previewWin && !previewWin.isDestroyed()) previewWin.destroy();
  previewWin = null;
  closeOverflow();
  closeLauncher();
  if (launcherWin && !launcherWin.isDestroyed()) launcherWin.destroy();
  launcherWin = null;
  closeCC();
  if (sideWin && !sideWin.isDestroyed()) sideWin.close();
  sideWin = null;
  stopBridge();          // le script remet la barre Windows et la zone de travail comme avant
  if (win && !win.isDestroyed()) win.close();
  win = null;
  lastBounds = '';
  reservedFor = '';
  reservedDip = 0;
}

function init(s, logger) {
  settings = s;
  log = logger;
  loadPins();
  loadAppCache();
  loadStartPins();
  seedStartPins();
  refreshWeather();
  if (settings.get('dock.enabled')) enable();
  setInterval(checkWorkArea, 4000);
  screen.on('display-metrics-changed', () => {
    if (!win || win.isDestroyed()) return;
    lastBounds = '';
    place();
    setTimeout(checkWorkArea, 1500);
  });

  settings.onChange((key, value) => {
    if (key === 'dock.enabled') value ? enable() : disable();
    if (!settings.get('dock.enabled')) return;
    if (key === 'dock.style') {
      reservedFor = '';
      if (win) { win.destroy(); win = null; lastBounds = ''; }
      createWindow();
    }
    if (key === 'dock.size' || key === 'dock.margin' || key === 'dock.maxApps') { lastBounds = ''; push(); }
    if (key === 'dock.side') updateSide();
    if (key === 'dock.layout') { lastBounds = ''; lastWidth = 0; push(); updateSide(); }
    if (key === 'weather.place') refreshWeather();
    if (key === 'dock.startButton') push();
    if (key === 'dock.winKey') send({ cmd: 'winkey', on: !!value });
    if (key === 'dock.minAnim') send({ cmd: 'genie', on: value === 'glide' });
    if (key === 'dock.previews' && !value) hidePreview();
    if (key === 'dock.reserve') { reservedFor = ''; reserveSpace(lastDockHeight); }
    if (key === 'dock.replace') {
      send({ cmd: 'replace', on: value });
      reservedFor = '';
      setTimeout(() => reserveSpace(lastDockHeight), 700);
      lastBounds = '';
      setTimeout(() => push(), 600);   // la zone de travail change : on replace le dock
    }
  });
  screen.on('display-metrics-changed', () => { lastBounds = ''; push(); });
}

// Plein écran : le dock se cache comme la pilule
function setFullscreen(hidden) {
  hiddenForFullscreen = hidden;
  if (!win || win.isDestroyed()) return;
  if (hidden) { win.hide(); if (sideWin && !sideWin.isDestroyed()) sideWin.hide(); }
  else { win.showInactive(); updateSide(); }
}

// ---------- Îlot à gauche du dock ----------
// Affiché seulement quand il y a quelque chose : minuteur en cours, ou musique
function sideContent() {
  const t = side.timer;
  if (t && t.visible) return { kind: 'timer', ...t };
  const m = side.media;
  if (m && m.active && (m.status === 'Playing' || m.status === 'Paused') && (m.title || m.artist)) {
    return { kind: 'music', title: m.title, artist: (m.artist || '').replace(/\s*-\s*Topic$/i, ''),
      playing: m.status === 'Playing', thumb: side.thumb };
  }
  return null;
}

let sideShown = false;
function placeSide() {
  if (!sideWin || sideWin.isDestroyed() || !win || win.isDestroyed()) return;
  const d = win.getBounds();
  const w = Math.round(side.width);
  const screenX = screen.getPrimaryDisplay().bounds.x;
  sideWin.setBounds({ x: Math.max(screenX + 8, d.x - w - 10), y: d.y, width: w, height: d.height });
}
// L'îlot apparaît / disparaît : on recentre l'ensemble
function setSideShown(v) {
  if (v === sideShown) return;
  sideShown = v;
  lastBounds = '';
  place();
}

// Météo (widget quand rien ne joue)
let weather = null;
async function refreshWeather() {
  try { const w = await system.weather(); if (w && !w.error) { weather = w; updateSide(); } } catch { }
}
setInterval(refreshWeather, 15 * 60 * 1000);

function updateSide() {
  if (settings && isFull()) {
    // Pleine largeur : le widget est dans le dock, l'îlot séparé n'est pas utilisé
    if (sideWin && !sideWin.isDestroyed()) sideWin.hide();
    setSideShown(false);
    const content = sideContent() || (weather ? {
      kind: 'weather', code: weather.code, day: weather.day, temp: Math.round(weather.temp),
      place: weather.place, feels: Math.round(weather.feels)
    } : { kind: 'weather', code: -1 });
    if (win && !win.isDestroyed()) win.webContents.send('dock:widget', content);
    return;
  }
  const content = settings.get('dock.side') ? sideContent() : null;
  if (!content) {
    if (sideWin && !sideWin.isDestroyed()) sideWin.hide();
    setSideShown(false);
    return;
  }
  if (!sideWin || sideWin.isDestroyed()) {
    sideWin = new BrowserWindow({
      width: side.width, height: 68, frame: false, transparent: true, resizable: false, movable: false,
      minimizable: false, maximizable: false, skipTaskbar: true, alwaysOnTop: true, show: false, hasShadow: false,
      focusable: false,
      webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false }
    });
    sideWin.setAlwaysOnTop(true, 'pop-up-menu');
    sideWin.loadFile(path.join(__dirname, 'dock-side.html'));
    sideWin.webContents.once('did-finish-load', () => updateSide());
    sideWin.on('closed', () => { sideWin = null; });
    return;
  }
  sideWin.webContents.send('side:state', { ...content, size: settings.get('dock.size') });
  setSideShown(true);
  placeSide();
  if (!sideWin.isVisible() && !hiddenForFullscreen && !peeking && win && win.isVisible()) sideWin.showInactive();
}

function setMedia(st) {
  if (st && st.key !== side.media?.key) { side.thumb = null; }
  if (st && st.thumb) side.thumb = st.thumb;
  const changed = JSON.stringify([st?.key, st?.status, !!side.thumb]) !== side.ccSig;
  side.ccSig = JSON.stringify([st?.key, st?.status, !!side.thumb]);
  side.media = st;
  updateSide();
  if (changed) sendCC();
}
function setTimer(st) { side.timer = st; updateSide(); sendCC(); }

ipcMain.on('side:width', (_e, w) => {
  if (Number.isFinite(w) && Math.abs(w - side.width) > 1) {
    side.width = Math.min(Math.max(w, 120), 300);
    lastBounds = '';
    place();
    placeSide();
  }
});

// État du réseau : le plus « utile » d'abord (avec Internet, puis Wi-Fi)
let lastNetList = [];
function setNet(list) {
  const nets = asList(list).filter((n) => n && typeof n === 'object' && n.type);
  lastNetList = nets;
  const best = nets.find((n) => n.internet && n.type === 'wifi') || nets.find((n) => n.internet)
    || nets.find((n) => n.type === 'wifi') || nets[0] || null;
  // Secours : si Windows ne nous dit rien mais qu'Internet répond, on est connecté
  const online = safeOnline();
  if (best) sys.net = { type: best.type, name: best.name, internet: !!best.internet || online === true && !nets.length };
  else sys.net = online ? { type: 'unknown', name: '', internet: true } : { type: 'none' };
  if (win && !win.isDestroyed()) win.webContents.send('dock:sysState', sys);
  sendCC();
}

function safeOnline() { try { return net.isOnline(); } catch { return null; } }
// Vérification régulière (au cas où le script réseau ne répond pas)
setInterval(() => {
  const online = safeOnline();
  const cur = sys.net;
  if (!cur || (cur.type === 'none' && online) || (cur.type === 'unknown' && !online)) setNet(lastNetList);
}, 5000);

// Pour l'aperçu / les tests : remplace la liste des fenêtres
function _testWindows(list) { windows = list; push(); }

module.exports = { init, focusApp, setLockHandler, setFolderHandler, stop: disable, setFullscreen, setNet, setMedia, setTimer, setCommands, _openCC: openCC, _cc: (v) => { Object.assign(cc, v); sendCC(); }, _testWindows, _testSys: (v) => { Object.assign(sys, v); push(); }, isOpen: () => !!win };
