// Lanceur d'applis : recherche + grille de toutes les applis du menu Démarrer
const api = window.islandApi;
const $ = (id) => document.getElementById(id);
const COLS = 5;
let all = [];
let shown = [];
let sel = 0;
let loading = true;

// Recherche sans tenir compte des accents ni des majuscules
const plain = (s) => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

function score(name, q) {
  const n = plain(name);
  if (!q) return 1;
  if (n.startsWith(q)) return 3;
  if (n.split(/[\s\-_.]+/).some((w) => w.startsWith(q))) return 2;
  return n.includes(q) ? 1 : 0;
}

function render() {
  const q = plain($('q').value.trim());
  shown = all.map((a) => ({ a, s: score(a.name, q) })).filter((x) => x.s > 0)
    .sort((x, y) => y.s - x.s || x.a.name.localeCompare(y.a.name, 'fr')).map((x) => x.a);
  sel = Math.min(sel, Math.max(0, shown.length - 1));
  const grid = $('grid');
  grid.textContent = '';
  shown.forEach((a, i) => {
    const b = document.createElement('button');
    b.className = 'app' + (i === sel ? ' sel' : '') + (a.pinned ? ' pinned' : '');
    b.title = a.name;
    let ic;
    if (a.icon) { ic = document.createElement('img'); ic.src = a.icon; ic.alt = ''; }
    else { ic = document.createElement('span'); ic.className = 'letter'; ic.textContent = a.name.charAt(0).toUpperCase(); }
    const name = document.createElement('span');
    name.textContent = a.name;
    const pin = document.createElement('i');
    pin.className = 'pin';
    pin.textContent = '📌';
    pin.title = a.pinned ? 'Retirer du dock' : 'Épingler au dock';
    pin.addEventListener('click', (e) => { e.stopPropagation(); api.launcherPin(a.id); });
    b.append(ic, name, pin);
    b.addEventListener('click', () => api.launcherOpen(a.id));
    b.addEventListener('contextmenu', (e) => { e.preventDefault(); api.launcherPin(a.id); });
    grid.appendChild(b);
  });
  const empty = $('empty');
  empty.hidden = shown.length > 0;
  empty.textContent = loading && !all.length ? 'Chargement des applis…' : 'Aucune appli ne correspond';
}

function moveSel(d) {
  if (!shown.length) return;
  sel = Math.min(shown.length - 1, Math.max(0, sel + d));
  [...$('grid').children].forEach((c, i) => c.classList.toggle('sel', i === sel));
  $('grid').children[sel].scrollIntoView({ block: 'nearest' });
}

api.onLauncher((data) => {
  all = data.apps || [];
  loading = data.loading;
  render();
});

$('q').addEventListener('input', () => { sel = 0; render(); });
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') api.launcherClose();
  else if (e.key === 'Enter' && shown[sel]) api.launcherOpen(shown[sel].id);
  else if (e.key === 'ArrowRight') { moveSel(1); e.preventDefault(); }
  else if (e.key === 'ArrowLeft') { moveSel(-1); e.preventDefault(); }
  else if (e.key === 'ArrowDown') { moveSel(COLS); e.preventDefault(); }
  else if (e.key === 'ArrowUp') { moveSel(-COLS); e.preventDefault(); }
});
window.addEventListener('focus', () => $('q').focus());
$('q').focus();
render();
