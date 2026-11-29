// Étagère à fichiers : garde une liste de chemins (les fichiers ne sont pas copiés)
const { app, shell } = require('electron');
const fs = require('fs');
const path = require('path');

let MAX_ITEMS = 30;
const setMax = (n) => { if (Number.isFinite(n) && n > 0) MAX_ITEMS = n; };
let items = [];             // [{ path, name }]
const icons = new Map();    // chemin -> nativeImage

const storeFile = () => path.join(app.getPath('userData'), 'shelf.json');

function save() {
  try { fs.writeFileSync(storeFile(), JSON.stringify(items.map((i) => i.path), null, 2)); } catch { }
}

async function loadIcon(p) {
  if (icons.has(p)) return icons.get(p);
  try {
    const img = await app.getFileIcon(p, { size: 'normal' });
    icons.set(p, img);
    return img;
  } catch { return null; }
}

// Liste envoyée à l'interface (avec icône et indicateur "fichier introuvable")
async function list() {
  const out = [];
  for (const it of items) {
    const exists = fs.existsSync(it.path);
    const icon = exists ? await loadIcon(it.path) : null;
    out.push({ ...it, missing: !exists, icon: icon && !icon.isEmpty() ? icon.toDataURL() : null });
  }
  return out;
}

async function init() {
  try {
    const saved = JSON.parse(fs.readFileSync(storeFile(), 'utf8'));
    items = saved.filter((p) => typeof p === 'string').map((p) => ({ path: p, name: path.basename(p) }));
  } catch { items = []; }
}

async function add(paths) {
  for (const p of paths) {
    if (!p || items.some((i) => i.path === p)) continue;
    if (!fs.existsSync(p)) continue;
    items.unshift({ path: p, name: path.basename(p) || p });
  }
  items = items.slice(0, MAX_ITEMS);
  save();
  return list();
}

async function remove(p) {
  items = items.filter((i) => i.path !== p);
  icons.delete(p);
  save();
  return list();
}

async function clear() {
  items = [];
  icons.clear();
  save();
  return list();
}

const has = (p) => items.some((i) => i.path === p);
const open = (p) => has(p) && shell.openPath(p);
const reveal = (p) => has(p) && shell.showItemInFolder(p);
const iconFor = (p) => icons.get(p) || null;

module.exports = { init, list, add, remove, clear, open, reveal, has, iconFor, setMax };
