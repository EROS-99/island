// Processus principal : crée la fenêtre transparente en haut de l'écran
const { app, BrowserWindow, screen, ipcMain, Tray, Menu, nativeImage, shell } = require('electron');
const fs = require('fs');
const path = require('path');
const { MediaBridge } = require('./media');
const { getLyrics } = require('./lyrics');
const shelf = require('./shelf');
const system = require('./system');
const { NotificationWatcher } = require('./notifications');

// Zone transparente qui contient la pilule (taille max ouverte + marge pour l'ombre)
const WIN_W = 480;
const WIN_H = 260;

let win = null;
let tray = null;
let media = null;
let notifs = null;

// Journal de diagnostic : %APPDATA%\island\island.log
let LOG_FILE = null;
function log(...parts) {
  const line = `[${new Date().toLocaleTimeString('fr-FR')}] ${parts.join(' ')}`;
  console.log(line);
  try {
    if (!LOG_FILE) LOG_FILE = path.join(app.getPath('userData'), 'island.log');
    fs.appendFileSync(LOG_FILE, line + '\n');
  } catch { /* pas grave */ }
}

function createWindow() {
  const display = screen.getPrimaryDisplay();
  const { x, y, width } = display.bounds;

  win = new BrowserWindow({
    width: WIN_W,
    height: WIN_H,
    x: Math.round(x + (width - WIN_W) / 2),
    y: y,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  // Au-dessus de tout, même des applis plein écran
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setVisibleOnAllWorkspaces(true);

  // Par défaut, les clics traversent la zone transparente.
  // "forward" laisse passer les mouvements de souris pour détecter le survol.
  win.setIgnoreMouseEvents(true, { forward: true });
  capturing = false;

  win.loadFile(path.join(__dirname, 'index.html'));
  win.once('ready-to-show', () => win.showInactive());
}

// ---------- Mises à jour automatiques (via GitHub) ----------
let updateReady = null;   // version téléchargée, prête à installer

function setupUpdates() {
  if (!app.isPackaged) return;   // pas de mise à jour en mode développement (npm start)
  let autoUpdater;
  try { ({ autoUpdater } = require('electron-updater')); } catch (e) { log('[maj] indisponible :', e.message); return; }
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.logger = { info: (m) => log('[maj]', m), warn: (m) => log('[maj]', m), error: (m) => log('[maj] erreur', m), debug: () => {} };

  autoUpdater.on('update-available', (i) => log('[maj] nouvelle version', i.version, ': téléchargement…'));
  autoUpdater.on('update-not-available', () => log('[maj] Island est à jour'));
  autoUpdater.on('error', (e) => log('[maj] erreur :', e && e.message));
  autoUpdater.on('update-downloaded', (i) => {
    updateReady = i.version;
    log('[maj] version', i.version, 'prête');
    refreshTray();
    if (win && !win.isDestroyed()) win.webContents.send('update:ready', i.version);
  });

  const check = () => autoUpdater.checkForUpdates().catch((e) => log('[maj] vérification impossible :', e.message));
  setTimeout(check, 15 * 1000);                 // peu après le démarrage
  setInterval(check, 6 * 60 * 60 * 1000);       // puis toutes les 6 heures
  module.exports.checkUpdates = check;
  module.exports.installUpdate = () => autoUpdater.quitAndInstall(false, true);
}

// ---------- Lancement au démarrage de Windows ----------
function startupEnabled() {
  return app.isPackaged && app.getLoginItemSettings().openAtLogin;
}
function setStartup(on) {
  if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: on });
}
// Au tout premier lancement de la version installée, on active le démarrage auto
function firstRunStartup() {
  if (!app.isPackaged) return;
  const flag = path.join(app.getPath('userData'), 'first-run.done');
  if (!fs.existsSync(flag)) {
    setStartup(true);
    try { fs.writeFileSync(flag, new Date().toISOString()); } catch { }
  }
}

// ---------- Icône près de l'horloge ----------
function createTray() {
  // Icône claire, avec une version haute résolution pour les écrans à 125-200 %
  const icon = nativeImage.createFromPath(path.join(__dirname, '..', 'assets', 'tray16.png'));
  icon.addRepresentation({ scaleFactor: 2, buffer: fs.readFileSync(path.join(__dirname, '..', 'assets', 'tray32.png')) });
  tray = new Tray(icon);
  tray.on('click', () => tray.popUpContextMenu());
  refreshTray();
}

function menuItems() {
  const items = [];
  if (updateReady) {
    items.push({ label: `Installer la version ${updateReady} et redémarrer`, click: () => module.exports.installUpdate() });
    items.push({ type: 'separator' });
  }
  items.push(
    { label: 'Lancer au démarrage de Windows', type: 'checkbox', enabled: app.isPackaged,
      checked: startupEnabled(), click: (mi) => { setStartup(mi.checked); refreshTray(); } },
    { label: 'Rechercher les mises à jour', enabled: app.isPackaged,
      click: () => module.exports.checkUpdates && module.exports.checkUpdates() },
    { type: 'separator' },
    { label: 'Ouvrir le journal', click: () => LOG_FILE && shell.openPath(LOG_FILE) },
    { label: 'Recharger', click: () => win && win.reload() },
    { label: 'Outils de dév.', click: () => win && win.webContents.openDevTools({ mode: 'detach' }) },
    { type: 'separator' },
    { label: `Quitter Island ${app.getVersion()}`, click: () => app.quit() }
  );
  return items;
}

