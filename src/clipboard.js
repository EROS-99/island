// Historique des textes copiés (Ctrl+C)
// Respecte les gestionnaires de mots de passe : les textes marqués « à ne pas surveiller »
// par Windows (KeePass, Bitwarden, 1Password…) ne sont jamais enregistrés.
const { app, clipboard } = require('electron');
const fs = require('fs');
const path = require('path');

const MAX_LEN = 20000;
let items = [];            // [{ id, text, time }]
let last = '';
let max = 30;
let enabled = true;
let persist = false;
let onChange = () => {};
let timer = null;

const file = () => path.join(app.getPath('userData'), 'clips.json');

function save() {
  try {
    if (persist) fs.writeFileSync(file(), JSON.stringify(items));
    else if (fs.existsSync(file())) fs.unlinkSync(file());
  } catch { }
}

// Le texte copié est-il marqué « privé » par l'appli qui l'a copié ?
function isPrivate() {
  try {
    if (clipboard.readBuffer('ExcludeClipboardContentFromMonitorProcessing').length) return true;
  } catch { }
  try {
    const b = clipboard.readBuffer('CanIncludeInClipboardHistory');
    if (b.length >= 4 && b.readUInt32LE(0) === 0) return true;
  } catch { }
  return false;
}

function add(text, notify = true) {
  if (typeof text !== 'string') return;
  text = text.length > MAX_LEN ? text.slice(0, MAX_LEN) : text;
  if (!text.trim()) return;
  items = items.filter((i) => i.text !== text);           // pas de doublon : on remonte
  items.unshift({ id: Date.now() + Math.random(), text, time: Date.now() });
  items = items.slice(0, max);
  save();
  if (notify) onChange(list());
}

function poll() {
  if (!enabled) return;
  let t;
  try { t = clipboard.readText(); } catch { return; }
  if (t === last) return;
  last = t;
  if (isPrivate()) return;
  add(t);
}

function start(opts, cb) {
  onChange = cb;
  configure(opts);
  if (persist) {
    try { items = JSON.parse(fs.readFileSync(file(), 'utf8')).slice(0, max); } catch { items = []; }
  }
  try { last = clipboard.readText(); } catch { }   // ce qui est déjà copié au démarrage ne compte pas
  timer = setInterval(poll, 800);
}

function configure({ enabled: e, persist: p, max: m }) {
  if (typeof e === 'boolean') enabled = e;
  if (typeof m === 'number') { max = m; items = items.slice(0, max); }
  if (typeof p === 'boolean' && p !== persist) { persist = p; save(); }
}

function list() { return items.map((i) => ({ ...i })); }

// Recopier un ancien texte (sans le compter comme une nouvelle copie)
function copy(id) {
  const it = items.find((i) => i.id === id);
  if (!it) return false;
  last = it.text;
  clipboard.writeText(it.text);
  add(it.text);
  return true;
}

function remove(id) { items = items.filter((i) => i.id !== id); save(); onChange(list()); }
function clear() { items = []; save(); onChange(list()); }
function stop() { clearInterval(timer); }

module.exports = { start, stop, configure, list, add, copy, remove, clear };
