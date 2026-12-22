// Fichiers Island : l'explorateur de fichiers d'Island (fenêtres, opérations sur les fichiers, pont Windows)
const { app, BrowserWindow, ipcMain, shell, nativeImage, nativeTheme, clipboard, screen } = require('electron');
const { spawn, execFile } = require('child_process');
const readline = require('readline');
const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const path = require('path');

let settings = null, log = () => { }, broadcastAll = () => { };
const wins = new Set();
const isWin = process.platform === 'win32';
const SCRIPT = path.join(__dirname, 'fxhelper.ps1').replace('app.asar', 'app.asar.unpacked');

// ---------- Petit état gardé sur le disque : épingles, étiquettes, dossiers récents ----------
const stateFile = () => path.join(app.getPath('userData'), 'fichiers.json');
let state = null;
function loadState() {
  if (state) return state;
  try { state = JSON.parse(fs.readFileSync(stateFile(), 'utf8')); } catch { state = {}; }
  if (!Array.isArray(state.pins)) {
    state.pins = ['desktop', 'downloads', 'documents', 'pictures', 'music', 'videos'].map((k) => { try { return app.getPath(k); } catch { return null; } }).filter(Boolean);
  }
  if (!state.tags || typeof state.tags !== 'object') state.tags = {};
  if (!Array.isArray(state.recentDirs)) state.recentDirs = [];
  return state;
}
let saveT = null;
function saveState() {
  clearTimeout(saveT);
  saveT = setTimeout(() => { try { fs.writeFileSync(stateFile(), JSON.stringify(state)); } catch (e) { log('[fichiers] sauvegarde impossible :', e.message); } }, 300);
}
function sendAll(ch, data) { for (const w of wins) if (!w.isDestroyed()) w.webContents.send(ch, data); }

// ---------- Pont Windows (fxhelper.ps1) ----------
let proc = null, seq = 0, stopping = false;
// État du pont Windows, affiché dans Paramètres → Fichiers
const helperState = { started: 0, ready: false, restarts: 0, lastError: '', lastEvent: '' };
const waiting = new Map();
let onWinE = null, onDlg = null;
function startHelper() {
  if (!isWin || proc) return;
  helperState.started = Date.now(); helperState.ready = false;
  if (!fs.existsSync(SCRIPT)) { helperState.lastError = 'Script introuvable : ' + SCRIPT; log('[fichiers]', helperState.lastError); }
  proc = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-STA', '-ExecutionPolicy', 'Bypass', '-File', SCRIPT, '-ParentPid', String(process.pid)], { windowsHide: true });
  proc.on('error', (e) => { helperState.lastError = 'PowerShell impossible à lancer : ' + e.message; log('[fichiers]', helperState.lastError); });
  readline.createInterface({ input: proc.stdout }).on('line', (line) => {
    let ev; try { ev = JSON.parse(line); } catch { return; }
    if (ev.type === 'ready') { helperState.ready = true; log('[fichiers] pont Windows prêt'); applyHelperSettings(); return; }
    if (ev.type === 'res') { const w = waiting.get(ev.id); if (w) { waiting.delete(ev.id); clearTimeout(w.t); w.resolve(ev); } return; }
    if (ev.type === 'wine') { if (onWinE) onWinE(); return; }
    if (ev.type === 'dlg') { if (onDlg) onDlg(ev); return; }
    if (ev.type === 'log') { helperState.lastEvent = ev.msg; log('[fichiers] pont :', ev.msg); return; }
    if (ev.type === 'explorer') helperState.lastEvent = 'Explorateur remplacé : ' + (ev.select || ev.path);
    if (ev.type === 'explorer') { log('[fichiers] Explorateur remplacé :', ev.select || ev.path); reveal(ev.select || ev.path); }
  });
  proc.stderr.on('data', (d) => { const t = d.toString().trim(); if (t) { helperState.lastError = t.slice(0, 400); log('[fichiers] pont (erreur) :', t.slice(0, 600)); } });
  proc.on('exit', (code) => {
    proc = null;
    helperState.ready = false; helperState.restarts++;
    if (!helperState.lastError) helperState.lastError = 'arrêté (code ' + code + ')';
    for (const w of waiting.values()) w.resolve({ ok: false, error: 'pont arrêté' });
    waiting.clear();
    if (!stopping) { log('[fichiers] pont arrêté (code ' + code + '), relance dans 5 s'); setTimeout(startHelper, 5000); }
  });
}
function helper(cmd, args = {}, timeout = 20000) {
  return new Promise((resolve) => {
    if (!isWin) return resolve({ ok: false, error: 'Windows seulement' });
    startHelper();
    if (!proc) return resolve({ ok: false, error: 'pont indisponible' });
    const id = ++seq;
    const t = setTimeout(() => { waiting.delete(id); resolve({ ok: false, error: 'trop long' }); }, timeout);
    waiting.set(id, { resolve, t });
    try { proc.stdin.write(JSON.stringify({ id, cmd, ...args }) + '\n'); } catch (e) { clearTimeout(t); waiting.delete(id); resolve({ ok: false, error: e.message }); }
  });
}
// Commandes longues (téléphone) : un PowerShell à part pour ne pas bloquer le reste
function helperOnce(cmd, args = {}) {
  return new Promise((resolve) => {
    if (!isWin) return resolve({ ok: false, error: 'Windows seulement' });
    const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-STA', '-ExecutionPolicy', 'Bypass', '-File', SCRIPT, '-Run', JSON.stringify({ cmd, ...args })], { windowsHide: true });
    let out = '';
    p.stdout.on('data', (d) => { out += d; });
    p.on('exit', () => { try { resolve(JSON.parse(out.trim().split('\n').pop())); } catch { resolve({ ok: false, error: 'réponse illisible' }); } });
    p.on('error', (e) => resolve({ ok: false, error: e.message }));
  });
}
function applyHelperSettings() {
  if (!proc) return;
  log('[fichiers] Win+E :', !!settings.get('files.winE'), '· remplacer l\'Explorateur :', !!settings.get('files.takeover'), '· aide Enregistrer sous :', !!settings.get('files.dialogHelper'));
  helper('wine', { on: !!settings.get('files.winE') });
  helper('dlg', { on: !!settings.get('files.dialogHelper') });
  helper('takeover', { on: !!settings.get('files.takeover') });
}

