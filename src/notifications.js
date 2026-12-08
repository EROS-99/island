// Notifications Windows : lecture de la base locale où Windows range les notifications
// %LOCALAPPDATA%\Microsoft\Windows\Notifications\wpndatabase.db (+ fichier -wal)
// Rien ne sort du PC : on lit juste ce fichier, en lecture seule.
const fs = require('fs');
const path = require('path');
const { pathToFileURL, fileURLToPath } = require('url');

const DIR = path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'Windows', 'Notifications');
const DB = path.join(DIR, 'wpndatabase.db');
const WAL = DB + '-wal';

let SQL = null;
async function sql() {
  if (!SQL) {
    const initSqlJs = require('sql.js');
    const wasmBinary = fs.readFileSync(require.resolve('sql.js/dist/sql-wasm.wasm'));
    SQL = await initSqlJs({ wasmBinary });
  }
  return SQL;
}

// ---------- Fusion du journal WAL dans une copie de la base ----------
// Windows écrit d'abord les nouvelles notifications dans le fichier -wal :
// sans cette étape, on raterait les plus récentes.
function mergeWal(dbBuf, walBuf) {
  if (!walBuf || walBuf.length < 32) return dbBuf;
  const magic = walBuf.readUInt32BE(0);
  if (magic !== 0x377f0682 && magic !== 0x377f0683) return dbBuf;
  const pageSize = walBuf.readUInt32BE(8);
  const salt1 = walBuf.readUInt32BE(16);
  const salt2 = walBuf.readUInt32BE(20);
  const frameSize = 24 + pageSize;

  const pending = [];
  const committed = new Map();   // numéro de page -> contenu
  let dbPages = Math.floor(dbBuf.length / pageSize);

  for (let off = 32; off + frameSize <= walBuf.length; off += frameSize) {
    if (walBuf.readUInt32BE(off + 8) !== salt1 || walBuf.readUInt32BE(off + 12) !== salt2) break;
    const pgno = walBuf.readUInt32BE(off);
    const commitSize = walBuf.readUInt32BE(off + 4);
    pending.push([pgno, walBuf.subarray(off + 24, off + 24 + pageSize)]);
    if (commitSize > 0) {          // fin d'une transaction validée
      for (const [n, data] of pending) committed.set(n, data);
      pending.length = 0;
      dbPages = commitSize;
    }
  }
  if (!committed.size) return dbBuf;

  const out = Buffer.alloc(dbPages * pageSize);
  dbBuf.copy(out, 0, 0, Math.min(dbBuf.length, out.length));
  for (const [n, data] of committed) {
    if (n <= dbPages) data.copy(out, (n - 1) * pageSize);
  }
  // Marque la copie comme base "classique" (sans WAL)
  out[18] = 1;
  out[19] = 1;
  return out;
}

// ---------- Lecture du contenu XML d'une notification ----------
const decodeXml = (s) => s
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
  .replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
  .replace(/&amp;/g, '&');

