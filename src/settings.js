// Paramètres d'Island : un seul endroit, partagé par la pilule et la fenêtre de réglages.
// Fichier : %APPDATA%\island\settings.json
const { app } = require('electron');
const fs = require('fs');
const path = require('path');

const DEFAULTS = {
  // Pilule active ou non
  'island.enabled': true,
  'island.design': 'pill',            // pill (pilule flottante) | notch (encoche en haut, onglets Nook / Tray)
  'island.passThrough': 'dwell',     // dwell (s'ouvre après un court arrêt) | alt | always (Alt pour ouvrir) | off
  'island.dwell': 3.5,               // navigateur : secondes de survol avant que la pilule s'ouvre (max 15)

  // Apparence
  'appearance.position': 'center',   // center | left | right
  'appearance.offsetY': 0,           // décalage depuis le haut (px)
  'appearance.style': 'black',       // black | glass
  'appearance.glass': 'medium',      // light | medium | strong (opacité du verre)
  'idle.anim': true,                 // animation quand rien ne se passe
  'idle.delay': 60,                  // secondes avant l'animation
  'idle.image': '',                  // image de fond (copiée dans le dossier d'Island)
  'idle.weather': true,              // effets météo par-dessus (pluie, nuages, soleil, étoiles)
  'idle.focus': { x: 0.5, y: 0.5, zoom: 1 },   // partie de l'image montrée (centre + zoom)

  // Activités en direct
  'activity.downloads': true,
  'activity.received': true,
  'activity.addToShelf': false,
  'activity.power': true,
  'activity.devices': true,
  'activity.network': true,
  'activity.capslock': true,
  'activity.copy': true,

  // Dock (barre des tâches)
  'dock.enabled': false,
  'dock.style': 'glass',             // glass (verre Island) | acrylic (flou réel Windows 11)
  'dock.size': 'medium',             // small | medium | large
  'dock.margin': 8,                  // écart avec le bas de l'écran (px)
  'dock.maxApps': 0,                 // applis visibles avant le bouton ⋯ (0 = automatique selon l'écran)
  'dock.replace': true,              // le dock remplace la barre Windows (cachée)
  'dock.reserve': true,              // les fenêtres agrandies s'arrêtent au-dessus du dock
  'dock.layout': 'full',             // full (pleine largeur, rien de vide) | floating (centré)
  'dock.side': true,                 // îlot à gauche du dock (musique, minuteur)
  'dock.controlCenter': true,        // clic sur Wi-Fi / son : centre de contrôle Island
  'dock.startButton': 'launcher',    // launcher (menu Démarrer Island) | windows (menu Démarrer de Windows)
  'dock.winKey': true,               // la touche Windows seule ouvre le menu Island
  'dock.minAnim': 'windows',         // réduire une fenêtre : windows (animation de Windows) | glide (Island : glisse vers l'icône)
  'dock.previews': true,             // aperçu des fenêtres au survol d'une icône
  // Cases du centre de contrôle (modifiables avec le crayon), dans l'ordre
  'cc.tiles': ['wifi', 'bt', 'hotspot', 'mute', 'capture', 'settings'],

  // Curseurs Island (remplacent ceux de Windows)
  'cursor.enabled': false,
  'cursor.theme': 'blob',            // blob | ghost | cat | neon | candy | flame | shadow | rolled | custom
  'cursor.color': '#5ad41e',
  'cursor.size': 48,                 // 32 | 48 | 64 | 96 | 128 px
  'cursor.anim': true,               // yeux qui clignent, néon qui pulse…
  'cursor.custom': '',               // image perso (copiée dans le dossier d'Island)
  'cursor.hot': { x: 0.08, y: 0.08 },  // point de clic de l'image perso (0 à 1)

  // Textes copiés
  'clip.enabled': true,
  'clip.max': 30,

  // Général
  'size': 'auto',              // 'auto' | 1 | 1.15 | 1.3 | 1.5
  'minimal': false,            // petite pilule quand rien ne se passe
  'showClock': true,
  'showDate': false,
  'showTemp': true,
  'sounds': true,
  'hideFullscreen': true,

  // Onglets visibles
  'pages.music': true,
  'pages.files': true,
  'pages.focus': true,
  'pages.todo': true,
  'pages.system': true,
  'pages.notifs': true,

  // Musique
  'music.enabled': true,
  'music.lyrics': true,
  'music.compactLyrics': true,

  // Notifications
  'notif.show': true,
  'notif.focusMute': true,
  'notif.duration': 6,
  'notif.muted': [],           // applis qui ne s'affichent pas dans la pilule

  // Tâches
  'todo.carry': true,

  // Pomodoro
  'focus.work': 25,
  'focus.brk': 5,
  'focus.autoBreak': true,

  // Eau
  'water.on': true,
  'water.goal': 8,
  'water.every': 45,
  'water.night': true,         // pas de rappel entre 22 h et 7 h

  // Étagère
  'shelf.max': 30,

  // Fichiers Island
  'files.winE': true,           // Windows + E ouvre Fichiers Island
  'files.fromIsland': true,     // dossiers ouverts depuis Island (dock, menu, étagère)
  'files.default': false,
  'files.takeover': true,       // une fenêtre de l'Explorateur s'ouvre : elle est remplacée par Fichiers Island       // dossiers ouverts par toutes les applis (double-clic sur le bureau…)
  'files.dialogHelper': true,   // barre « Aller vers… » à côté des fenêtres Ouvrir / Enregistrer sous
  'files.hidden': false,
  'files.ext': true,
  'files.theme': 'auto',        // auto | dark | light
  'files.startAt': 'pc',        // pc | home

  // Écran de verrouillage
  'lock.enabled': true,
  'lock.idleMin': 5,            // minutes sans toucher au PC (0 = seulement avec « Verrouiller »)
  'lock.lockWindows': true,     // au déverrouillage : vrai verrouillage Windows (code PIN)
  'lock.media': 'cover',        // cover (grande miniature) | lyrics (paroles synchronisées)
  'lock.weather': true,
  'lock.quotes': true,
  'lock.bg': 'quote',           // quote (ambiance de la citation) | wallpaper (fond du bureau) | gradient (dégradé animé)
  'lock.dim': true,             // assombrir après 30 s
  'lock.name': '',              // prénom dans « Bonsoir … » (vide = nom du compte Windows)

  // Météo
  'weather.place': { name: 'Lomé', country: 'Togo', lat: 6.1375, lon: 1.2123 },

  // Interne
  'migrated': false
};