// ---------- Disques et téléphones : réponse immédiate, détails complétés ensuite ----------
// Les lettres et l'espace libre sont lus tout de suite par Island ; noms, types (clé USB, réseau…)
// et téléphones viennent du pont Windows, plus lent : les fenêtres sont prévenues quand ils arrivent.
let drivesInfo = [], phonesInfo = [], drivesBusy = false, phonesBusy = false;
const withTimeout = (p, ms, v) => Promise.race([p, new Promise((r) => setTimeout(() => r(v), ms))]);
async function quickDrives() {
  if (!isWin) return [];
  const letters = 'CDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
  const out = await Promise.all(letters.map(async (L) => {
    const p = L + ':\\';
    const info = drivesInfo.find((d) => d.path.toUpperCase() === p);
    const ok = await withTimeout(fsp.access(p).then(() => true, () => false), 1200, !!info);
    if (!ok) return null;
    let size = info ? info.size : 0, free = info ? info.free : 0;
    const st = await withTimeout(fsp.statfs ? fsp.statfs(p).catch(() => null) : Promise.resolve(null), 1200, null);
    if (st) { size = st.blocks * st.bsize; free = st.bavail * st.bsize; }
    return { path: p, label: info ? info.label : '', type: info ? info.type : 3, size, free, remote: info ? info.remote : '', fs: info ? info.fs : '' };
  }));
  return out.filter(Boolean);
}
let drivesAt = 0, phonesAt = 0;
function refreshDrives() {
  if (drivesBusy || !isWin || Date.now() - drivesAt < 15000) return;   // au plus toutes les 15 s
  drivesBusy = true; drivesAt = Date.now();
  helper('drives', {}, 30000).then(async (r) => {
    drivesBusy = false;
    if (r.ok && Array.isArray(r.list) && JSON.stringify(r.list.map((d) => [d.path, d.label, d.type])) !== JSON.stringify(drivesInfo.map((d) => [d.path, d.label, d.type]))) {
      drivesInfo = r.list; sendAll('fx:drives', await quickDrives());
    } else if (r.ok) drivesInfo = r.list;
  });
}
function refreshPhones() {
  if (phonesBusy || !isWin || Date.now() - phonesAt < 10000) return;
  phonesBusy = true; phonesAt = Date.now();
  helper('phones', {}, 30000).then((r) => {
    phonesBusy = false;
    const list = r.ok && Array.isArray(r.list) ? r.list : [];
    if (JSON.stringify(list) !== JSON.stringify(phonesInfo)) { phonesInfo = list; sendAll('fx:phones', list); }
  });
}

// ---------- Liste d'un dossier ----------
const HIDDEN = new Set(['desktop.ini', 'thumbs.db', '$recycle.bin', 'system volume information', 'pagefile.sys', 'hiberfil.sys', 'swapfile.sys', 'dumpstack.log.tmp', 'dumpstack.log', '$windows.~ws', '$windows.~bt', '$winreagent', 'recovery', 'config.msi', 'documents and settings', 'ntuser.dat']);
const isHidden = (name) => name.startsWith('.') || name.startsWith('~$') || HIDDEN.has(name.toLowerCase()) || /^ntuser\./i.test(name);
function expand(p) {
  if (!p) return p;
  p = String(p).trim().replace(/^"(.*)"$/, '$1');
  p = p.replace(/%([^%]+)%/g, (m, v) => process.env[v] || process.env[v.toUpperCase()] || m);
  if (p === '~' || p.startsWith('~/') || p.startsWith('~\\')) p = os.homedir() + p.slice(1);
  if (/^[a-z]:$/i.test(p)) p += '\\';
  return p;
}
async function list(dir, showHidden) {
  dir = expand(dir);
  const ents = await fsp.readdir(dir, { withFileTypes: true });
  const out = [];
  await Promise.all(ents.map(async (e) => {
    const hidden = isHidden(e.name);
    if (hidden && !showHidden) return;
    const full = path.join(dir, e.name);
    let st = null;
    try { st = await fsp.stat(full); } catch { try { st = await fsp.lstat(full); } catch { } }
    const isDir = st ? st.isDirectory() : e.isDirectory();
    out.push({ name: e.name, path: full, dir: isDir, size: isDir ? 0 : (st ? st.size : 0), mtime: st ? st.mtimeMs : 0, ctime: st ? st.birthtimeMs : 0, hidden, link: e.isSymbolicLink() });
  }));
  return out;
}

// ---------- Icônes et miniatures ----------
const iconCache = new Map();
const MEDIA = /\.(jpe?g|png|gif|webp|bmp|heic|heif|avif|tiff?|ico|svg|mp4|mkv|avi|mov|wmv|webm|m4v|3gp|pdf|psd|ai|docx?|xlsx?|pptx?|mp3|m4a|flac|wav|ogg|opus|aac|wma|alac|aiff?)$/i;
const PER_FILE = /\.(exe|lnk|ico|url|appref-ms|msc|cpl|scr)$/i;
async function icon(p, size, dir) {
  const ext = dir ? '<dir>' : (path.extname(p).toLowerCase() || '<none>');
  const media = !dir && MEDIA.test(p);
  const key = (media || PER_FILE.test(p) || dir ? p : ext) + '@' + size;
  if (iconCache.has(key)) return iconCache.get(key);
  let url = '';
  try {
    if (isWin && (media || size > 32)) {
      const img = await nativeImage.createThumbnailFromPath(p, { width: size, height: size });
      if (!img.isEmpty()) url = img.toDataURL();
    }
  } catch { }
  if (!url) {
    try { const img = await app.getFileIcon(p, { size: size > 32 ? 'large' : size > 16 ? 'normal' : 'small' }); if (!img.isEmpty()) url = img.toDataURL(); } catch { }
  }
  if (iconCache.size > 1500) iconCache.delete(iconCache.keys().next().value);
  iconCache.set(key, url);
  return url;
}

// ---------- Infos d'une musique (étiquettes ID3 des MP3 ; pochette de Windows sinon) ----------
const syncsafe = (b, o) => ((b[o] & 0x7f) << 21) | ((b[o + 1] & 0x7f) << 14) | ((b[o + 2] & 0x7f) << 7) | (b[o + 3] & 0x7f);
function id3Text(d) {
  if (!d.length) return '';
  const enc = d[0], b = d.subarray(1);
  let s = '';
  if (enc === 0) s = b.toString('latin1');
  else if (enc === 3) s = b.toString('utf8');
  else if (enc === 1) { s = b[0] === 0xfe && b[1] === 0xff ? Buffer.from(b.subarray(2)).swap16().toString('utf16le') : b.subarray(b[0] === 0xff ? 2 : 0).toString('utf16le'); }
  else if (enc === 2) { const c = Buffer.from(b.subarray(0, b.length - (b.length % 2))); s = c.swap16().toString('utf16le'); }
  return s.replace(/\u0000+$/g, '').split('\u0000')[0].trim();
}
async function audioMeta(file) {
  const meta = { title: '', artist: '', album: '', year: '', cover: '' };
  try {
    const fd = await fsp.open(file, 'r');
    try {
      const h = Buffer.alloc(10);
      await fd.read(h, 0, 10, 0);
      if (h.toString('latin1', 0, 3) === 'ID3' && h[3] >= 3) {
        const ver = h[3], size = syncsafe(h, 6);
        const buf = Buffer.alloc(Math.min(size, 12e6));
        await fd.read(buf, 0, buf.length, 10);
        let pos = 0;
        if (h[5] & 0x40) pos += ver === 4 ? syncsafe(buf, 0) : buf.readUInt32BE(0) + 4;
        while (pos + 10 <= buf.length) {
          const id = buf.toString('latin1', pos, pos + 4);
          if (!/^[A-Z0-9]{4}$/.test(id)) break;
          const fs2 = ver === 4 ? syncsafe(buf, pos + 4) : buf.readUInt32BE(pos + 4);
          const d = buf.subarray(pos + 10, Math.min(buf.length, pos + 10 + fs2));
          pos += 10 + fs2;
          if (id === 'TIT2') meta.title = id3Text(d);
          else if (id === 'TPE1') meta.artist = id3Text(d);
          else if (id === 'TALB') meta.album = id3Text(d);
          else if ((id === 'TYER' || id === 'TDRC') && !meta.year) meta.year = id3Text(d).slice(0, 4);
          else if (id === 'APIC' && !meta.cover) {
            const enc = d[0];
            let i = d.indexOf(0, 1);
            const mime = d.toString('latin1', 1, i) || 'image/jpeg';
            i += 2;   // fin du type MIME + type d'image
            if (enc === 1 || enc === 2) { while (i + 1 < d.length && !(d[i] === 0 && d[i + 1] === 0)) i += 2; i += 2; }
            else { while (i < d.length && d[i] !== 0) i++; i += 1; }
            const img = d.subarray(i);
            if (img.length > 100) meta.cover = `data:${/png/i.test(mime) || img[0] === 0x89 ? 'image/png' : 'image/jpeg'};base64,${img.toString('base64')}`;
          }
        }
      }
    } finally { await fd.close(); }
  } catch { }
  // Pas de pochette dans le fichier : celle que Windows trouve (M4A, FLAC, folder.jpg…)
  if (!meta.cover && isWin) {
    try { const img = await nativeImage.createThumbnailFromPath(file, { width: 512, height: 512 }); if (!img.isEmpty()) meta.cover = img.toDataURL(); } catch { }
  }
  return meta;
}

