// Processus principal : crée la fenêtre transparente en haut de l'écran
const { app, BrowserWindow, screen, ipcMain, Tray, Menu, nativeImage, shell, dialog, powerMonitor, Notification } = require('electron');
const fs = require('fs');
const path = require('path');
const { MediaBridge } = require('./media');
const { getLyrics } = require('./lyrics');
const shelf = require('./shelf');
const system = require('./system');
const { NotificationWatcher } = require('./notifications');
const settings = require('./settings');
const { DownloadWatcher } = require('./downloads');
const { DeviceWatcher } = require('./devices');
const { KeyWatcher } = require('./keys');
const dock = require('./dock');
const cursors = require('./cursors');
const clips = require('./clipboard');
const lock = require('./lock');
const files = require('./files');

// Zone transparente qui contient la pilule (taille max ouverte + marge pour l'ombre)
const WIN_W = 480;
const WIN_H = 260;

let win = null;
let settingsWin = null;
let tray = null;
let media = null;
let notifs = null;
let downloads = null;
let devices = null;
let keys = null;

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

// ---------- Taille de la pilule ----------
function scale() {
  const v = settings.get('size');
  if (v !== 'auto') return v;
  // Auto : un peu plus grand sur les grands écrans
  return screen.getPrimaryDisplay().size.width >= 2400 ? 1.15 : 1;
}

// Deux styles : « pill » (pilule flottante) ou « notch » (encoche collée en haut, façon NotchNook)
const isNotch = () => settings.get('island.design') === 'notch';
const pageFile = () => path.join(__dirname, 'index.html');
function placeWindow() {
  if (!win || win.isDestroyed()) return;
  const z = scale();
  const w = Math.round(WIN_W * z);
  const h = Math.round(WIN_H * z);
  const { x, y, width } = screen.getPrimaryDisplay().bounds;
  const pos = isNotch() ? 'center' : settings.get('appearance.position');
  const left = pos === 'left' ? x : pos === 'right' ? x + width - w : Math.round(x + (width - w) / 2);
  const top = isNotch() ? y : y + Math.round(settings.get('appearance.offsetY') * z);
  win.setBounds({ x: left, y: top, width: w, height: h });
  win.webContents.setZoomFactor(z);
}

// Pilule visible ? (désactivée dans les paramètres, ou cachée en plein écran)
function updateVisibility() {
  if (!win || win.isDestroyed()) return;
  const show = settings.get('island.enabled') && !hiddenForFullscreen;
  if (show && !win.isVisible()) win.showInactive();
  if (!show && win.isVisible()) win.hide();
}