let data = { ...DEFAULTS };
const listeners = [];
const file = () => path.join(app.getPath('userData'), 'settings.json');

function load() {
  try {
    const saved = JSON.parse(fs.readFileSync(file(), 'utf8'));
    for (const k of Object.keys(DEFAULTS)) {
      if (k in saved && valid(k, saved[k])) data[k] = saved[k];
    }
  } catch { /* premier lancement : valeurs par défaut */ }
}

function save() {
  try { fs.writeFileSync(file(), JSON.stringify(data, null, 2)); } catch { }
}

// Valeurs possibles pour les réglages à choix
const ENUMS = {
  'appearance.position': ['center', 'left', 'right'],
  'appearance.style': ['black', 'glass'],
  'appearance.glass': ['light', 'medium', 'strong'],
  'dock.style': ['glass', 'acrylic'],
  'dock.size': ['small', 'medium', 'large'],
  'dock.startButton': ['launcher', 'windows'],
  'dock.layout': ['full', 'floating'],
  'island.passThrough': ['dwell', 'alt', 'always', 'off'],
  'island.dwell': [1, 2, 3.5, 5, 10, 15],
  'island.design': ['pill', 'notch'],
  'dock.minAnim': ['windows', 'glide'],
  'lock.media': ['cover', 'lyrics'],
  'files.theme': ['auto', 'dark', 'light'],
  'files.startAt': ['pc', 'home'],
  'lock.bg': ['quote', 'wallpaper', 'gradient'],
  'lock.idleMin': [0, 2, 5, 10, 15, 30],
  'cursor.theme': ['blob', 'ghost', 'cat', 'neon', 'candy', 'flame', 'shadow', 'rolled', 'custom'],
  'cursor.size': [32, 48, 64, 96, 128]
};

// La valeur doit avoir le même type que la valeur par défaut
function valid(key, value) {
  const def = DEFAULTS[key];
  if (def === undefined) return false;
  if (ENUMS[key]) return ENUMS[key].includes(value);
  if (key === 'size') return value === 'auto' || [1, 1.15, 1.3, 1.5].includes(value);
  if (key === 'appearance.offsetY') return Number.isFinite(value) && value >= 0 && value <= 80;
  if (key === 'dock.margin') return Number.isFinite(value) && value >= 0 && value <= 40;
  if (key === 'lock.name') return typeof value === 'string' && value.length <= 30;
  if (key === 'dock.maxApps') return [0, 6, 8, 10, 12, 16].includes(value);
  if (Array.isArray(def)) return Array.isArray(value) && value.every((v) => typeof v === 'string');
  if (key === 'cc.tiles') {
    const ok = ['wifi', 'bt', 'hotspot', 'mute', 'capture', 'settings', 'saver', 'airplane', 'dark', 'project', 'desktop', 'emoji'];
    return Array.isArray(value) && value.length <= 12 && value.every((v) => ok.includes(v)) && new Set(value).size === value.length;
  }
  if (key === 'cursor.color') return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
  if (key === 'cursor.hot') return value && [value.x, value.y].every((n) => Number.isFinite(n) && n >= 0 && n <= 1);
  if (key === 'idle.focus') {
    return value && [value.x, value.y].every((n) => Number.isFinite(n) && n >= 0 && n <= 1)
      && Number.isFinite(value.zoom) && value.zoom >= 1 && value.zoom <= 4;
  }
  if (def && typeof def === 'object') {
    return value && typeof value.name === 'string' && Number.isFinite(value.lat) && Number.isFinite(value.lon);
  }
  if (typeof def === 'number') return Number.isFinite(value) && value > 0 && value <= 600;
  return typeof value === typeof def;
}

function all() { return { ...data }; }
function get(key) { return data[key]; }

function set(key, value) {
  if (!valid(key, value)) return false;
  if (JSON.stringify(data[key]) === JSON.stringify(value)) return true;
  data[key] = value;
  save();
  for (const fn of listeners) { try { fn(key, value, all()); } catch { } }
  return true;
}

function onChange(fn) { listeners.push(fn); }

module.exports = { DEFAULTS, load, all, get, set, onChange };