// ---------- Noms libres : « nom (2).ext », « nom - Copie.ext » ----------
function freeName(dir, name, copyWord) {
  const ext = path.extname(name), base = name.slice(0, name.length - ext.length);
  let cand = copyWord ? `${base} - Copie${ext}` : name;
  let i = 2;
  while (fs.existsSync(path.join(dir, cand))) cand = copyWord ? `${base} - Copie (${i++})${ext}` : `${base} (${i++})${ext}`;
  return cand;
}
const sameDrive = (a, b) => path.parse(path.resolve(a)).root.toLowerCase() === path.parse(path.resolve(b)).root.toLowerCase();
const inside = (child, parent) => { const r = path.relative(parent, child); return r === '' || (!r.startsWith('..') && !path.isAbsolute(r)); };

// ---------- Copier / déplacer, avec progression ----------
const ops = new Map();
let opSeq = 0;
async function walk(p, cb, token) {
  if (token && token.cancel) return;
  let st; try { st = await fsp.lstat(p); } catch { return; }
  if (st.isDirectory()) {
    cb(p, st, true);
    let ents = []; try { ents = await fsp.readdir(p); } catch { }
    for (const e of ents) await walk(path.join(p, e), cb, token);
  } else cb(p, st, false);
}
function emitOp(op, extra = {}) {
  const pct = op.total > 0 ? Math.min(100, Math.round(op.done / op.total * 100)) : 0;
  const ev = { id: op.id, kind: op.kind, label: op.label, done: op.done, total: op.total, pct, count: op.count, name: op.name, state: op.state, speed: op.speed || 0, ...extra };
  sendAll('fx:op', ev);
  // La pilule Island montre aussi la copie en cours
  broadcastAll('activity', { source: 'fxcopy', ...ev });
}
async function copyFile(src, dst, op) {
  await new Promise((resolve, reject) => {
    const r = fs.createReadStream(src, { highWaterMark: 1 << 20 });
    const w = fs.createWriteStream(dst);
    op.cur = { r, w, dst };
    r.on('data', (c) => {
      op.done += c.length;
      const now = Date.now();
      if (now - op.lastEmit > 250) {
        op.speed = (op.done - op.lastDone) / ((now - op.lastEmit) / 1000);
        op.lastEmit = now; op.lastDone = op.done; emitOp(op);
      }
      if (op.cancel) { r.destroy(); w.destroy(); reject(new Error('annulé')); }
    });
    r.on('error', reject); w.on('error', reject);
    w.on('finish', resolve);
    r.pipe(w);
  });
  op.cur = null;
  try { const st = await fsp.stat(src); await fsp.utimes(dst, st.atime, st.mtime); } catch { }
}
async function copyTree(src, dst, op) {
  const st = await fsp.lstat(src);
  if (st.isDirectory()) {
    await fsp.mkdir(dst, { recursive: true });
    for (const e of await fsp.readdir(src)) { if (op.cancel) throw new Error('annulé'); await copyTree(path.join(src, e), path.join(dst, e), op); }
  } else {
    op.name = path.basename(src);
    await copyFile(src, dst, op);
    op.count++;
  }
}
// policy : 'replace' | 'keep' (garder les deux) | 'skip'
async function transfer(kind, items, dest, policy) {
  dest = expand(dest);
  const op = { id: ++opSeq, kind, label: kind === 'move' ? 'Déplacement' : 'Copie', done: 0, total: 0, count: 0, name: '', state: 'run', lastEmit: Date.now(), lastDone: 0, cancel: false };
  ops.set(op.id, op);
  const undo = [];   // { from, to, created }
  const errors = [];
  try {
    // Taille totale (sauf déplacements sur le même disque : instantanés)
    for (const s of items) if (!(kind === 'move' && sameDrive(s, dest))) await walk(s, (p, st, d) => { if (!d) op.total += st.size; });
    emitOp(op);
    for (const src of items) {
      if (op.cancel) break;
      if (inside(dest, src)) { errors.push(`${path.basename(src)} : impossible dans lui-même`); continue; }
      const name = path.basename(src);
      let target = path.join(dest, name);
      const same = path.resolve(path.dirname(src)).toLowerCase() === path.resolve(dest).toLowerCase();
      if (same && kind === 'move') continue;
      if (same) target = path.join(dest, freeName(dest, name, true));
      else if (fs.existsSync(target)) {
        if (policy === 'skip') continue;
        if (policy === 'keep') target = path.join(dest, freeName(dest, name, false));
        else { try { await shell.trashItem(target); } catch { await fsp.rm(target, { recursive: true, force: true }); } }
      }
      op.name = name;
      try {
        if (kind === 'move' && sameDrive(src, dest)) {
          await fsp.rename(src, target);
          undo.push({ from: src, to: target });
        } else {
          await copyTree(src, target, op);
          if (kind === 'move') { await fsp.rm(src, { recursive: true, force: true }); undo.push({ from: src, to: target }); }
          else undo.push({ created: target });
        }
      } catch (e) { errors.push(`${name} : ${e.message}`); }
    }
    op.state = op.cancel ? 'cancel' : 'done';
  } catch (e) { op.state = 'error'; errors.push(e.message); }
  op.done = op.total;
  emitOp(op, { errors, dest });
  ops.delete(op.id);
  log('[fichiers]', op.label, items.length, 'élément(s) →', dest, op.state, errors.length ? errors.join(' ; ') : '');
  return { ok: !errors.length, errors, undo: { kind, items: undo } };
}

