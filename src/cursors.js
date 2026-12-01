// Curseurs Island : fabrique de vrais fichiers de curseur Windows (.cur fixes, .ani animés)
// à partir des thèmes dessinés dans cursor-draw.js, puis les installe comme un jeu de curseurs
// (HKCU\Control Panel\Cursors). Les curseurs d'origine sont gardés pour pouvoir les remettre.
const { app, BrowserWindow } = require('electron');
const { spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const REG = {
  Arrow: 'arrow', Help: 'help', AppStarting: 'working', Wait: 'busy', Crosshair: 'precision', IBeam: 'text',
  NWPen: 'pen', No: 'no', SizeNS: 'ns', SizeWE: 'we', SizeNWSE: 'nwse', SizeNESW: 'nesw', SizeAll: 'move',
  UpArrow: 'up', Hand: 'hand', Pin: 'pin', Person: 'person'
};
const SCHEME = 'Island';

let settings = null;
let log = console.log;
let timer = null;
let busy = Promise.resolve();

const root = () => path.join(app.getPath('userData'), 'cursors');
const origFile = () => path.join(root(), 'origine.json');

// ---------- Formats de fichiers ----------
// Image 32 bits « BMP » d'un .cur (pixels de bas en haut, en BGRA, + masque 1 bit)
function bmp(rgba, S) {
  const maskRow = Math.ceil(S / 32) * 4;
  const head = Buffer.alloc(40);
  head.writeUInt32LE(40, 0); head.writeInt32LE(S, 4); head.writeInt32LE(S * 2, 8);
  head.writeUInt16LE(1, 12); head.writeUInt16LE(32, 14);
  head.writeUInt32LE(S * S * 4 + maskRow * S, 20);
  const xor = Buffer.alloc(S * S * 4);
  const mask = Buffer.alloc(maskRow * S);
  for (let y = 0; y < S; y++) {
    const dy = S - 1 - y;
    for (let x = 0; x < S; x++) {
      const i = (y * S + x) * 4, j = (dy * S + x) * 4;
      xor[j] = rgba[i + 2]; xor[j + 1] = rgba[i + 1]; xor[j + 2] = rgba[i]; xor[j + 3] = rgba[i + 3];
      if (rgba[i + 3] === 0) mask[dy * maskRow + (x >> 3)] |= 0x80 >> (x & 7);
    }
  }
  return Buffer.concat([head, xor, mask]);
}

// Fichier .cur (plusieurs tailles), point de clic en unités de 32
function curFile(images, hot) {
  const datas = images.map((im) => (im.png ? Buffer.from(im.png, 'base64') : bmp(Buffer.from(im.rgba, 'base64'), im.size)));
  const head = Buffer.alloc(6 + 16 * images.length);
  head.writeUInt16LE(0, 0); head.writeUInt16LE(2, 2); head.writeUInt16LE(images.length, 4);
  let off = head.length;
  images.forEach((im, k) => {
    const e = 6 + 16 * k;
    const S = im.size;
    head.writeUInt8(S >= 256 ? 0 : S, e); head.writeUInt8(S >= 256 ? 0 : S, e + 1);
    head.writeUInt16LE(Math.min(S - 1, Math.round((hot[0] / 32) * S)), e + 4);
    head.writeUInt16LE(Math.min(S - 1, Math.round((hot[1] / 32) * S)), e + 6);
    head.writeUInt32LE(datas[k].length, e + 8);
    head.writeUInt32LE(off, e + 12);
    off += datas[k].length;
  });
  return Buffer.concat([head, ...datas]);
}

function chunk(id, data) {
  const h = Buffer.alloc(8);
  h.write(id, 0, 'ascii'); h.writeUInt32LE(data.length, 4);
  return Buffer.concat([h, data, data.length % 2 ? Buffer.alloc(1) : Buffer.alloc(0)]);
}
// Fichier .ani : suite de .cur + durée de chaque image (en 1/60 s)
function aniFile(curs, rates) {
  const anih = Buffer.alloc(36);
  anih.writeUInt32LE(36, 0); anih.writeUInt32LE(curs.length, 4); anih.writeUInt32LE(curs.length, 8);
  anih.writeUInt32LE(rates[0] || 6, 28); anih.writeUInt32LE(1, 32);   // AF_ICON
  const rate = Buffer.alloc(4 * rates.length);
  rates.forEach((r, i) => rate.writeUInt32LE(Math.max(1, r), i * 4));
  const fram = Buffer.concat([Buffer.from('fram', 'ascii'), ...curs.map((c) => chunk('icon', c))]);
  const body = Buffer.concat([Buffer.from('ACON', 'ascii'), chunk('anih', anih), chunk('rate', rate), chunk('LIST', fram)]);
  return chunk('RIFF', body);
}

// ---------- Génération ----------
function sizesFor(S) {
  return [...new Set([S, S * 1.25, S * 1.5, S * 2].map((v) => Math.min(256, Math.round(v / 2) * 2)))];
}

function options() {
  const theme = settings.get('cursor.theme');
  const custom = theme === 'custom' ? settings.get('cursor.custom') : '';
  let stamp = '';
  if (custom) { try { stamp = String(fs.statSync(custom).mtimeMs); } catch { } }
  return {
    theme, color: settings.get('cursor.color'), size: settings.get('cursor.size'),
    anim: settings.get('cursor.anim'), hot: settings.get('cursor.hot'), custom, stamp
  };
}

async function build(o) {
  const key = crypto.createHash('sha1').update(JSON.stringify({ v: 1, ...o })).digest('hex').slice(0, 12);
  const dir = path.join(root(), key);
  if (fs.existsSync(path.join(dir, 'ok'))) return dir;
  let customUrl = '';
  if (o.custom) {
    try {
      const ext = path.extname(o.custom).slice(1).toLowerCase().replace('jpg', 'jpeg');
      customUrl = `data:image/${ext === 'svg' ? 'svg+xml' : ext};base64,` + fs.readFileSync(o.custom).toString('base64');
    } catch { }
  }
  const w = new BrowserWindow({ show: false, width: 300, height: 300, webPreferences: { backgroundThrottling: false, contextIsolation: true, nodeIntegration: false } });
  try {
    await w.loadFile(path.join(__dirname, 'cursor-gen.html'));
    const req = { theme: o.theme, color: o.color, anim: o.anim, hot: o.hot, custom: customUrl, sizes: sizesFor(o.size) };
    const out = await w.webContents.executeJavaScript(`CursorGen.run(${JSON.stringify(req)})`);
    fs.mkdirSync(dir, { recursive: true });
    for (const [role, r] of Object.entries(out)) {
      const curs = r.frames.map((imgs) => curFile(imgs, r.hot));
      if (curs.length > 1) fs.writeFileSync(path.join(dir, role + '.ani'), aniFile(curs, r.rates));
      else fs.writeFileSync(path.join(dir, role + '.cur'), curs[0]);
    }
    fs.writeFileSync(path.join(dir, 'ok'), '');
    log('[curseurs] fichiers créés :', o.theme, o.size + ' px', o.anim ? 'animés' : 'fixes');
  } finally { if (!w.isDestroyed()) w.destroy(); }
  // On ne garde que les 4 derniers jeux générés
  try {
    const old = fs.readdirSync(root()).filter((d) => /^[0-9a-f]{12}$/.test(d) && d !== key)
      .map((d) => ({ d, t: fs.statSync(path.join(root(), d)).mtimeMs })).sort((a, b) => b.t - a.t).slice(3);
    for (const { d } of old) fs.rmSync(path.join(root(), d), { recursive: true, force: true });
  } catch { }
  return dir;
}

// ---------- Registre de Windows ----------
function runPs(cfg) {
  const json = JSON.stringify(cfg).replace(/'/g, "''");
  const ps = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
$cfg = ConvertFrom-Json '${json}'
$k = 'HKCU:\\Control Panel\\Cursors'
$names = @(${Object.keys(REG).map((n) => `'${n}'`).join(',')})
$cur = Get-ItemProperty -Path $k
$orig = @{}
foreach ($n in $names) { $orig[$n] = [string]$cur.$n }
$orig['scheme'] = [string]$cur.'(default)'
$orig['source'] = $cur.'Scheme Source'
$orig['size'] = $cur.CursorBaseSize
Write-Output ('ORIG ' + ($orig | ConvertTo-Json -Compress))
if ($cfg.roles) { foreach ($p in $cfg.roles.PSObject.Properties) { Set-ItemProperty -Path $k -Name $p.Name -Value ([string]$p.Value) } }
if ($null -ne $cfg.scheme) { Set-ItemProperty -Path $k -Name '(default)' -Value ([string]$cfg.scheme) }
if ($null -ne $cfg.source) { New-ItemProperty -Path $k -Name 'Scheme Source' -Value ([int]$cfg.source) -PropertyType DWord -Force | Out-Null }
$size = 32
if ($cfg.size -gt 0) { $size = [int]$cfg.size; New-ItemProperty -Path $k -Name 'CursorBaseSize' -Value $size -PropertyType DWord -Force | Out-Null }
elseif ($cfg.size -lt 0) { Remove-ItemProperty -Path $k -Name 'CursorBaseSize' -ErrorAction SilentlyContinue }
Add-Type -Namespace IslandCur -Name W -MemberDefinition '[DllImport("user32.dll")] public static extern bool SystemParametersInfo(uint a, uint b, IntPtr c, uint d);'
[void][IslandCur.W]::SystemParametersInfo(0x2029, 0, [IntPtr]$size, 3)   # taille des curseurs
[void][IslandCur.W]::SystemParametersInfo(0x57, 0, [IntPtr]::Zero, 3)     # recharger les curseurs
Write-Output 'OK'`;
  return new Promise((resolve) => {
    let out = '', err = '';
    const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand',
      Buffer.from(ps, 'utf16le').toString('base64')], { windowsHide: true });
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { err += d; });
    p.on('exit', () => {
      if (err.trim()) log('[curseurs] PowerShell :', err.trim().split(/\r?\n/)[0]);
      const line = out.split(/\r?\n/).find((l) => l.startsWith('ORIG '));
      let orig = null;
      try { orig = line ? JSON.parse(line.slice(5)) : null; } catch { }
      resolve({ ok: /\bOK\b/.test(out), orig });
    });
    p.on('error', (e) => { log('[curseurs] PowerShell introuvable :', e.message); resolve({ ok: false }); });
  });
}

async function install() {
  const o = options();
  if (o.theme === 'custom' && !o.custom) { log('[curseurs] thème « Mon image » sans image : rien à faire'); return; }
  const dir = await build(o);
  if (process.platform !== 'win32') return;
  const roles = {};
  for (const [name, role] of Object.entries(REG)) {
    const f = fs.existsSync(path.join(dir, role + '.ani')) ? role + '.ani' : role + '.cur';
    roles[name] = path.join(dir, f);
  }
  const res = await runPs({ roles, scheme: SCHEME, source: 1, size: o.size });
  // Première fois : on garde les curseurs d'avant (sauf si c'étaient déjà ceux d'Island)
  if (res.orig && !fs.existsSync(origFile()) && res.orig.scheme !== SCHEME) {
    try { fs.writeFileSync(origFile(), JSON.stringify(res.orig, null, 2)); } catch { }
  }
  log(res.ok ? '[curseurs] installés : ' + o.theme : '[curseurs] échec de l\'installation');
}

async function restore() {
  if (process.platform !== 'win32') return;
  let orig = null;
  try { orig = JSON.parse(fs.readFileSync(origFile(), 'utf8')); } catch { }
  const roles = {};
  for (const name of Object.keys(REG)) roles[name] = orig ? orig[name] || '' : '';
  // Sans sauvegarde : curseurs par défaut de Windows (valeurs vides)
  const res = await runPs({
    roles, scheme: orig ? orig.scheme || '' : 'Windows par défaut', source: orig && orig.source != null ? orig.source : 2,
    size: orig && orig.size ? orig.size : -1
  });
  if (res.ok) { try { fs.unlinkSync(origFile()); } catch { } }
  log(res.ok ? '[curseurs] curseurs Windows remis' : '[curseurs] impossible de remettre les curseurs Windows');
}

// Les réglages bougent vite (couleur, taille…) : on attend un peu avant d'installer
function schedule(delay = 600) {
  clearTimeout(timer);
  timer = setTimeout(() => {
    busy = busy.then(() => (settings.get('cursor.enabled') ? install() : restore())).catch((e) => log('[curseurs] erreur :', e.message));
  }, delay);
}

function init(s, logger) {
  settings = s;
  log = logger;
  // Au démarrage : on réinstalle seulement si c'est activé (fichiers déjà prêts = très rapide)
  if (settings.get('cursor.enabled')) schedule(3000);
  settings.onChange((key) => {
    if (key === 'cursor.enabled') schedule(100);
    else if (key.startsWith('cursor.') && settings.get('cursor.enabled')) schedule();
  });
}

module.exports = { init, restore, _build: build, _curFile: curFile, _aniFile: aniFile, _options: options };
