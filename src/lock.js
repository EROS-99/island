// Écran de verrouillage Island : heure, météo, lecture en cours (miniature ou paroles), citation.
// Il s'affiche quand le PC est inactif ou quand on clique sur « Verrouiller ».
// Une touche ou un clic : l'écran remonte, puis le vrai verrouillage Windows (code PIN) prend le relais.
const { BrowserWindow, screen, powerMonitor, ipcMain, app } = require('electron');
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

let settings = null, log = () => { };
let wins = [];            // une fenêtre par écran (la principale porte les widgets)
let shown = false;
let media = null;         // dernier état de la musique (pochette gardée)
let missed = new Map();   // notifications reçues pendant l'écran : appli → nombre
let canShow = () => true; // la page d'accueil (main.js) dit si une vidéo plein écran tourne, etc.
let armed = true;         // évite de réafficher tant que le PC n'a pas été réutilisé
let wallCache = { key: '', url: '' };

// Citation : on pioche dans un paquet mélangé, pour voir toutes les citations avant d'en revoir une
let quoteNow = -1;
function nextQuote() {
  let n = 0;
  try { n = require('./quotes.js').QUOTES.length; } catch { return -1; }
  if (!n) return -1;
  const file = path.join(app.getPath('userData'), 'citations.json');
  let d = {};
  try { d = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { }
  if (!Array.isArray(d.deck) || d.n !== n || !d.deck.length) {
    const deck = Array.from({ length: n }, (_, i) => i);
    for (let i = n - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; }
    if (deck[0] === d.last && n > 1) deck.push(deck.shift());
    d = { n, deck };
  }
  const i = d.deck.shift();
  d.last = i;
  try { fs.writeFileSync(file, JSON.stringify(d)); } catch { }
  return i;
}

function send(ch, ...a) { for (const w of wins) if (!w.isDestroyed()) w.webContents.send(ch, ...a); }

// Fond d'écran actuel du bureau (fichier « TranscodedWallpaper » de Windows, sinon le chemin du registre)
function wallpaper() {
  const cands = [];
  if (process.env.APPDATA) cands.push(path.join(process.env.APPDATA, 'Microsoft', 'Windows', 'Themes', 'TranscodedWallpaper'));
  try {
    const out = require('child_process').execFileSync('reg', ['query', 'HKCU\\Control Panel\\Desktop', '/v', 'WallPaper'], { encoding: 'utf8', windowsHide: true, timeout: 2000 });
    const m = out.match(/WallPaper\s+REG_SZ\s+(.+)/i);
    if (m && m[1].trim()) cands.push(m[1].trim());
  } catch { }
  for (const f of cands) {
    try {
      const st = fs.statSync(f);
      if (!st.isFile() || st.size < 1000 || st.size > 40e6) continue;
      const key = f + st.mtimeMs;
      if (wallCache.key === key) return wallCache.url;
      const buf = fs.readFileSync(f);
      const mime = buf[0] === 0x89 ? 'image/png' : buf[0] === 0x42 ? 'image/bmp' : 'image/jpeg';
      wallCache = { key, url: `data:${mime};base64,${buf.toString('base64')}` };
      return wallCache.url;
    } catch { }
  }
  return '';
}

function userName() {
  const n = (settings.get('lock.name') || '').trim();
  if (n) return n;
  const u = (os.userInfo().username || '').split(/[._\s-]/)[0];
  return u ? u[0].toUpperCase() + u.slice(1).toLowerCase() : '';
}

function payload(main) {
  return {
    main,
    name: userName(),
    bg: settings.get('lock.bg') === 'wallpaper' ? wallpaper() : '',
    quote: quoteNow,
    bgKind: settings.get('lock.bg'),
    mediaMode: settings.get('lock.media'),
    quotes: settings.get('lock.quotes'),
    weather: settings.get('lock.weather'),
    dim: settings.get('lock.dim'),
    lockWindows: settings.get('lock.lockWindows'),
    media,
    missed: [...missed].map(([app, n]) => ({ app, n }))
  };
}

function show(reason) {
  if (shown) return;
  if (!settings.get('lock.enabled')) return;
  shown = true;
  armed = false;
  missed = new Map();
  quoteNow = nextQuote();
  log('[verrou] écran affiché ·', reason);
  const prim = screen.getPrimaryDisplay();
  for (const d of screen.getAllDisplays()) {
    const main = d.id === prim.id;
    const w = new BrowserWindow({
      x: d.bounds.x, y: d.bounds.y, width: d.bounds.width, height: d.bounds.height,
      frame: false, show: false, resizable: false, movable: false, minimizable: false, maximizable: false,
      skipTaskbar: true, alwaysOnTop: true, fullscreenable: false, hasShadow: false,
      backgroundColor: '#050814', title: 'Island – verrouillage',
      webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, backgroundThrottling: false }
    });
    w.setAlwaysOnTop(true, 'screen-saver', 2);
    w.setBounds(d.bounds);
    w.loadFile(path.join(__dirname, 'lock.html'));
    w.webContents.once('did-finish-load', () => {
      if (w.isDestroyed()) return;
      w.webContents.send('lock:data', payload(main));
      w.showInactive();
      w.moveTop();
      if (main) w.focus();
    });
    w._main = main;
    w.on('closed', () => { wins = wins.filter((x) => x !== w); });
    wins.push(w);
  }
}