// ---------- Recherche et analyse (dans tout un dossier) ----------
const SKIP = new Set(['node_modules', '.git', '$recycle.bin', 'system volume information', 'windows', 'winsxs', 'appdata', '$windows.~ws', 'programdata']);
const jobs = new Map();
async function search(win, id, root, q, filters) {
  const token = { cancel: false };
  jobs.set(id, token);
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  let batch = [], found = 0, dirs = 0;
  const flush = (done) => { if (!win.isDestroyed()) win.webContents.send('fx:search', { id, items: batch, done, found, dirs }); batch = []; };
  let lastFlush = Date.now();
  const queue = [expand(root)];
  while (queue.length && !token.cancel && found < 3000) {
    const dir = queue.shift();
    dirs++;
    let ents; try { ents = await fsp.readdir(dir, { withFileTypes: true }); } catch { continue; }
    for (const e of ents) {
      if (isHidden(e.name)) continue;
      const full = path.join(dir, e.name);
      const isDir = e.isDirectory();
      if (isDir && !SKIP.has(e.name.toLowerCase())) queue.push(full);
      const low = e.name.toLowerCase();
      if (words.length && !words.every((w) => low.includes(w))) continue;
      let st = null; try { st = await fsp.stat(full); } catch { }
      const it = { name: e.name, path: full, dir: isDir, size: isDir || !st ? 0 : st.size, mtime: st ? st.mtimeMs : 0, parent: dir };
      if (!matchFilters(it, filters)) continue;
      batch.push(it); found++;
    }
    if (Date.now() - lastFlush > 200) { flush(false); lastFlush = Date.now(); }
  }
  flush(true);
  jobs.delete(id);
}
const TYPES = {
  image: /\.(jpe?g|png|gif|webp|bmp|heic|heif|avif|tiff?|svg|raw|cr2|nef)$/i,
  video: /\.(mp4|mkv|avi|mov|wmv|webm|m4v|3gp|flv|mpe?g)$/i,
  audio: /\.(mp3|wav|flac|m4a|aac|ogg|wma|opus)$/i,
  doc: /\.(pdf|docx?|xlsx?|pptx?|odt|ods|odp|txt|rtf|csv|md)$/i,
  archive: /\.(zip|rar|7z|tar|gz|bz2|xz|iso)$/i,
  app: /\.(exe|msi|bat|cmd|ps1|lnk|appx|msix)$/i
};
function matchFilters(it, f) {
  if (!f) return true;
  if (f.type && f.type !== 'all') {
    if (f.type === 'folder') { if (!it.dir) return false; }
    else if (it.dir || !TYPES[f.type] || !TYPES[f.type].test(it.name)) return false;
  }
  if (f.date && f.date !== 'all') {
    const age = Date.now() - it.mtime, D = 86400000;
    const max = { today: D, week: 7 * D, month: 31 * D, year: 366 * D }[f.date];
    if (max && age > max) return false;
  }
  if (f.size && f.size !== 'all' && !it.dir) {
    const M = 1048576;
    const [a, b] = { small: [0, M], medium: [M, 100 * M], large: [100 * M, 1024 * M], huge: [1024 * M, Infinity] }[f.size] || [0, Infinity];
    if (it.size < a || it.size >= b) return false;
  } else if (f.size && f.size !== 'all' && it.dir) return false;
  return true;
}
async function analyze(win, id, root) {
  const token = { cancel: false };
  jobs.set(id, token);
  root = expand(root);
  let ents = []; try { ents = await fsp.readdir(root, { withFileTypes: true }); } catch (e) { win.webContents.send('fx:analyze', { id, error: e.message, done: true }); return; }
  const rows = ents.map((e) => ({ name: e.name, path: path.join(root, e.name), dir: e.isDirectory(), size: 0, files: 0, done: false }));
  const send = (done) => { if (!win.isDestroyed()) win.webContents.send('fx:analyze', { id, rows, done }); };
  let last = 0;
  for (const r of rows) {
    if (token.cancel) break;
    await walk(r.path, (p, st, d) => {
      if (!d) { r.size += st.size; r.files++; }
      if (Date.now() - last > 300) { last = Date.now(); send(false); }
    }, token);
    r.done = true;
  }
  send(true);
  jobs.delete(id);
}

