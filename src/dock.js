// Dock Island : barre des tâches en verre, flottante et arrondie.
// - applis épinglées (importées de la barre Windows au premier lancement)
// - fenêtres ouvertes (via taskbar.ps1)
// - remplace la barre des tâches de Windows (cachée, remise comme avant en quittant)
const { app, BrowserWindow, screen, ipcMain, Menu, shell, nativeImage, dialog } = require('electron');
const { spawn } = require('child_process');
const readline = require('readline');
const fs = require('fs');
const path = require('path');

const SCRIPT = path.join(__dirname, 'taskbar.ps1').replace('app.asar', 'app.asar.unpacked');
const PINNED_DIR = path.join(process.env.APPDATA || '', 'Microsoft', 'Internet Explorer', 'Quick Launch', 'User Pinned', 'TaskBar');

const SIZES = { small: 40, medium: 48, large: 56 };   // hauteur d'une case d'icône

let settings = null;
let log = console.log;
let win = null;
let overflowWin = null;     // panneau des applis en trop (bouton ⋯)
let proc = null;
let stopping = false;
let windows = [];       // fenêtres ouvertes
let pins = [];          // [{ id, name, path (exe ou .lnk), exe (cible) }]
const icons = new Map();
const windowIcons = new Map();   // icône réelle des fenêtres ouvertes, par programme
const shellIcons = new Map();    // icône donnée par Windows pour un raccourci / fichier (null = demandée)
let hiddenForFullscreen = false;
// Zone système : batterie présente ?, volume, réseau
const sys = { battery: null, volume: -1, mute: false, net: null };
let lastBounds = '';

const pinsFile = () => path.join(app.getPath('userData'), 'dock.json');
const norm = (p) => (p || '').toLowerCase();

// ---------- Applis épinglées ----------
function loadPins() {
  try {
    pins = JSON.parse(fs.readFileSync(pinsFile(), 'utf8'));
    // Les raccourcis sont relus à chaque démarrage (cible et icône à jour)
    pins = pins.map((p) => (/\.lnk$/i.test(p.path || '') ? { ...p, ...resolve(p.path) } : p));
    return;
  } catch { }
  pins = importWindowsPins();
  savePins();
}
function savePins() { try { fs.writeFileSync(pinsFile(), JSON.stringify(pins, null, 2)); } catch { } }

function resolve(p) {
  if (/\.lnk$/i.test(p) && process.platform === 'win32') {
    try {
      const l = shell.readShortcutLink(p);
      return { exe: l.target || '', icon: l.icon || '', iconIndex: Number.isFinite(l.iconIndex) ? l.iconIndex : 0 };
    } catch { }
  }
  return { exe: p, icon: '', iconIndex: 0 };
}

function makePin(p) {
  const r = resolve(p);
  return { id: Date.now() + Math.random(), name: path.basename(p).replace(/\.(lnk|exe)$/i, ''), path: p, ...r };
}