function createWindow() {
  win = new BrowserWindow({
    width: WIN_W,
    height: WIN_H,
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

  win.loadFile(pageFile());
  win.webContents.on('did-finish-load', placeWindow);
  win.once('ready-to-show', () => { placeWindow(); updateVisibility(); });
}

// ---------- Masquer en plein écran ----------
// media.ps1 envoie l'état de Windows : 2 = appli plein écran, 3 = jeu (Direct3D), 4 = présentation
let hiddenForFullscreen = false;
function handleScreenState(fs) {
  if (!win || win.isDestroyed() || fs === undefined) return;
  const hide = settings.get('hideFullscreen') && [2, 3, 4].includes(fs);
  if (hide === hiddenForFullscreen) return;
  hiddenForFullscreen = hide;
  log(hide ? '[écran] plein écran détecté : pilule masquée' : '[écran] fin du plein écran');
  updateVisibility();
  dock.setFullscreen(hide);
}

// ---------- Fenêtre des paramètres ----------
function openSettings(section) {
  if (settingsWin && !settingsWin.isDestroyed()) {
    if (section) settingsWin.webContents.send('settings:goto', section);
    settingsWin.show();
    settingsWin.focus();
    return;
  }
  settingsWin = new BrowserWindow({
    width: 760,
    height: 560,
    resizable: false,
    maximizable: false,
    frame: false,
    backgroundColor: '#1c1c1e',
    title: 'Paramètres Island',
    icon: path.join(__dirname, '..', 'assets', 'icon256.png'),
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      partition: 'persist:settings'   // zoom indépendant de la pilule
    }
  });
  settingsWin.loadFile(path.join(__dirname, 'settings.html'), { hash: section || '' });
  settingsWin.once('ready-to-show', () => settingsWin.show());
  settingsWin.on('closed', () => { settingsWin = null; });
}

// ---------- Mises à jour automatiques (via GitHub) ----------
let updateReady = null;   // version téléchargée, prête à installer
let updateStatus = 'dev'; // dev | idle | checking | none | downloading | ready | error
let updateProgress = null; // { version, percent, speed } pendant le téléchargement

function setUpdateStatus(st) {
  updateStatus = st;
  broadcast('update:status', st);
}
function broadcast(channel, ...args) {
  for (const w of BrowserWindow.getAllWindows()) {
    if (!w.isDestroyed()) w.webContents.send(channel, ...args);
  }
}

// Tout arrêter proprement (fermeture normale, ou avant une mise à jour)
let cleaned = false;
function cleanup() {
  if (cleaned) return;
  cleaned = true;
  try { for (const w of [media, notifs, downloads, devices, keys]) if (w) w.stop(); } catch { }
  try { dock.stop(); } catch { }   // remet la barre Windows comme avant
  try { clips.stop(); } catch { }
  try { files.stop(); } catch { }
}

function setupUpdates() {
  if (!app.isPackaged) return;   // pas de mise à jour en mode développement (npm start)
  let autoUpdater;
  try { ({ autoUpdater } = require('electron-updater')); } catch (e) { log('[maj] indisponible :', e.message); return; }
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.logger = { info: (m) => log('[maj]', m), warn: (m) => log('[maj]', m), error: (m) => log('[maj] erreur', m), debug: () => {} };

  setUpdateStatus('idle');
  autoUpdater.on('checking-for-update', () => setUpdateStatus('checking'));
  autoUpdater.on('update-available', (i) => {
    log('[maj] nouvelle version', i.version, ': téléchargement…');
    updateProgress = { version: i.version, percent: 0 };
    setUpdateStatus('downloading');
    broadcast('update:progress', updateProgress);
  });
  // Avancement du téléchargement : visible dans Paramètres → À propos et au survol de l'icône d'Island
  let lastLogged = -1;
  autoUpdater.on('download-progress', (p) => {
    const pct = Math.floor(p.percent || 0);
    updateProgress = { ...updateProgress, percent: pct, speed: Math.round((p.bytesPerSecond || 0) / 1024) };
    broadcast('update:progress', updateProgress);
    if (tray) tray.setToolTip(`Island ${app.getVersion()} · téléchargement de ${updateProgress.version || 'la mise à jour'} : ${pct} %`);
    if (Math.floor(pct / 25) !== lastLogged) { lastLogged = Math.floor(pct / 25); log(`[maj] téléchargement : ${pct} % (${updateProgress.speed} Ko/s)`); }
  });
  autoUpdater.on('update-not-available', () => { log('[maj] Island est à jour'); setUpdateStatus('none'); });
  autoUpdater.on('error', (e) => { log('[maj] erreur :', e && e.message); setUpdateStatus('error'); });
  autoUpdater.on('update-downloaded', (i) => {
    updateReady = i.version;
    setUpdateStatus('ready');
    log('[maj] version', i.version, 'prête');
    refreshTray();
    broadcast('update:ready', i.version);   // pilule et dock : bouton « Mettre à jour » visible
    try {
      new Notification({ title: `Island ${i.version} est prête`,
        body: 'Elle s\'installera toute seule dès que tu ne touches plus au PC pendant 2 minutes (ou clique ici pour l\'installer maintenant).',
        icon: path.join(__dirname, '..', 'assets', 'icon256.png') })
        .on('click', () => module.exports.installUpdate()).show();
    } catch { }
    // Island ne se quitte presque jamais (il démarre avec Windows) : on n'attend pas qu'il soit fermé.
    // Juste après le démarrage, on installe tout de suite ; sinon, dès que le PC est inactif 2 min.
    if (process.uptime() < 180) { log('[maj] installation au démarrage'); setTimeout(() => module.exports.installUpdate(), 4000); return; }
    clearInterval(idleTimer);
    idleTimer = setInterval(() => {
      let idle = 0;
      try { idle = powerMonitor.getSystemIdleTime(); } catch { }
      if (idle >= 120) { clearInterval(idleTimer); log('[maj] PC inactif : installation de', i.version); module.exports.installUpdate(); }
    }, 30 * 1000);
  });
  let idleTimer = null;

  const check = () => {
    if (updateStatus === 'ready') { broadcast('update:ready', updateReady); return; }
    if (updateStatus === 'downloading' || updateStatus === 'checking') { broadcast('update:status', updateStatus); return; }
    setUpdateStatus('checking');
    autoUpdater.checkForUpdates().catch((e) => { log('[maj] vérification impossible :', e.message); setUpdateStatus('error'); });
  };
  setTimeout(check, 15 * 1000);                 // peu après le démarrage
  setInterval(check, 3 * 60 * 60 * 1000);       // puis toutes les 3 heures
  module.exports.checkUpdates = check;
  // Installation silencieuse puis relance automatique d'Island
  let installing = false;
  module.exports.installUpdate = () => {
    if (installing) return;
    installing = true;
    let file = null;
    try { file = autoUpdater.installerPath; } catch { }
    log('[maj] installation demandée · installateur :', file || '(introuvable)');
    try { autoUpdater.quitAndInstall(true, true); } catch (e) { log('[maj] installation impossible :', e.message); }
    // Plan B : si Island tourne encore 6 s plus tard, la mise à jour n'a pas pu se lancer.
    // On lance nous-mêmes l'installateur déjà téléchargé (silencieux, puis Island se relance).
    setTimeout(() => {
      if (!file || !fs.existsSync(file)) {
        log('[maj] installateur introuvable : ouverture de la page de téléchargement');
        shell.openExternal('https://github.com/EROS-99/island/releases/latest');
        installing = false;
        return;
      }
      log('[maj] plan B : lancement direct de', path.basename(file));
      try {
        require('child_process').spawn(file, ['--updated', '/S', '--force-run'], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
        cleanup();          // remet la barre Windows, arrête les scripts…
        app.exit(0);        // l'installateur attend qu'Island soit fermé
      } catch (e) { log('[maj] plan B impossible :', e.message); installing = false; }
    }, 6000);
  };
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
    { label: 'Paramètres…', click: () => openSettings() },
    { label: 'Lecteur Island (musique)', click: () => files.openPlayer([], 0) },
    { label: 'Fichiers Island', click: () => files.reveal(null) },
    { label: 'Écran de verrouillage', enabled: !!settings.get('lock.enabled'), click: () => setTimeout(() => lock.show('menu'), 300) },
    { label: 'Afficher la pilule', type: 'checkbox', checked: settings.get('island.enabled'),
      click: (mi) => settings.set('island.enabled', mi.checked) },
    { type: 'separator' },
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
let altDown = false;        // touche Alt enfoncée (via keys.ps1)
let fgBrowser = false;      // l'appli au premier plan est un navigateur web
let mediaPlaying = false;   // musique / vidéo en lecture
const BROWSERS = /^(brave|chrome|chromium|msedge|firefox|opera|opera_gx|vivaldi|arc|librewolf|waterfox|floorp|zen|yandex|browser|thorium|iexplore)$/;
let onPillSince = 0;
let passSig = '';
// Mode « navigateur » : dans un navigateur web, la pilule devient transparente au survol
// (clic rapide = sur les onglets derrière) et ne s'ouvre qu'après le délai choisi (1 à 15 s). Ailleurs : normale.
const dwellMs = () => Math.min(15, Math.max(1, Number(settings.get('island.dwell')) || 3.5)) * 1000;

function setCapture(on) {
  if (on === capturing || !win) return;
  capturing = on;
  win.setIgnoreMouseEvents(!on, { forward: true });
}

function watchCursor() {
  let restUntil = 0;   // souris loin de la pilule : on regarde 5 fois par seconde au lieu de 20
  setInterval(() => {
    if (!win || win.isDestroyed() || !win.isVisible()) return;
    if (!capturing && Date.now() < restUntil) return;
    const c = screen.getCursorScreenPoint();
    const b = win.getBounds();
    if (!capturing && (c.y > b.y + b.height + 160 || c.x < b.x - 160 || c.x > b.x + b.width + 160)) restUntil = Date.now() + 200;
    const cx = b.x + b.width / 2;
    const z = scale();
    const pos = isNotch() ? 'center' : settings.get('appearance.position');
    // Zone réelle de la pilule (fermée ou ouverte : sa taille est envoyée par l'interface)
    const inRect = (m) => {
      const pw = (pillWidth + 8 + 2 * m) * z;
      const pl = pos === 'left' ? b.x + (8 - m) * z : pos === 'right' ? b.x + b.width - (8 - m) * z - pw : cx - pw / 2;
      return c.y >= b.y && c.y <= b.y + (8 + pillHeight + 4 + m) * z && c.x >= pl && c.x <= pl + pw;
    };
    const onPill = inRect(0);
    const nearPill = inRect(14);   // petite marge quand elle est ouverte (le temps qu'elle grandisse)

    // Cliquer derrière la pilule :
    // - dwell  : la pilule ne prend la souris qu'après un court arrêt dessus (clic rapide = derrière)
    // - alt    : comme avant, sauf Alt maintenu
    // - always : jamais, sauf Alt maintenu (Alt + survol = ouvrir)
    // Dans tous les modes (sauf « jamais »), Alt maintenu = transparente et traversable.
    const now = Date.now();
    if (onPill) { if (!onPillSince) onPillSince = now; } else onPillSince = 0;
    const mode = settings.get('island.passThrough');
    let blocked = false, ghost = false;
    if (mode === 'always') { blocked = !altDown; ghost = onPill && !altDown && !rendererOpen; }
    else if (mode !== 'off') {
      const waiting = mode === 'dwell' && fgBrowser && !rendererOpen && now - onPillSince < dwellMs();
      blocked = altDown || waiting;
      ghost = (altDown && (onPill || rendererOpen)) || (waiting && onPill);
    }
    if (altDown && rendererOpen && mode !== 'off' && mode !== 'always') win.webContents.send('island:force-close');
    const sig = `${blocked}|${ghost}|${onPill}`;
    if (sig !== passSig) { passSig = sig; win.webContents.send('island:pass', { blocked, ghost, over: onPill }); }

    // La pilule ne prend la souris que sur elle-même : à côté, les clics passent toujours
    setCapture(!blocked && (onPill || (rendererOpen && nearPill)));

    // Sécurité : si la souris est partie mais que la pilule est restée ouverte, on la ferme
    if (rendererOpen && !nearPill) {
      if (!outSince) outSince = Date.now();
      else if (Date.now() - outSince > 700) {
        outSince = 0;
        win.webContents.send('island:force-close');
      }
    } else outSince = 0;
  }, 50);
}

ipcMain.on('island:hover', (_e, isOpen) => {
  rendererOpen = !!isOpen;
});
ipcMain.on('app:log', (_e, msg) => log(msg));

// Îlot du dock : minuteur (venant de la pilule) et commandes
ipcMain.on('timer:state', (_e, st) => dock.setTimer(st));
ipcMain.on('side:cmd', (_e, c) => {
  if (!c) return;
  if (c.media && media) media.send(c.media);                       // toggle / next / prev
  if (c.timer && win && !win.isDestroyed()) win.webContents.send('timer:cmd', c.timer);
});
ipcMain.on('island:width', (_e, w, h) => {
  if (Number.isFinite(w)) pillWidth = w;
  if (Number.isFinite(h)) pillHeight = h;
});

// ---------- Paramètres ----------
ipcMain.on('settings:getSync', (e) => { e.returnValue = settings.all(); });
ipcMain.handle('settings:set', (_e, key, value) => settings.set(key, value));
ipcMain.on('settings:open', (_e, section) => openSettings(section));
ipcMain.handle('settings:startup', (_e, on) => {
  if (typeof on === 'boolean') { setStartup(on); refreshTray(); }
  return { packaged: app.isPackaged, on: startupEnabled() };
});
ipcMain.handle('settings:searchPlace', (_e, q) => system.searchPlace(String(q || '')));
ipcMain.handle('settings:notifApps', () => {
  const names = new Set(settings.get('notif.muted'));
  for (const n of (notifs ? notifs.recent() : [])) names.add(n.app);
  return [...names].sort((a, b) => a.localeCompare(b, 'fr'));
});
ipcMain.handle('app:info', () => ({
  version: app.getVersion(), packaged: app.isPackaged, update: updateStatus, updateReady, updateProgress
}));
ipcMain.on('app:action', (_e, action) => {
  if (action === 'check-updates') { if (module.exports.checkUpdates) module.exports.checkUpdates(); else broadcast('update:status', 'dev'); }
  else if (action === 'install-update' && updateReady) module.exports.installUpdate();
  else if (action === 'open-log' && LOG_FILE) shell.openPath(LOG_FILE);
  else if (action === 'open-github') shell.openExternal('https://github.com/EROS-99/island/releases');
  else if (action === 'quit') app.quit();
  else if (action === 'close-settings' && settingsWin) settingsWin.close();
  else if (action === 'shelf-clear') shelf.clear().then((l) => broadcast('shelf:changed', l));
});

// Effets d'un réglage modifié, puis diffusion à toutes les fenêtres
settings.onChange((key, value, allSettings) => {
  if (key === 'size') placeWindow();
  if (key === 'island.design' && win && !win.isDestroyed()) {
    log('[pilule] style :', value);
    placeWindow();   // la page change de forme toute seule (réglage reçu)
  }
  if (key === 'weather.place') system.setPlace(value);
  if (key === 'shelf.max') shelf.setMax(value);
  if (key === 'hideFullscreen' && !value && hiddenForFullscreen) handleScreenState(0);
  if (key === 'island.enabled') { updateVisibility(); refreshTray(); }
  if (key === 'appearance.position' || key === 'appearance.offsetY') placeWindow();
  if (key.startsWith('clip.')) {
    clips.configure({ enabled: settings.get('clip.enabled'), max: settings.get('clip.max') });
    if (key === 'clip.max') broadcast('clip:changed', clips.list());
  }
  broadcast('settings:changed', allSettings, key);
});

// ---------- Image de fond (inactivité) ----------
// L'image choisie est copiée dans %APPDATA%\island\idle : elle reste même si l'originale est déplacée.
const IDLE_DIR = () => path.join(app.getPath('userData'), 'idle');

ipcMain.handle('idle:pickImage', async () => {
  const res = await dialog.showOpenDialog(settingsWin || win, {
    title: 'Image de fond de la pilule',
    properties: ['openFile'],
    filters: [{ name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'webp', 'bmp', 'gif'] }]
  });
  if (res.canceled || !res.filePaths[0]) return false;
  const src = res.filePaths[0];
  const img = nativeImage.createFromPath(src);
  if (img.isEmpty()) return false;
  // Réduite à 1200 px de large : plus légère, et largement assez pour la pilule
  const small = img.getSize().width > 1200 ? img.resize({ width: 1200, quality: 'good' }) : img;
  fs.mkdirSync(IDLE_DIR(), { recursive: true });
  for (const f of fs.readdirSync(IDLE_DIR())) { try { fs.unlinkSync(path.join(IDLE_DIR(), f)); } catch { } }
  const dest = path.join(IDLE_DIR(), `fond-${Date.now()}.jpg`);
  fs.writeFileSync(dest, small.toJPEG(88));
  settings.set('idle.image', dest);
  return true;
});

ipcMain.handle('idle:image', () => {
  const p = settings.get('idle.image');
  // Seulement une image rangée par Island lui-même
  if (!p || path.dirname(p) !== IDLE_DIR() || !fs.existsSync(p)) return null;
  return 'data:image/jpeg;base64,' + fs.readFileSync(p).toString('base64');
});

ipcMain.on('idle:clearImage', () => {
  const p = settings.get('idle.image');
  if (p && path.dirname(p) === IDLE_DIR()) { try { fs.unlinkSync(p); } catch { } }
  settings.set('idle.image', '');
});

// ---------- Curseurs ----------
const CURSOR_DIR = () => path.join(app.getPath('userData'), 'curseur-image');
ipcMain.handle('cursor:pickImage', async () => {
  const res = await dialog.showOpenDialog(settingsWin || win, {
    title: 'Image pour le curseur',
    properties: ['openFile'],
    filters: [{ name: 'Images', extensions: ['png', 'gif', 'webp', 'jpg', 'jpeg', 'bmp', 'ico'] }]
  });
  if (res.canceled || !res.filePaths[0]) return false;
  const img = nativeImage.createFromPath(res.filePaths[0]);
  if (img.isEmpty()) return false;
  // Gardée en PNG (transparence conservée), 256 px au plus
  const { width, height } = img.getSize();
  const small = Math.max(width, height) > 256 ? img.resize(width >= height ? { width: 256, quality: 'best' } : { height: 256, quality: 'best' }) : img;
  fs.mkdirSync(CURSOR_DIR(), { recursive: true });
  for (const f of fs.readdirSync(CURSOR_DIR())) { try { fs.unlinkSync(path.join(CURSOR_DIR(), f)); } catch { } }
  const dest = path.join(CURSOR_DIR(), `curseur-${Date.now()}.png`);
  fs.writeFileSync(dest, small.toPNG());
  settings.set('cursor.custom', dest);
  settings.set('cursor.theme', 'custom');
  return true;
});
ipcMain.handle('cursor:image', () => {
  const p = settings.get('cursor.custom');
  if (!p || path.dirname(p) !== CURSOR_DIR() || !fs.existsSync(p)) return null;
  return 'data:image/png;base64,' + fs.readFileSync(p).toString('base64');
});

ipcMain.on('idle:test', () => { if (win && !win.isDestroyed()) win.webContents.send('idle:test'); });

// ---------- Textes copiés ----------
ipcMain.handle('clip:list', () => clips.list());
ipcMain.handle('clip:copy', (_e, id) => clips.copy(id));
ipcMain.on('clip:remove', (_e, id) => clips.remove(id));
ipcMain.on('clip:clear', () => clips.clear());
ipcMain.on('clip:add', (_e, text) => clips.add(String(text || '')));

// ---------- Système et météo ----------
ipcMain.handle('sys:stats', () => system.stats());
ipcMain.handle('sys:weather', () => system.weather());

// ---------- Notifications Windows ----------
ipcMain.handle('notif:list', () => (notifs ? notifs.recent() : []));
// Clic sur une notification : ouvrir l'appli qui l'a envoyée (au bon endroit si elle l'a prévu)
const BAD_SCHEMES = /^(file|javascript|vbscript|data|ms-msdt|search-ms|search|ms-search|ms-officecmd|ms-appinstaller|ms-cxh|ms-cxh-full|shell|res):/i;
ipcMain.on('notif:open', (_e, id) => {
  const n = (notifs ? notifs.recent() : []).find((x) => x.id === id);
  if (!n) return;
  if (n.launch && /^[a-z][a-z0-9+.-]*:/i.test(n.launch) && !BAD_SCHEMES.test(n.launch)) {
    shell.openExternal(n.launch).catch(() => dock.focusApp(n.appId));
    log('[notifs] ouverture :', n.app, '→', n.launch.split(':')[0] + ':…');
    return;
  }
  if (!dock.focusApp(n.appId)) log('[notifs] impossible de retrouver l\'appli de', n.app);
});

// ---------- Étagère à fichiers ----------
ipcMain.handle('shelf:list', () => shelf.list());
ipcMain.handle('shelf:add', (_e, paths) => shelf.add(Array.isArray(paths) ? paths : []));
ipcMain.handle('shelf:remove', (_e, p) => shelf.remove(p));
ipcMain.handle('shelf:clear', () => shelf.clear());
ipcMain.on('shelf:open', (_e, p) => shelf.open(p));
ipcMain.on('shelf:reveal', (_e, p) => { if (!shelf.has(p)) return; if (!files.openFolder(p)) shelf.reveal(p); });
ipcMain.on('shelf:drag', (event, p) => {
  if (!shelf.has(p) || !fs.existsSync(p)) return;
  const icon = shelf.iconFor(p) || nativeImage.createFromPath(path.join(__dirname, '..', 'assets', 'icon32.png'));
  event.sender.startDrag({ file: p, icon });
});

// --- Musique ---
ipcMain.on('media:cmd', (_e, cmd) => media && media.send(cmd));
ipcMain.handle('lyrics:get', (_e, info) => getLyrics(info));

// Filet de sécurité : une erreur imprévue est notée dans le journal,
// sans fenêtre d'erreur et sans arrêter Island
process.on('uncaughtException', (e) => { try { log('[erreur]', e && e.stack ? e.stack : String(e)); } catch { } });
process.on('unhandledRejection', (e) => { try { log('[erreur]', e && e.stack ? e.stack : String(e)); } catch { } });

// « Island.exe --open-folder "C:\\…" » : ouvrir ce dossier dans Fichiers Island
function folderArg(argv) {
  const i = (argv || []).indexOf('--open-folder');
  return i >= 0 && argv[i + 1] ? argv[i + 1] : null;
}
ipcMain.on('files:open', (_e, p) => files.reveal(p || null));

// Une seule instance à la fois
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.whenReady().then(() => {
    settings.load();
    system.setPlace(settings.get('weather.place'));
    shelf.setMax(settings.get('shelf.max'));
    createWindow();
    createTray();

    // Le journal de la session précédente est gardé à côté (utile pour comprendre une mise à jour ratée)
    try {
      const L = path.join(app.getPath('userData'), 'island.log');
      if (fs.existsSync(L)) fs.renameSync(L, path.join(app.getPath('userData'), 'island-precedent.log'));
    } catch { }
    log('Island', app.getVersion(), 'démarré', app.isPackaged ? '(installé)' : '(mode développement)', '·', process.execPath);
    firstRunStartup();
    refreshTray();
    setupUpdates();

    media = new MediaBridge((state) => {
      handleScreenState(state.fs);
      mediaPlaying = !!(state.active && state.status === 'Playing');
      dock.setMedia(state);
      lock.setMedia(state);
      if (win && !win.isDestroyed()) win.webContents.send('media:update', state);
    }, log);
    media.start();

    if (process.platform === 'win32') {
      notifs = new NotificationWatcher((n) => {
        log('[notifs]', n.app, '-', n.title);
        lock.notif(n);
        if (win && !win.isDestroyed()) win.webContents.send('notif:new', n);
      }, log);
      notifs.start();
    }

    shelf.init();
    watchCursor();

    // Activités : téléchargements, appareils, réseau
    const sendActivity = (ev) => { if (win && !win.isDestroyed()) win.webContents.send('activity', ev); };
    downloads = new DownloadWatcher(app.getPath('downloads'), async (ev) => {
      if (ev.type === 'done') {
        log('[téléch.]', ev.kind === 'download' ? 'terminé :' : 'reçu :', ev.name);
        if (settings.get('activity.addToShelf')) broadcast('shelf:changed', await shelf.add([ev.path]));
      }
      sendActivity({ source: 'download', ...ev });
    }, log);
    downloads.start();

    devices = new DeviceWatcher((ev) => {
      if (ev.type === 'netstate') { dock.setNet(ev.list); return; }   // état du réseau → icône Wi-Fi du dock
      sendActivity({ source: 'device', ...ev });
    }, log);
    devices.start();

    // Textes copiés
    clips.start(
      { enabled: settings.get('clip.enabled'), max: settings.get('clip.max') },
      (list) => broadcast('clip:changed', list),
      (kind) => sendActivity({ source: 'clipboard', type: 'copied', kind })   // jamais le contenu
    );

    // Verr. Maj + signal de copie (Windows)
    keys = new KeyWatcher((ev) => {
      if (ev.type === 'alt') altDown = !!ev.down;
      else if (ev.type === 'fg') fgBrowser = BROWSERS.test(ev.app || '');
      else if (ev.type === 'caps') sendActivity({ source: 'keys', type: 'caps', on: ev.on });
      else if (ev.type === 'clip') clips.copiedSignal();
    }, log);
    keys.start();

    // Dock (barre des tâches)
    dock.init(settings, log);
    // Écran de verrouillage Island : pas pendant une vidéo plein écran ni une vidéo regardée dans le navigateur
    lock.init({
      settings, log,
      canShow: () => !hiddenForFullscreen && !(mediaPlaying && fgBrowser),
      mediaCmd: (cmd) => media && media.send(cmd)
    });
    // Fichiers Island (explorateur)
    files.init({ settings, log, broadcast });
    files.onShelf = async (paths) => broadcast('shelf:changed', await shelf.add(paths));
    files.openSettings = (s) => openSettings(s);
    dock.setFolderHandler((p) => files.openFolder(p));
    // Lancé par un double-clic sur un dossier (option « tous les dossiers »)
    const argFolder = folderArg(process.argv);
    if (argFolder) setTimeout(() => files.reveal(argFolder), 500);
    dock.setLockHandler(() => { if (!settings.get('lock.enabled')) return false; lock.show('bouton Verrouiller'); return true; });
    cursors.init(settings, log);
    dock.setCommands(
      (cmd) => media && media.send(cmd),                                                      // musique
      (cmd) => win && !win.isDestroyed() && win.webContents.send('timer:cmd', cmd)            // minuteur
    );

    // Recentrer si l'écran change (résolution, 2e écran…)
    screen.on('display-metrics-changed', placeWindow);

    // 2e lancement d'Island (raccourci du menu Démarrer…) : on ouvre les paramètres
    app.on('second-instance', (_e, argv) => {
      const f = folderArg(argv);
      if (f) files.reveal(f); else openSettings();
    });
  });

  app.on('before-quit', cleanup);
  app.on('window-all-closed', () => app.quit());
}