// Fermer l'écran Island. lockWin : lancer le vrai verrouillage Windows juste avant (évite de voir le bureau)
function hide(lockWin) {
  if (!shown) return;
  shown = false;
  if (lockWin) {
    log('[verrou] verrouillage Windows');
    try { spawn('rundll32.exe', ['user32.dll,LockWorkStation'], { detached: true, stdio: 'ignore', windowsHide: true }).unref(); } catch (e) { log('[verrou] impossible :', e.message); }
  }
  const list = wins;
  wins = [];
  setTimeout(() => { for (const w of list) if (!w.isDestroyed()) w.destroy(); }, lockWin ? 900 : 380);
  for (const w of list) if (!w.isDestroyed()) w.webContents.send('lock:leave');
}

// Inactivité : vérifiée toutes les 10 s
function watchIdle() {
  setInterval(() => {
    let idle = 0;
    try { idle = powerMonitor.getSystemIdleTime(); } catch { return; }
    if (idle < 5) armed = true;
    const min = settings.get('lock.idleMin');
    if (shown || !armed || !min || !settings.get('lock.enabled')) return;
    if (idle >= min * 60 && canShow()) show('inactivité ' + min + ' min');
  }, 10 * 1000);
}

function init(opts) {
  settings = opts.settings;
  log = opts.log || log;
  if (opts.canShow) canShow = opts.canShow;
  watchIdle();

  // Windows s'est verrouillé ou déverrouillé tout seul : l'écran Island ne doit pas rester derrière
  powerMonitor.on('lock-screen', () => { if (shown) { shown = false; const l = wins; wins = []; setTimeout(() => l.forEach((w) => !w.isDestroyed() && w.destroy()), 600); } });
  powerMonitor.on('unlock-screen', () => { armed = false; if (shown) hide(false); });

  ipcMain.on('lock:dismiss', () => hide(!!settings.get('lock.lockWindows')));
  ipcMain.on('lock:media', (_e, cmd) => { if (opts.mediaCmd) opts.mediaCmd(cmd); });
  ipcMain.on('lock:show', () => setTimeout(() => show('test'), 400));

  // Sauter le rideau de Windows (photo + heure) pour arriver directement au code PIN.
  // Réglage système (stratégie « NoLockScreen ») : Windows demande l'autorisation d'administrateur.
  const KEY = 'HKLM\\SOFTWARE\\Policies\\Microsoft\\Windows\\Personalization';
  ipcMain.handle('lock:nocurtain', (_e, on) => new Promise((resolve) => {
    if (on === undefined) {   // simple lecture
      try {
        const out = require('child_process').execFileSync('reg', ['query', KEY, '/v', 'NoLockScreen'], { encoding: 'utf8', windowsHide: true, timeout: 2000 });
        return resolve(/0x1\b/.test(out));
      } catch { return resolve(false); }
    }
    const args = on ? `add ${KEY} /v NoLockScreen /t REG_DWORD /d 1 /f` : `delete ${KEY} /v NoLockScreen /f`;
    const ps = `try { $p = Start-Process reg.exe -ArgumentList '${args}' -Verb RunAs -WindowStyle Hidden -Wait -PassThru; exit $p.ExitCode } catch { exit 5 }`;
    const p = spawn('powershell.exe', ['-NoProfile', '-Command', ps], { windowsHide: true });
    p.on('exit', (code) => { log('[verrou] rideau Windows', on ? 'désactivé' : 'réactivé', '· code', code); resolve(code === 0); });
    p.on('error', () => resolve(false));
  }));

  settings.onChange((key) => { if (key.startsWith('lock.') && shown) for (const w of wins) if (!w.isDestroyed()) w.webContents.send('lock:data', payload(w._main)); });
}

function setMedia(st) {
  if (!st) return;
  // La pochette n'est envoyée qu'une fois par morceau : on la garde
  if (media && media.key === st.key && !st.thumb && media.thumb) st = { ...st, thumb: media.thumb };
  media = st;
  if (shown) send('lock:media', media);
}

function notif(n) {
  if (!shown || !n) return;
  const a = n.app || 'Notification';
  missed.set(a, (missed.get(a) || 0) + 1);
  send('lock:missed', [...missed].map(([app, k]) => ({ app, n: k })));
}

module.exports = { init, show, hide, setMedia, notif, isShown: () => shown };