function importWindowsPins() {
  let files = [];
  try { files = fs.readdirSync(PINNED_DIR).filter((f) => /\.lnk$/i.test(f)); } catch { }
  const list = files.map((f) => makePin(path.join(PINNED_DIR, f)));
  // L'Explorateur de fichiers n'est souvent pas dans ce dossier : on l'ajoute en premier
  const explorer = path.join(process.env.WINDIR || 'C:\\Windows', 'explorer.exe');
  if (process.platform === 'win32' && !list.some((p) => norm(p.exe).endsWith('explorer.exe'))) {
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
async function state() {
  const items = [];
  const used = new Set();
  for (const p of pins) {
    const wins = windows.filter((w) => w.exe && norm(w.exe) === norm(p.exe));
    wins.forEach((w) => used.add(w.hwnd));
    items.push({
      key: 'pin:' + p.id, pinId: p.id, name: p.name, pinned: true,
      icon: await bestIcon(p.exe, p.path, p),
      windows: wins.map(slim), active: wins.some((w) => w.active)
    });
  }
  // Fenêtres ouvertes d'applis non épinglées, regroupées par programme
  const groups = new Map();
  for (const w of windows) {
    if (used.has(w.hwnd)) continue;
    const k = norm(w.exe) || 'hwnd:' + w.hwnd;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(w);
  }
  for (const [k, wins] of groups) {
    const exe = wins[0].exe;
    items.push({
      key: 'run:' + k, exe, name: exe ? path.basename(exe).replace(/\.exe$/i, '') : wins[0].title, pinned: false,
      icon: await bestIcon(exe, null), windows: wins.map(slim), active: wins.some((w) => w.active)
    });
  }
  return {
    items, size: settings.get('dock.size'), style: settings.get('dock.style'),
    replace: settings.get('dock.replace'), maxSlots: maxSlots(), sys
  };
}
const slim = (w) => ({ hwnd: w.hwnd, title: w.title, minimized: w.minimized, active: w.active });

let lastItems = [];     // dernières cases envoyées (pour retrouver ce qui a été cliqué)
async function push() {
  if (!win || win.isDestroyed()) return;
  const st = await state();
  lastItems = st.items;
  win.webContents.send('dock:state', st);
}

// ---------- Nombre d'applis visibles (comme Windows : au-delà, bouton ⋯) ----------
function maxSlots() {
  const chosen = settings.get('dock.maxApps');
  if (chosen) return chosen;
  // Automatique : ce qui tient dans 70 % de la largeur de l'écran, une fois retirés
  // Démarrer, la zone système et les boutons + / ⋯
  const d = screen.getPrimaryDisplay();
  const cell = (SIZES[settings.get('dock.size')] || SIZES.medium) + 4;
  const fixed = 380 + cell * 3;
  return Math.max(4, Math.min(24, Math.floor((d.workArea.width * 0.7 - fixed) / cell)));
}

// ---------- Panneau ⋯ ----------
function openOverflow(keys, anchor) {
  closeOverflow();
  if (!win || !keys || !keys.length) return;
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
}

// ---------- Fenêtre du dock ----------
function place(width) {
  if (!win || win.isDestroyed()) return;
  const d = screen.getPrimaryDisplay();
  const cell = SIZES[settings.get('dock.size')] || SIZES.medium;
  const h = cell + 20;
  const w = Math.min(Math.max(Math.round(width || 200), 120), d.workArea.width - 40);
  const margin = settings.get('dock.margin');
  // À la place de la barre Windows (bas de l'écran), ou au-dessus si on la garde
  const bottom = settings.get('dock.replace') ? d.bounds.y + d.bounds.height : d.workArea.y + d.workArea.height;
  const b = { x: Math.round(d.bounds.x + (d.bounds.width - w) / 2), y: bottom - h - margin, width: w, height: h };
  const key = JSON.stringify(b);
  if (key === lastBounds) return;
  lastBounds = key;
  win.setBounds(b);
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
function reserveSpace(heightDip) {
  if (!win || win.isDestroyed()) return;
  const on = settings.get('dock.replace') && settings.get('dock.reserve');
  const scale = screen.getPrimaryDisplay().scaleFactor || 1;
  const height = Math.ceil(heightDip * scale);             // en pixels réels de l'écran, au pixel près
  const key = on ? `${hwndOf(win)}:${height}` : 'off';
  if (key === reservedFor) return;
  reservedFor = key;
  send(on ? { cmd: 'appbar', on: true, hwnd: hwndOf(win), height } : { cmd: 'appbar', on: false });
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
  win.loadFile(path.join(__dirname, 'dock.html'));
  win.once('ready-to-show', () => { place(); if (!hiddenForFullscreen) win.showInactive(); push(); });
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
    if (ev.type === 'ready') {
      log('[dock] actif · barre Windows', ev.autohide ? 'déjà masquée automatiquement' : 'visible', '· batterie :', ev.battery ? 'oui' : 'non');
      sys.battery = !!ev.battery;
      if (settings.get('dock.replace')) send({ cmd: 'replace', on: true });
      reservedFor = '';
      if (lastDockHeight) setTimeout(() => reserveSpace(lastDockHeight), 500);
      shellIcons.clear();
      push();
    } else if (ev.type === 'windows') {
      windows = (ev.list || []).filter((w) => w && w.hwnd);
      push();
    } else if (ev.type === 'volume') {
      sys.volume = ev.level;
      sys.mute = !!ev.mute;
      if (win && !win.isDestroyed()) win.webContents.send('dock:sysState', sys);
    } else if (ev.type === 'fileicon') {
      shellIcons.set(ev.path, ev.png ? 'data:image/png;base64,' + ev.png : null);
      if (ev.png) push();
    } else if (ev.type === 'icon') {
      if (ev.png) { windowIcons.set(norm(ev.exe), 'data:image/png;base64,' + ev.png); push(); }
    } else if (ev.type === 'error') log('[dock] erreur :', ev.message);
  });
  proc.stderr.on('data', (d) => log('[dock]', d.toString().trim()));
  proc.on('exit', (code) => {
    proc = null;
    if (!stopping) { log('[dock] arrêté (code ' + code + '), relance dans 5 s'); setTimeout(startBridge, 5000); }
  });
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
  shell.openPath(target).then((err) => { if (err) log('[dock] impossible de lancer', target, ':', err); });
}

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
ipcMain.on('dock:click', (e, key) => { clickItem(key); if (overflowWin && e.sender === overflowWin.webContents) closeOverflow(); });
ipcMain.on('dock:menu', (_e, key) => contextMenu(key));
ipcMain.on('dock:overflow', (_e, keys, anchor) => (overflowWin ? closeOverflow() : openOverflow(keys, anchor)));
ipcMain.on('dock:start', () => send({ cmd: 'start' }));
// Zone système du dock : raccourcis de Windows
const SYS_KEYS = {
  quick: [0x5B, 0x41],     // Windows + A : réglages rapides (Wi-Fi, son, Bluetooth…)
  notif: [0x5B, 0x4E],     // Windows + N : notifications et calendrier
  desktop: [0x5B, 0x44]    // Windows + D : afficher le bureau
};
ipcMain.on('dock:volume', (_e, v) => send({ cmd: 'volume', delta: Number(v && v.delta) || 0, mute: !!(v && v.mute) }));
ipcMain.on('dock:sys', (_e, what) => {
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
  closeOverflow();
  stopBridge();
  if (win && !win.isDestroyed()) win.close();
  win = null;
  lastBounds = '';
}

function init(s, logger) {
  settings = s;
  log = logger;
  loadPins();
  if (settings.get('dock.enabled')) enable();

  settings.onChange((key, value) => {
    if (key === 'dock.enabled') value ? enable() : disable();
    if (!settings.get('dock.enabled')) return;
    if (key === 'dock.style') {
      send({ cmd: 'appbar', on: false });
      reservedFor = '';
      if (win) { win.destroy(); win = null; lastBounds = ''; }
      createWindow();
    }
    if (key === 'dock.size' || key === 'dock.margin' || key === 'dock.maxApps') { lastBounds = ''; push(); }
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
  if (hidden) win.hide(); else win.showInactive();
}

// État du réseau : le plus « utile » d'abord (avec Internet, puis Wi-Fi)
function setNet(list) {
  const nets = Array.isArray(list) ? list : [];
  const best = nets.find((n) => n.internet && n.type === 'wifi') || nets.find((n) => n.internet)
    || nets.find((n) => n.type === 'wifi') || nets[0] || null;
  sys.net = best ? { type: best.type, name: best.name, internet: !!best.internet } : { type: 'none' };
  if (win && !win.isDestroyed()) win.webContents.send('dock:sysState', sys);
}

// Pour l'aperçu / les tests : remplace la liste des fenêtres
function _testWindows(list) { windows = list; push(); }

module.exports = { init, stop: disable, setFullscreen, setNet, _testWindows, _testSys: (v) => { Object.assign(sys, v); push(); }, isOpen: () => !!win };
