// Historique des textes copiés (Ctrl+C) — TEMPORAIRE :
// gardé seulement en mémoire, vidé à chaque fermeture d'Island (donc à chaque mise à jour).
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
let onChange = () => {};
let onCopied = () => {};
let selfWriteAt = 0;      // moment où Island a lui-même recopié un texte
let timer = null;

const file = () => path.join(app.getPath('userData'), 'clips.json');

// Rien n'est écrit sur le disque. On supprime l'ancien fichier des versions ≤ 0.11.
function save() {
  try { if (fs.existsSync(file())) fs.unlinkSync(file()); } catch { }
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
  // Hors Windows (pas de signal de copie) : on prévient ici
  if (process.platform !== 'win32' && t && Date.now() - selfWriteAt > 1500) onCopied('text');
  if (isPrivate()) return;
  add(t);
}

// Appelé quand Windows signale une nouvelle copie (texte, image, fichiers…)
function copiedSignal() {
  if (Date.now() - selfWriteAt < 1500) return;          // c'est Island qui a recopié
  setTimeout(() => {
    let formats = [];
    try { formats = clipboard.availableFormats(); } catch { }
    let kind = 'other';
    if (formats.some((f) => f.startsWith('image/'))) kind = 'image';
    else if (formats.some((f) => /uri-list|FileNameW|FileGroupDescriptor/i.test(f))) kind = 'files';
    else if (formats.some((f) => f.startsWith('text/'))) kind = 'text';
    onCopied(kind);
    poll();                                              // met l'historique à jour tout de suite
  }, 80);
}

function start(opts, cb, copiedCb) {
  onChange = cb;
  if (copiedCb) onCopied = copiedCb;
  configure(opts);
  save();                                          // efface un éventuel ancien historique enregistré
  try { last = clipboard.readText(); } catch { }   // ce qui est déjà copié au démarrage ne compte pas
  timer = setInterval(poll, 800);
}

function configure({ enabled: e, max: m }) {
  if (typeof e === 'boolean') { enabled = e; if (!e) items = []; }
  if (typeof m === 'number') { max = m; items = items.slice(0, max); }
}

function list() { return items.map((i) => ({ ...i })); }

// Recopier un ancien texte (sans le compter comme une nouvelle copie)
function copy(id) {
  const it = items.find((i) => i.id === id);
  if (!it) return false;
  last = it.text;
  selfWriteAt = Date.now();
  clipboard.writeText(it.text);
  add(it.text);
  return true;
}

function remove(id) { items = items.filter((i) => i.id !== id); save(); onChange(list()); }
function clear() { items = []; save(); onChange(list()); }
function stop() { clearInterval(timer); }

module.exports = { start, stop, configure, list, add, copy, remove, clear, copiedSignal };