// ---------- ZIP (tar.exe de Windows : rapide, déjà installé) ----------
function run(cmd, args, cwd) {
  return new Promise((resolve) => execFile(cmd, args, { cwd, windowsHide: true, maxBuffer: 1 << 24 }, (err, out, errOut) => resolve({ ok: !err, error: err ? (errOut || err.message).toString().trim().slice(0, 300) : '' })));
}
async function zip(items) {
  const dir = path.dirname(items[0]);
  const base = items.length === 1 ? path.basename(items[0]).replace(/\.[^.]+$/, '') || path.basename(items[0]) : path.basename(dir) || 'Archive';
  const out = path.join(dir, freeName(dir, base + '.zip', false));
  const op = { id: ++opSeq, kind: 'zip', label: 'Compression', done: 0, total: 1, count: 0, name: path.basename(out), state: 'run' };
  emitOp(op);
  let r = await run('tar.exe', ['-a', '-c', '-f', out, ...items.map((p) => path.basename(p))], dir);
  if (!r.ok) {
    const ps = `Compress-Archive -LiteralPath ${items.map((p) => `'${p.replace(/'/g, "''")}'`).join(',')} -DestinationPath '${out.replace(/'/g, "''")}' -Force`;
    r = await run('powershell.exe', ['-NoProfile', '-Command', ps], dir);
  }
  op.state = r.ok ? 'done' : 'error'; op.done = 1;
  emitOp(op, { errors: r.ok ? [] : [r.error], dest: dir });
  return { ok: r.ok, error: r.error, path: out, undo: r.ok ? { kind: 'copy', items: [{ created: out }] } : null };
}
async function unzip(file, here) {
  const dir = path.dirname(file);
  const base = path.basename(file).replace(/\.(zip|rar|7z|tar|gz|tgz|bz2|xz)$/i, '').replace(/\.tar$/i, '');
  const dest = here ? dir : path.join(dir, freeName(dir, base, false));
  await fsp.mkdir(dest, { recursive: true });
  const op = { id: ++opSeq, kind: 'unzip', label: 'Extraction', done: 0, total: 1, count: 0, name: path.basename(file), state: 'run' };
  emitOp(op);
  let r = await run('tar.exe', ['-x', '-f', file, '-C', dest]);
  if (!r.ok && /\.zip$/i.test(file)) r = await run('powershell.exe', ['-NoProfile', '-Command', `Expand-Archive -LiteralPath '${file.replace(/'/g, "''")}' -DestinationPath '${dest.replace(/'/g, "''")}' -Force`]);
  op.state = r.ok ? 'done' : 'error'; op.done = 1;
  emitOp(op, { errors: r.ok ? [] : [r.error], dest });
  return { ok: r.ok, error: r.error, path: dest, undo: r.ok && !here ? { kind: 'copy', items: [{ created: dest }] } : null };
}

// ---------- Surveillance du dossier affiché (mise à jour en direct) ----------
const watchers = new Map();   // winId:paneId -> watcher
function watch(win, key, dir) {
  const k = win.id + ':' + key;
  const old = watchers.get(k);
  if (old) { try { old.w.close(); } catch { } watchers.delete(k); }
  if (!dir || !/^([a-z]:\\|\\\\)/i.test(dir)) return;
  try {
    let t = null;
    const w = fs.watch(dir, { persistent: false }, () => {
      clearTimeout(t);
      t = setTimeout(() => { if (!win.isDestroyed()) win.webContents.send('fx:changed', { key, dir }); }, 350);
    });
    w.on('error', () => { });
    watchers.set(k, { w });
  } catch { }
}

// ---------- Fenêtres ----------
// Icône de l'Explorateur (dossier jaune), pour la barre des tâches de Windows
let explorerImg = null;
async function explorerIcon() {
  if (explorerImg) return explorerImg;
  try {
    const img = await app.getFileIcon(path.join(process.env.WINDIR || 'C:\\Windows', 'explorer.exe'), { size: 'large' });
    if (!img.isEmpty()) explorerImg = img;
  } catch { }
  return explorerImg;
}
const winBuild = () => { const m = os.release().split('.'); return Number(m[2] || 0); };
function open(target, opts = {}) {
  const t = target ? expand(target) : null;
  // Fenêtre déjà ouverte : nouvel onglet dedans (sauf « nouvelle fenêtre »)
  const last = [...wins].filter((w) => !w.isDestroyed()).pop();
  if (last && !opts.newWindow && t) {
    last.webContents.send('fx:open', { path: t, select: opts.select || null });
    if (last.isMinimized()) last.restore();
    last.show(); last.focus();
    return last;
  }
  loadState();
  const acrylic = isWin && winBuild() >= 22621;
  const wa = screen.getPrimaryDisplay().workArea;
  const w = new BrowserWindow({
    width: Math.min(1180, wa.width - 80), height: Math.min(720, wa.height - 60), minWidth: 640, minHeight: 420,
    frame: false, show: false, title: 'Fichiers Island',
    backgroundColor: acrylic ? '#00000000' : (nativeTheme.shouldUseDarkColors ? '#202020' : '#f3f3f3'),
    ...(acrylic ? { backgroundMaterial: 'acrylic' } : {}),
    icon: path.join(__dirname, '..', 'assets', 'icon256.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, plugins: true, sandbox: false }
  });
  wins.add(w);
  // Rangée avec l'Explorateur (dock d'Island et barre de Windows), avec l'icône de l'Explorateur (dossier)
  if (isWin) {
    const explorer = path.join(process.env.WINDIR || 'C:\\Windows', 'explorer.exe');
    try { w.setAppDetails({ appId: 'Microsoft.Windows.Explorer', appIconPath: explorer, appIconIndex: 0 }); } catch { }
    explorerIcon().then((img) => { if (img && !w.isDestroyed()) w.setIcon(img); });
  }
  const q = { acrylic: acrylic ? '1' : '0' };
  if (t) q.path = t;
  if (opts.select) q.select = opts.select;
  w.loadFile(path.join(__dirname, 'files.html'), { query: q });
  w.once('ready-to-show', () => { w.show(); w.focus(); });
  w.on('maximize', () => w.webContents.send('fx:max', true));
  w.on('unmaximize', () => w.webContents.send('fx:max', false));
  w.on('closed', () => {
    wins.delete(w);
    for (const [k, v] of watchers) if (k.startsWith(w.id + ':')) { try { v.w.close(); } catch { } watchers.delete(k); }
  });
  // Liens : jamais dans la fenêtre
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  w.webContents.on('will-navigate', (e) => e.preventDefault());
  log('[fichiers] fenêtre ouverte', t || '');
  return w;
}
// Ouvrir un dossier, ou montrer un fichier dans son dossier
function reveal(p) {
  if (!p) return open(null);
  if (/^island:/.test(p)) return open(p);
  let st = null; try { st = fs.statSync(p); } catch { }
  if (st && !st.isDirectory()) return open(path.dirname(p), { select: p });
  return open(p);
}

// ---------- Bibliothèque du Lecteur : favoris, playlists, récents, infos des morceaux ----------
const libFile = () => path.join(app.getPath('userData'), 'lecteur.json');
let lib = null;
function loadLib() {
  if (lib) return lib;
  try { lib = JSON.parse(fs.readFileSync(libFile(), 'utf8')); } catch { lib = {}; }
  for (const k of ['favorites', 'playlists', 'history']) if (!Array.isArray(lib[k])) lib[k] = [];
  if (!lib.meta || typeof lib.meta !== 'object') lib.meta = {};
  if (!lib.session || typeof lib.session !== 'object') lib.session = null;
  return lib;
}
let libT = null;
function saveLib() {
  clearTimeout(libT);
  libT = setTimeout(() => { try { fs.writeFileSync(libFile(), JSON.stringify(lib)); } catch (e) { log('[lecteur] sauvegarde impossible :', e.message); } }, 400);
}
// Toutes les musiques des dossiers Musique et Téléchargements (sous-dossiers compris)
const AUDIO_RE = /\.(mp3|m4a|flac|wav|ogg|opus|aac|wma|weba)$/i;
async function scanMusic() {
  const roots = [];
  for (const k of ['music', 'downloads']) { try { roots.push(app.getPath(k)); } catch { } }
  const out = [], seen = new Set();
  const queue = [...roots];
  let dirs = 0;
  while (queue.length && dirs < 3000 && out.length < 8000) {
    const d = queue.shift(); dirs++;
    let ents; try { ents = await fsp.readdir(d, { withFileTypes: true }); } catch { continue; }
    for (const e of ents) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) { if (!isHidden(e.name) && !SKIP.has(e.name.toLowerCase())) queue.push(p); continue; }
      if (!AUDIO_RE.test(e.name) || seen.has(p.toLowerCase())) continue;
      seen.add(p.toLowerCase());
      let st = null; try { st = await fsp.stat(p); } catch { }
      out.push({ path: p, name: e.name, mtime: st ? st.mtimeMs : 0, size: st ? st.size : 0 });
    }
  }
  return out;
}
// Petite pochette (listes) : réduite, gardée en mémoire
const thumbCache = new Map();
async function audioThumb(file) {
  if (thumbCache.has(file)) return thumbCache.get(file);
  let url = '';
  try {
    const m = await audioMeta(file);
    const L = loadLib();
    L.meta[file] = { t: m.title || '', a: m.artist || '', al: m.album || '', y: m.year || '' };
    saveLib();
    if (m.cover) { const img = nativeImage.createFromDataURL(m.cover); if (!img.isEmpty()) url = 'data:image/jpeg;base64,' + img.resize({ width: 96, height: 96, quality: 'good' }).toJPEG(82).toString('base64'); }
  } catch { }
  if (thumbCache.size > 800) thumbCache.delete(thumbCache.keys().next().value);
  thumbCache.set(file, url);
  return url;
}

// ---------- Lecteur Island (fenêtre de musique à part) ----------
let playerWin = null, playerQueued = null;
// Taille et place du Lecteur, gardées d'une fois sur l'autre
const playerBoundsFile = () => path.join(app.getPath('userData'), 'lecteur-fenetre.json');
function savedPlayerBounds() {
  try {
    const b = JSON.parse(fs.readFileSync(playerBoundsFile(), 'utf8'));
    if (!(b.width >= 360 && b.height >= 480)) return null;
    // encore visible sur un des écrans branchés ?
    // la barre du haut doit rester attrapable sur un des écrans branchés (écran débranché depuis ?)
    const ok = screen.getAllDisplays().some(({ workArea: a }) =>
      b.y >= a.y - 8 && b.y + 30 <= a.y + a.height && Math.min(b.x + b.width, a.x + a.width) - Math.max(b.x, a.x) >= 120);
    return ok ? b : { width: b.width, height: b.height, max: b.max };
  } catch { return null; }
}
let playerSaveT = null;
function rememberPlayerBounds() {
  clearTimeout(playerSaveT);
  playerSaveT = setTimeout(() => {
    if (!playerWin || playerWin.isDestroyed() || playerWin.isMinimized()) return;
    const b = playerWin.getNormalBounds();
    try { fs.writeFileSync(playerBoundsFile(), JSON.stringify({ ...b, max: playerWin.isMaximized() })); } catch { }
  }, 400);
}

function openPlayer(list, index, add) {
  list = list || [];
  if (playerWin && !playerWin.isDestroyed()) {
    if (!list.length) { if (playerWin.isMinimized()) playerWin.restore(); playerWin.show(); playerWin.focus(); return; }
    playerWin.webContents.send('fx:player', { list, index, add: !!add, next: add === 'next' });
    if (playerWin.isMinimized()) playerWin.restore();
    playerWin.show();
    if (!add) playerWin.focus();
    return;
  }
  const wa = screen.getPrimaryDisplay().workArea;
  const sb = savedPlayerBounds() || {};
  const pw = Math.min(sb.width || 760, wa.width), ph = Math.min(sb.height || 520, wa.height);
  playerWin = new BrowserWindow({
    width: pw, height: ph, minWidth: 360, minHeight: 480, frame: false, show: false, title: 'Lecteur Island',
    backgroundColor: '#14121c', x: sb.x != null ? sb.x : wa.x + wa.width - pw - 40, y: sb.y != null ? sb.y : wa.y + Math.round((wa.height - ph) / 2),
    icon: path.join(__dirname, '..', 'assets', 'player256.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' }
  });
  playerQueued = list.length ? { list, index, add: false } : { restore: true };   // lecteur fermé : « lire ensuite » = lire maintenant
  playerWin.loadFile(path.join(__dirname, 'player.html'));
  playerWin.webContents.once('did-finish-load', () => {
    if (playerQueued) playerWin.webContents.send('fx:player', playerQueued);
    playerQueued = null;
    if (sb.max) playerWin.maximize();
    playerWin.show(); playerWin.focus();
  });
  for (const ev of ['resize', 'move', 'maximize', 'unmaximize']) playerWin.on(ev, rememberPlayerBounds);
  playerWin.on('close', () => { clearTimeout(playerSaveT); try { fs.writeFileSync(playerBoundsFile(), JSON.stringify({ ...playerWin.getNormalBounds(), max: playerWin.isMaximized() })); } catch { } });
  playerWin.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  playerWin.webContents.on('will-navigate', (e) => e.preventDefault());
  playerWin.on('closed', () => { playerWin = null; });
  log('[lecteur] ouvert ·', list.length, 'morceau(x)');
}

// ---------- Dossiers de toutes les applis (registre, option) ----------
const REG_KEYS = ['HKCU\\Software\\Classes\\Directory\\shell', 'HKCU\\Software\\Classes\\Drive\\shell'];
async function setDefault(on) {
  if (!isWin || !app.isPackaged) return { ok: false, error: 'Seulement dans Island installé' };
  const exe = process.execPath;
  for (const k of REG_KEYS) {
    if (on) {
      await run('reg', ['add', `${k}\\IslandFichiers`, '/ve', '/d', 'Ouvrir avec Fichiers Island', '/f']);
      await run('reg', ['add', `${k}\\IslandFichiers\\command`, '/ve', '/d', `"${exe}" --open-folder "%1"`, '/f']);
      await run('reg', ['add', k, '/ve', '/d', 'IslandFichiers', '/f']);
    } else {
      await run('reg', ['delete', k, '/ve', '/f']);
      await run('reg', ['delete', `${k}\\IslandFichiers`, '/f']);
    }
  }
  log('[fichiers] ouverture des dossiers par défaut :', on ? 'Fichiers Island' : 'Explorateur');
  return { ok: true };
}

// ---------- Fenêtre d'aide à côté des « Ouvrir / Enregistrer sous » ----------
let dlgWin = null, dlgHwnd = 0;
function folderSuggestions() {
  const s = loadState();
  const out = [];
  const add = (p, kind) => { if (p && !out.some((x) => x.path.toLowerCase() === p.toLowerCase()) && fs.existsSync(p)) out.push({ path: p, name: path.basename(p) || p, kind }); };
  for (const w of wins) if (!w.isDestroyed() && w.fxCurrent) add(w.fxCurrent, 'open');
  for (const p of s.recentDirs.slice(0, 5)) add(p, 'recent');
  for (const p of s.pins) add(p, 'pin');
  return out.slice(0, 14);
}
function showDlgHelper(ev) {
  if (!ev.hwnd) { dlgHwnd = 0; if (dlgWin && !dlgWin.isDestroyed()) dlgWin.hide(); return; }
  const d = screen.screenToDipRect ? screen.screenToDipRect(null, { x: ev.l, y: ev.t, width: ev.r - ev.l, height: ev.b - ev.t }) : { x: ev.l, y: ev.t, width: ev.r - ev.l, height: ev.b - ev.t };
  const W = 200, H = Math.min(440, Math.max(260, d.height - 40));
  const area = screen.getDisplayMatching(d).workArea;
  let x = d.x - W - 6;
  if (x < area.x) x = d.x + d.width + 6;
  if (x + W > area.x + area.width) x = d.x + 8;
  const y = Math.max(area.y, d.y + 30);
  if (!dlgWin || dlgWin.isDestroyed()) {
    dlgWin = new BrowserWindow({
      width: W, height: H, x, y, frame: false, show: false, resizable: false, skipTaskbar: true, alwaysOnTop: true,
      focusable: false, transparent: true, backgroundColor: '#00000000', hasShadow: false,
      webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true }
    });
    dlgWin.loadFile(path.join(__dirname, 'files-dlg.html'));
    dlgWin.webContents.once('did-finish-load', () => { dlgWin.webContents.send('fx:dlg', folderSuggestions()); if (dlgHwnd) dlgWin.showInactive(); });
  } else {
    dlgWin.webContents.send('fx:dlg', folderSuggestions());
  }
  dlgWin.setBounds({ x: Math.round(x), y: Math.round(y), width: W, height: Math.round(H) });
  const isNew = dlgHwnd !== ev.hwnd;
  dlgHwnd = ev.hwnd;
  if (!dlgWin.webContents.isLoading()) dlgWin.showInactive();
  if (isNew) log('[fichiers] aide « Enregistrer sous » affichée', ev.title || '');
}

// ---------- Appels depuis la page ----------
function handlers() {
  ipcMain.handle('fx', async (e, cmd, a = {}) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    try {
      switch (cmd) {
        case 'init': {
          const s = loadState();
          const known = {};
          for (const k of ['home', 'desktop', 'documents', 'downloads', 'pictures', 'music', 'videos']) { try { known[k] = app.getPath(k); } catch { } }
          return { known, pins: s.pins, tags: s.tags, sep: path.sep, theme: settings.get('files.theme'), dark: nativeTheme.shouldUseDarkColors, hidden: !!settings.get('files.hidden'), ext: settings.get('files.ext') !== false, startAt: settings.get('files.startAt'), user: os.userInfo().username, max: win ? win.isMaximized() : false };
        }
        case 'list': return { ok: true, items: await list(a.dir, a.hidden), dir: expand(a.dir) };
        case 'exists': { const p = expand(a.path); try { const st = await fsp.stat(p); return { ok: true, dir: st.isDirectory(), path: p }; } catch { return { ok: false, path: p }; } }
        case 'stat': { const st = await fsp.stat(a.path); return { ok: true, size: st.size, mtime: st.mtimeMs, ctime: st.birthtimeMs, atime: st.atimeMs, dir: st.isDirectory() }; }
        case 'icon': return await icon(a.path, a.size || 32, !!a.dir);
        case 'drives': { refreshDrives(); return await quickDrives(); }
        case 'phones': refreshPhones(); return phonesInfo;
        case 'mtplist': { const r = await helper('mtplist', { segs: a.segs }, 60000); return r; }
        case 'mtpget': {
          const op = { id: ++opSeq, kind: 'copy', label: 'Copie depuis le téléphone', done: 0, total: 1, count: 0, name: a.names.join(', '), state: 'run' };
          emitOp(op);
          const r = await helperOnce('mtpget', { segs: a.segs, names: a.names, dest: a.dest });
          op.state = r.ok ? 'done' : 'error'; op.done = 1; emitOp(op, { errors: r.ok ? [] : [r.error], dest: a.dest });
          return r;
        }
        case 'mtpput': {
          const op = { id: ++opSeq, kind: 'copy', label: 'Copie vers le téléphone', done: 0, total: 1, count: 0, name: a.paths.map((p) => path.basename(p)).join(', '), state: 'run' };
          emitOp(op);
          const r = await helperOnce('mtpput', { segs: a.segs, paths: a.paths });
          op.state = r.ok ? 'done' : 'error'; op.done = 1; emitOp(op, { errors: r.ok ? [] : [r.error] });
          return r;
        }
        case 'netview': { const r = await helper('netview', { server: a.server || '' }, 30000); return r.ok ? r.list : []; }
        case 'conflicts': { const d = expand(a.dest); return a.items.filter((p) => path.resolve(path.dirname(p)).toLowerCase() !== path.resolve(d).toLowerCase() && fs.existsSync(path.join(d, path.basename(p)))).map((p) => path.basename(p)); }
        case 'copy': return await transfer('copy', a.items, a.dest, a.policy);
        case 'move': return await transfer('move', a.items, a.dest, a.policy);
        case 'cancel': { const op = ops.get(a.id); if (op) op.cancel = true; const j = jobs.get(a.id); if (j) j.cancel = true; return true; }
        case 'trash': {
          const done = [], errors = [];
          for (const p of a.items) { try { await shell.trashItem(p); done.push(p); } catch (err) { errors.push(`${path.basename(p)} : ${err.message}`); } }
          return { ok: !errors.length, errors, undo: { kind: 'trash', items: done } };
        }
        case 'delete': {
          const errors = [];
          for (const p of a.items) { try { await fsp.rm(p, { recursive: true, force: true }); } catch (err) { errors.push(`${path.basename(p)} : ${err.message}`); } }
          return { ok: !errors.length, errors };
        }
        case 'restore': { const r = await helper('restore', { paths: a.items }, 60000); return { ok: r.ok && r.count > 0, count: r.count || 0, error: r.error }; }
        case 'rename': {
          const to = path.join(path.dirname(a.path), a.name);
          if (/[\\/:*?"<>|]/.test(a.name)) return { ok: false, error: 'Caractères interdits : \\ / : * ? " < > |' };
          if (to.toLowerCase() !== a.path.toLowerCase() && fs.existsSync(to)) return { ok: false, error: 'Ce nom existe déjà' };
          await fsp.rename(a.path, to);
          renameTag(a.path, to);
          return { ok: true, path: to, undo: { kind: 'rename', items: [{ from: a.path, to }] } };
        }
        case 'renameMany': {
          const done = [], errors = [];
          // en deux temps (noms provisoires) pour éviter les collisions entre eux
          const tmp = [];
          for (const r of a.pairs) { const t = r.from + '.island-tmp-' + Math.random().toString(36).slice(2, 7); try { await fsp.rename(r.from, t); tmp.push({ ...r, t }); } catch (err) { errors.push(`${path.basename(r.from)} : ${err.message}`); } }
          for (const r of tmp) {
            let to = path.join(path.dirname(r.from), r.name);
            if (fs.existsSync(to)) to = path.join(path.dirname(r.from), freeName(path.dirname(r.from), r.name, false));
            try { await fsp.rename(r.t, to); done.push({ from: r.from, to }); renameTag(r.from, to); } catch (err) { errors.push(`${r.name} : ${err.message}`); try { await fsp.rename(r.t, r.from); } catch { } }
          }
          return { ok: !errors.length, errors, undo: { kind: 'rename', items: done } };
        }
        case 'mkdir': {
          const d = expand(a.dir);
          const name = freeName(d, a.name || 'Nouveau dossier', false);
          const p = path.join(d, name);
          if (a.file) await fsp.writeFile(p, '', { flag: 'wx' }); else await fsp.mkdir(p);
          return { ok: true, path: p, undo: { kind: 'copy', items: [{ created: p }] } };
        }
        case 'undo': return await undo(a.undo);
        case 'open': { const err = await shell.openPath(a.path); return { ok: !err, error: err }; }
        case 'openWith': spawn('rundll32.exe', ['shell32.dll,OpenAs_RunDLL', a.path], { detached: true, stdio: 'ignore' }).unref(); return true;
        case 'terminal': {
          const d = a.dir;
          const p = spawn('wt.exe', ['-d', d], { detached: true, stdio: 'ignore', windowsHide: false });
          p.on('error', () => spawn('cmd.exe', ['/c', 'start', 'powershell.exe', '-NoExit', '-Command', `Set-Location -LiteralPath '${d.replace(/'/g, "''")}'`], { detached: true, stdio: 'ignore' }).unref());
          p.unref();
          return true;
        }
        case 'props': { const r = await helper('props', { path: a.path }); return r.ok && r.done; }
        case 'copyPath': clipboard.writeText(a.paths.map((p) => a.paths.length > 1 ? `"${p}"` : p).join('\r\n')); return true;
        case 'clipSet': { const r = await helper('clipset', { paths: a.paths, cut: !!a.cut }); return r.ok; }
        case 'clipGet': { const r = await helper('clipget'); return r.ok ? { paths: r.paths || [], cut: !!r.cut } : { paths: [], cut: false }; }
        case 'zip': return await zip(a.items);
        case 'unzip': return await unzip(a.path, !!a.here);
        case 'search': search(win, a.id, a.root, a.q || '', a.filters); return true;
        case 'analyze': analyze(win, a.id, a.root); return true;
        case 'watch': watch(win, a.key, a.dir); if (win && a.dir && /^([a-z]:\\|\\\\)/i.test(a.dir)) { win.fxCurrent = a.dir; pushRecent(a.dir); } return true;
        case 'audioMeta': return await audioMeta(a.path);
        case 'player': openPlayer((a.list || []).filter((p) => typeof p === 'string'), a.index || 0, a.next ? 'next' : !!a.add); return true;
        case 'lib': { const L = loadLib(); return { favorites: L.favorites, playlists: L.playlists, history: L.history, meta: L.meta, session: L.session }; }
        case 'libSave': {
          const L = loadLib();
          for (const k of ['favorites', 'playlists', 'history']) if (Array.isArray(a[k])) L[k] = a[k];
          if (a.session !== undefined) L.session = a.session;
          if (a.meta && typeof a.meta === 'object') Object.assign(L.meta, a.meta);
          saveLib(); return true;
        }
        case 'libScan': return await scanMusic();
        case 'audioThumb': return await audioThumb(a.path);
        case 'reveal': reveal(a.path); return true;
        case 'playerWin': {
          if (!playerWin || playerWin.isDestroyed()) return false;
          if (a.do === 'min') playerWin.minimize(); else if (a.do === 'close') playerWin.close();
          return true;
        }
        case 'readText': {
          const fd = await fsp.open(a.path, 'r');
          try { const buf = Buffer.alloc(Math.min(a.max || 200000, (await fd.stat()).size)); await fd.read(buf, 0, buf.length, 0); return buf.toString('utf8'); } finally { await fd.close(); }
        }
        case 'folderSize': { let size = 0, files = 0, dirs = 0; const token = { cancel: false }; jobs.set(a.id, token); await walk(a.path, (p, st, d) => { if (d) dirs++; else { size += st.size; files++; } }, token); jobs.delete(a.id); return { size, files, dirs: Math.max(0, dirs - 1) }; }
        case 'pins': { const s = loadState(); s.pins = a.pins.filter((p) => typeof p === 'string'); saveState(); sendAll('fx:state', { pins: s.pins }); return true; }
        case 'tag': {
          const s = loadState();
          for (const p of a.paths) { if (a.color) s.tags[p] = a.color; else delete s.tags[p]; }
          saveState(); sendAll('fx:state', { tags: s.tags }); return true;
        }
        case 'tagged': {
          const s = loadState();
          const out = [];
          for (const [p, c] of Object.entries(s.tags)) {
            if (a.color && c !== a.color) continue;
            try { const st = await fsp.stat(p); out.push({ name: path.basename(p), path: p, dir: st.isDirectory(), size: st.isDirectory() ? 0 : st.size, mtime: st.mtimeMs, parent: path.dirname(p) }); } catch { }
          }
          return out;
        }
        case 'recent': return await recentFiles();
        case 'gallery': return await gallery();
        case 'shelf': { if (module.exports.onShelf) module.exports.onShelf(a.paths); return true; }
        case 'drag': {
          const files = a.paths.filter((p) => fs.existsSync(p));
          if (!files.length) return false;
          let img = null;
          try { img = await app.getFileIcon(files[0], { size: 'large' }); } catch { }
          if (!img || img.isEmpty()) img = nativeImage.createFromPath(path.join(__dirname, '..', 'assets', 'icon256.png')).resize({ width: 32 });
          e.sender.startDrag({ file: files[0], files, icon: img });
          return true;
        }
        case 'win': {
          if (!win) return false;
          if (a.do === 'min') win.minimize();
          else if (a.do === 'max') win.isMaximized() ? win.unmaximize() : win.maximize();
          else if (a.do === 'close') win.close();
          else if (a.do === 'new') open(a.path || null, { newWindow: true });
          return true;
        }
        case 'settings': settings.set(a.key, a.value); return true;
        case 'status': {
          let ping = null;
          if (proc && helperState.ready) { const t0 = Date.now(); const r = await helper('drives', {}, 8000); ping = r.ok ? Date.now() - t0 : null; }
          return { win: isWin, running: !!proc, ready: helperState.ready, ping, restarts: helperState.restarts, lastError: helperState.lastError, lastEvent: helperState.lastEvent,
            winE: !!settings.get('files.winE'), takeover: !!settings.get('files.takeover'), script: SCRIPT };
        }
        case 'openSettings': if (module.exports.openSettings) module.exports.openSettings('files'); return true;
        case 'dlgGo': {
          if (!dlgHwnd) return false;
          const r = await helper('dlggo', { hwnd: dlgHwnd, path: a.path });
          pushRecent(a.path);
          return r.ok && r.done;
        }
      }
    } catch (err) {
      return { ok: false, error: err.message };
    }
    return null;
  });
}
function renameTag(from, to) {
  const s = loadState();
  let changed = false;
  for (const p of Object.keys(s.tags)) {
    if (p === from || p.startsWith(from + path.sep)) { s.tags[to + p.slice(from.length)] = s.tags[p]; delete s.tags[p]; changed = true; }
  }
  if (changed) { saveState(); sendAll('fx:state', { tags: s.tags }); }
}
function pushRecent(dir) {
  const s = loadState();
  s.recentDirs = [dir, ...s.recentDirs.filter((d) => d.toLowerCase() !== dir.toLowerCase())].slice(0, 12);
  saveState();
}
async function undo(u) {
  if (!u || !u.items || !u.items.length) return { ok: false, error: 'Rien à annuler' };
  const errors = [];
  if (u.kind === 'rename' || u.kind === 'move') {
    for (const it of [...u.items].reverse()) {
      if (!it.from || !it.to) { if (it.created) { try { await shell.trashItem(it.created); } catch (e) { errors.push(e.message); } } continue; }
      try {
        if (sameDrive(it.from, it.to)) await fsp.rename(it.to, it.from);
        else await transfer('move', [it.to], path.dirname(it.from), 'keep');
        renameTag(it.to, it.from);
      } catch (e) { errors.push(`${path.basename(it.to)} : ${e.message}`); }
    }
  } else if (u.kind === 'copy') {
    for (const it of u.items) if (it.created) { try { await shell.trashItem(it.created); } catch (e) { errors.push(e.message); } }
  } else if (u.kind === 'trash') {
    const r = await helper('restore', { paths: u.items }, 60000);
    if (!r.ok || !r.count) errors.push(r.error || 'Introuvable dans la corbeille');
  }
  return { ok: !errors.length, errors };
}
// Fichiers récents de Windows (raccourcis du dossier « Recent »)
async function recentFiles() {
  if (!isWin) return [];
  const dir = path.join(process.env.APPDATA || '', 'Microsoft', 'Windows', 'Recent');
  let ents = []; try { ents = await fsp.readdir(dir); } catch { return []; }
  const lnks = [];
  for (const n of ents) {
    if (!/\.lnk$/i.test(n)) continue;
    try { const st = await fsp.stat(path.join(dir, n)); lnks.push({ n, t: st.mtimeMs }); } catch { }
  }
  lnks.sort((a, b) => b.t - a.t);
  const out = [];
  for (const l of lnks.slice(0, 60)) {
    try {
      const target = shell.readShortcutLink(path.join(dir, l.n)).target;
      if (!target || out.some((o) => o.path === target)) continue;
      const st = await fsp.stat(target);
      out.push({ name: path.basename(target), path: target, dir: st.isDirectory(), size: st.isDirectory() ? 0 : st.size, mtime: st.mtimeMs, used: l.t, parent: path.dirname(target) });
    } catch { }
    if (out.length >= 24) break;
  }
  return out;
}
// Galerie : les photos les plus récentes du dossier Images (et sous-dossiers)
async function gallery() {
  const roots = []; try { roots.push(app.getPath('pictures')); } catch { }
  const out = [];
  const queue = [...roots];
  let dirs = 0;
  while (queue.length && dirs < 400) {
    const d = queue.shift(); dirs++;
    let ents; try { ents = await fsp.readdir(d, { withFileTypes: true }); } catch { continue; }
    for (const e of ents) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) { if (!isHidden(e.name)) queue.push(p); continue; }
      if (!TYPES.image.test(e.name) && !TYPES.video.test(e.name)) continue;
      try { const st = await fsp.stat(p); out.push({ name: e.name, path: p, dir: false, size: st.size, mtime: st.mtimeMs, parent: d }); } catch { }
    }
  }
  out.sort((a, b) => b.mtime - a.mtime);
  return out.slice(0, 400);
}