function refreshTray() {
  if (!tray) return;
  tray.setToolTip('Island ' + app.getVersion() + (updateReady ? ' (mise à jour prête)' : ''));
  tray.setContextMenu(Menu.buildFromTemplate(menuItems()));
}

// Clic droit sur la pilule : même menu que l'icône
ipcMain.on('menu:show', () => {
  if (win && !win.isDestroyed()) Menu.buildFromTemplate(menuItems()).popup({ window: win });
});

// ---------- Gestion de la souris ----------
// Les clics traversent la fenêtre transparente, SAUF quand le curseur est sur la pilule
// ou que la pilule est ouverte. On surveille la position du curseur : ça marche
// aussi pendant un glisser-déposer depuis l'Explorateur.
let rendererOpen = false;   // la pilule est ouverte
let pillWidth = 180;        // taille de la pilule fermée (envoyée par l'interface)
let pillHeight = 34;
let capturing = false;
let outSince = 0;

function setCapture(on) {
  if (on === capturing || !win) return;
  capturing = on;
  win.setIgnoreMouseEvents(!on, { forward: true });
}

function watchCursor() {
  setInterval(() => {
    if (!win || win.isDestroyed()) return;
    const c = screen.getCursorScreenPoint();
    const b = win.getBounds();
    const cx = b.x + b.width / 2;
    const onPill = c.y >= b.y && c.y <= b.y + pillHeight + 12 && Math.abs(c.x - cx) <= pillWidth / 2 + 4;
    const inWin = c.x >= b.x && c.x <= b.x + b.width && c.y >= b.y && c.y <= b.y + b.height;

    setCapture(rendererOpen || onPill);

    // Sécurité : si la souris est partie mais que la pilule est restée ouverte, on la ferme
    if (rendererOpen && !inWin) {
      if (!outSince) outSince = Date.now();
      else if (Date.now() - outSince > 700) {
        outSince = 0;
        win.webContents.send('island:force-close');
      }
    } else outSince = 0;
  }, 80);
}

ipcMain.on('island:hover', (_e, isOpen) => {
  rendererOpen = !!isOpen;
  if (isOpen) setCapture(true);
});
ipcMain.on('app:log', (_e, msg) => log(msg));
ipcMain.on('island:width', (_e, w, h) => {
  if (Number.isFinite(w)) pillWidth = w;
  if (Number.isFinite(h)) pillHeight = h;
});

// ---------- Système et météo ----------
ipcMain.handle('sys:stats', () => system.stats());
ipcMain.handle('sys:weather', () => system.weather());

// ---------- Notifications Windows ----------
ipcMain.handle('notif:list', () => (notifs ? notifs.recent() : []));

// ---------- Étagère à fichiers ----------
ipcMain.handle('shelf:list', () => shelf.list());
ipcMain.handle('shelf:add', (_e, paths) => shelf.add(Array.isArray(paths) ? paths : []));
ipcMain.handle('shelf:remove', (_e, p) => shelf.remove(p));
ipcMain.handle('shelf:clear', () => shelf.clear());
ipcMain.on('shelf:open', (_e, p) => shelf.open(p));
ipcMain.on('shelf:reveal', (_e, p) => shelf.reveal(p));
ipcMain.on('shelf:drag', (event, p) => {
  if (!shelf.has(p) || !fs.existsSync(p)) return;
  const icon = shelf.iconFor(p) || nativeImage.createFromPath(path.join(__dirname, '..', 'assets', 'icon32.png'));
  event.sender.startDrag({ file: p, icon });
});

// --- Musique ---
ipcMain.on('media:cmd', (_e, cmd) => media && media.send(cmd));
ipcMain.handle('lyrics:get', (_e, info) => getLyrics(info));

// Une seule instance à la fois
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.whenReady().then(() => {
    createWindow();
    createTray();

    try { fs.writeFileSync(path.join(app.getPath('userData'), 'island.log'), ''); } catch { }
    log('Island', app.getVersion(), 'démarré', app.isPackaged ? '(installé)' : '(mode développement)');
    firstRunStartup();
    refreshTray();
    setupUpdates();

    media = new MediaBridge((state) => {
      if (win && !win.isDestroyed()) win.webContents.send('media:update', state);
    }, log);
    media.start();

    if (process.platform === 'win32') {
      notifs = new NotificationWatcher((n) => {
        log('[notifs]', n.app, '-', n.title);
        if (win && !win.isDestroyed()) win.webContents.send('notif:new', n);
      }, log);
      notifs.start();
    }

    shelf.init();
    watchCursor();

    // Recentrer si l'écran change (résolution, 2e écran…)
    screen.on('display-metrics-changed', () => {
      if (!win) return;
      const { x, y, width } = screen.getPrimaryDisplay().bounds;
      win.setBounds({ x: Math.round(x + (width - WIN_W) / 2), y, width: WIN_W, height: WIN_H });
    });
  });

  app.on('before-quit', () => { if (media) media.stop(); if (notifs) notifs.stop(); });
  app.on('window-all-closed', () => app.quit());
}