function parsePayload(xml) {
  const texts = [...xml.matchAll(/<text\b[^>]*>([\s\S]*?)<\/text>/gi)]
    .map((m) => decodeXml(m[1]).trim())
    .filter(Boolean);
  // Image de l'expéditeur (photo de profil WhatsApp, logo…) si c'est un fichier local
  let image = null;
  const img = xml.match(/<image\b[^>]*placement="appLogoOverride"[^>]*>/i) || xml.match(/<image\b[^>]*>/i);
  if (img) {
    const src = (img[0].match(/src="([^"]+)"/i) || [])[1];
    if (src && /^file:/i.test(src)) {
      try { image = fileURLToPath(decodeXml(src)); } catch { }
    }
  }
  // Lien d'ouverture prévu par l'appli (ex. « whatsapp://… » pour ouvrir la bonne conversation)
  const toast = xml.match(/<toast\b[^>]*>/i);
  let launch = '';
  if (toast && /activationType="protocol"/i.test(toast[0])) launch = decodeXml((toast[0].match(/launch="([^"]*)"/i) || [])[1] || '');
  return { title: texts[0] || '', body: texts.slice(1).join(' · '), image, launch };
}

// "5319275A.WhatsAppDesktop_cv1g1gvanyjgm!App" -> "WhatsApp"
function appName(id) {
  if (!id) return 'Notification';
  const known = [
    [/whatsapp/i, 'WhatsApp'], [/brave/i, 'Brave'], [/chrome/i, 'Chrome'], [/msedge|edge/i, 'Edge'],
    [/outlook/i, 'Outlook'], [/teams/i, 'Teams'], [/telegram/i, 'Telegram'], [/discord/i, 'Discord'],
    [/spotify/i, 'Spotify'], [/firefox/i, 'Firefox'], [/skydrive|onedrive/i, 'OneDrive'],
    [/windows\.defender|securityhealth/i, 'Sécurité Windows'], [/messenger/i, 'Messenger'],
    [/zoom/i, 'Zoom'], [/gmail/i, 'Gmail']
  ];
  for (const [re, name] of known) if (re.test(id)) return name;
  let n = id.split('!')[0].split('_')[0];
  n = n.split(/[.\\]/).filter(Boolean).pop() || n;
  return n.replace(/\.exe$/i, '').replace(/([a-z])([A-Z])/g, '$1 $2');
}

const fileTimeToMs = (ft) => (ft ? Math.round(Number(ft) / 10000 - 11644473600000) : Date.now());

function imageToDataUrl(p) {
  try {
    if (!p || !fs.existsSync(p) || fs.statSync(p).size > 400 * 1024) return null;
    const ext = path.extname(p).toLowerCase();
    const mime = ext === '.png' ? 'image/png' : ext === '.gif' ? 'image/gif' : 'image/jpeg';
    return `data:${mime};base64,` + fs.readFileSync(p).toString('base64');
  } catch { return null; }
}

// ---------- Lecture de la base ----------
async function readLatest(limit = 30, dbPath = DB) {
  const dbBuf = fs.readFileSync(dbPath);
  let walBuf = null;
  try { walBuf = fs.readFileSync(dbPath + '-wal'); } catch { }
  const SQLjs = await sql();
  const db = new SQLjs.Database(new Uint8Array(mergeWal(dbBuf, walBuf)));
  try {
    const res = db.exec(`
      SELECT n.Id, n.ArrivalTime, n.Payload, h.PrimaryId
      FROM Notification n LEFT JOIN NotificationHandler h ON n.HandlerId = h.RecordId
      WHERE n.Type = 'toast'
      ORDER BY n.Id DESC LIMIT ${Number(limit) || 30}`);
    if (!res.length) return [];
    return res[0].values.map(([id, at, payload, handler]) => {
      const xml = typeof payload === 'string' ? payload : Buffer.from(payload || []).toString('utf8');
      const p = parsePayload(xml);
      return {
        id,
        time: fileTimeToMs(at),
        app: appName(handler),
        appId: handler || '',
        title: p.title,
        body: p.body,
        image: imageToDataUrl(p.image),
        launch: p.launch
      };
    }).filter((n) => n.title || n.body);
  } finally {
    db.close();
  }
}

// ---------- Surveillance ----------
class NotificationWatcher {
  constructor(onNew, logger = console.log, dbPath = DB) {
    this.onNew = onNew;
    this.log = logger;
    this.dbPath = dbPath;
    this.lastId = null;
    this.lastSig = '';
    this.timer = null;
    this.busy = false;
  }

  available() { return fs.existsSync(this.dbPath); }

  start() {
    if (!this.available()) {
      this.log('[notifs] base des notifications introuvable :', this.dbPath);
      return;
    }
    this.check(true);
    this.timer = setInterval(() => this.check(false), 2000);
  }

  // Ne relit la base que si un des deux fichiers a changé
  signature() {
    const sig = (p) => { try { const s = fs.statSync(p); return s.mtimeMs + ':' + s.size; } catch { return '-'; } };
    return sig(this.dbPath) + '|' + sig(this.dbPath + '-wal');
  }

  async check(first) {
    if (this.busy) return;
    const sig = this.signature();
    if (!first && sig === this.lastSig) return;
    this.busy = true;
    this.lastSig = sig;
    try {
      const list = await readLatest(30, this.dbPath);
      const maxId = list.reduce((m, n) => Math.max(m, n.id), 0);
      if (this.lastId === null) {
        this.lastId = maxId;               // au démarrage : on n'affiche pas l'historique
        this.log('[notifs] surveillance active,', list.length, 'notifications récentes');
      } else {
        const fresh = list.filter((n) => n.id > this.lastId).reverse();
        if (maxId > this.lastId) this.lastId = maxId;
        for (const n of fresh) this.onNew(n);
      }
      this.history = list;
    } catch (e) {
      this.log('[notifs] erreur de lecture :', e.message);
    } finally {
      this.busy = false;
    }
  }

  recent() { return this.history || []; }

  stop() { clearInterval(this.timer); }
}

module.exports = { NotificationWatcher, readLatest, mergeWal, parsePayload, appName };
