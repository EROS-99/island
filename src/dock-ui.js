// Interface du dock : affiche les applis, envoie les clics au processus principal
const api = window.islandApi;
const $ = (id) => document.getElementById(id);
const SIZES = { small: 40, medium: 48, large: 56 };

let overflowKeys = [];

function render(st) {
  document.documentElement.style.setProperty('--cell', (SIZES[st.size] || 48) + 'px');
  document.body.classList.toggle('acrylic', st.style === 'acrylic');
  document.body.classList.toggle('replace', !!st.replace);

  // Comme Windows : un nombre de places, le reste derrière le bouton ⋯
  let visible = st.items;
  let hidden = [];
  const max = Math.max(1, st.maxSlots || 12);
  if (st.items.length > max) {
    visible = st.items.slice(0, max);
    hidden = st.items.slice(max);
    // L'appli au premier plan reste toujours visible
    const act = hidden.find((i) => i.active);
    if (act) {
      const out = visible[visible.length - 1];
      visible = visible.slice(0, -1).concat(act);
      hidden = [out, ...hidden.filter((i) => i !== act)];
    }
  }
  overflowKeys = hidden.map((i) => i.key);

  const pinsBox = $('pins');
  const runBox = $('running');
  pinsBox.textContent = '';
  runBox.textContent = '';
  for (const it of visible) (it.pinned ? pinsBox : runBox).appendChild(DockCells.cellFor(it));
  $('sep2').hidden = !runBox.children.length || !pinsBox.children.length;
  $('more').hidden = !hidden.length;
  $('more').title = hidden.length + ' autre' + (hidden.length > 1 ? 's' : '') + ' appli' + (hidden.length > 1 ? 's' : '');
  $('more').classList.toggle('has-active', hidden.some((i) => i.windows.length));
  requestAnimationFrame(reportWidth);
}

// Largeur réelle du contenu, renvoyée dès qu'elle change (batterie, heure, icônes…)
let lastW = 0;
function reportWidth() {
  const d = $('dock');
  d.style.minWidth = '0';
  const w = Math.ceil(d.scrollWidth) + 2;
  d.style.minWidth = '';
  if (Math.abs(w - lastW) > 1) { lastW = w; api.dockWidth(w); }
}
new ResizeObserver(reportWidth).observe($('dock'));
setInterval(reportWidth, 1000);

api.onDock(render);
$('start').addEventListener('click', () => api.dockStart());
$('add').addEventListener('click', () => api.dockAddPin());
$('more').addEventListener('click', () => {
  const r = $('more').getBoundingClientRect();
  api.dockOverflow(overflowKeys, { x: r.x, y: r.y, width: r.width, height: r.height });
});

// Glisser-déposer : réordonner les épingles, ou ajouter un .exe / raccourci depuis l'Explorateur
const dock = $('dock');
dock.addEventListener('dragover', (e) => { e.preventDefault(); dock.classList.add('drop'); });
dock.addEventListener('dragleave', () => dock.classList.remove('drop'));
dock.addEventListener('drop', (e) => {
  e.preventDefault();
  dock.classList.remove('drop');
  const pinId = e.dataTransfer.getData('application/x-island-pin');
  if (pinId) {
    const target = e.target.closest('.cell[data-pin]');
    const ids = [...$('pins').children].map((c) => c.dataset.pin).filter((id) => id !== pinId);
    const at = target ? ids.indexOf(target.dataset.pin) : ids.length;
    ids.splice(at < 0 ? ids.length : at, 0, pinId);
    api.dockReorder(ids);
    return;
  }
  const paths = [...e.dataTransfer.files].map((f) => api.pathForFile(f)).filter(Boolean);
  if (paths.length) api.dockDropFiles(paths);
});

// ================= Zone système =================
$('peek').addEventListener('click', () => api.dockSys('peek'));
$('quick').addEventListener('click', () => api.dockSys('quick'));
$('bat').addEventListener('click', () => api.dockSys('quick'));
$('clock').addEventListener('click', () => api.dockSys('notif'));
$('desk').addEventListener('click', () => api.dockSys('desktop'));

function tick() {
  const now = new Date();
  $('clk-time').textContent = now.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  $('clk-date').textContent = now.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' });
  $('net-on').hidden = !navigator.onLine;
  $('net-off').hidden = navigator.onLine;
}
tick();
setInterval(tick, 1000);

if (navigator.getBattery) {
  navigator.getBattery().then((b) => {
    const upd = () => {
      const desktop = b.charging && b.level === 1 && b.chargingTime === 0;
      $('bat').hidden = desktop;
      const pct = Math.round(b.level * 100);
      $('bat-pct').textContent = pct + ' %';
      $('bat-fill').setAttribute('width', String(Math.max(1, 16 * b.level)));
      $('bat').classList.toggle('charging', b.charging);
      $('bat').classList.toggle('low', !b.charging && pct <= 20);
      $('bat').title = `Batterie ${pct} %` + (b.charging ? ' · en charge' : '');
    };
    ['levelchange', 'chargingchange', 'chargingtimechange'].forEach((ev) => b.addEventListener(ev, upd));
    upd();
  }).catch(() => {});
}