function init(opts) {
  settings = opts.settings;
  log = opts.log || log;
  broadcastAll = opts.broadcast || broadcastAll;
  handlers();
  onWinE = () => { log('[fichiers] Windows + E'); open(null, { newWindow: true }); };
  onDlg = (ev) => showDlgHelper(ev);
  if (settings.get('files.winE') || settings.get('files.dialogHelper') || settings.get('files.takeover')) setTimeout(startHelper, 4000);
  settings.onChange((key, value) => {
    if (key === 'files.winE' || key === 'files.dialogHelper' || key === 'files.takeover') { if (value) startHelper(); applyHelperSettings(); }
    if (key === 'files.default') setDefault(!!value);
    if (key === 'files.theme' || key === 'files.hidden' || key === 'files.ext') sendAll('fx:prefs', { theme: settings.get('files.theme'), hidden: !!settings.get('files.hidden'), ext: settings.get('files.ext') !== false });
  });
  nativeTheme.on('updated', () => sendAll('fx:prefs', { dark: nativeTheme.shouldUseDarkColors }));
  ipcMain.on('fx:dlgClose', () => { if (dlgWin && !dlgWin.isDestroyed()) dlgWin.hide(); });
}
function stop() {
  stopping = true;
  if (proc) { try { proc.kill(); } catch { } }
  for (const v of watchers.values()) { try { v.w.close(); } catch { } }
}
// « Ouvrir ce dossier » depuis Island : Fichiers Island si l'option est active, sinon l'Explorateur
function openFolder(p) {
  if (settings && settings.get('files.fromIsland')) { reveal(p); return true; }
  return false;
}

module.exports = { init, open, reveal, openFolder, stop, setDefault, openPlayer, onShelf: null, openSettings: null };
