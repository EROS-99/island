// Logique de la pilule : survol, onglets, horloge, musique, paroles
const api = window.islandApi;

// Les erreurs de la page vont dans le journal (clic droit sur l'icône → Ouvrir le journal)
window.addEventListener('error', (e) => api.log && api.log('[page] ' + e.message + ' (' + e.filename + ':' + e.lineno + ')'));
window.addEventListener('unhandledrejection', (e) => api.log && api.log('[page] ' + (e.reason && e.reason.message || e.reason)));
const $ = (id) => document.getElementById(id);
const pill = $('island');

// Paramètres (modifiables dans la fenêtre Paramètres, appliqués en direct)
let S = api.getSettings();

// ================= Survol : ouvrir / fermer =================
let closeTimer = null;

let passBlocked = false;   // la pilule laisse passer les clics (voir « Cliquer derrière la pilule »)
function openIsland() {
  if (passBlocked) return;
  clearTimeout(closeTimer);
  api.setHover(true);
  pill.classList.add('open');
}
const isTyping = () => document.activeElement && document.activeElement.tagName === 'INPUT';

function closeIsland() {
  clearTimeout(closeTimer);
  if (isTyping()) return;   // on ne ferme pas pendant que tu écris
  pill.classList.remove('open');
  $('shelf').classList.remove('drop');
  api.setHover(false);
}

pill.addEventListener('mouseenter', openIsland);
pill.addEventListener('mouseleave', () => { closeTimer = setTimeout(closeIsland, 350); });
api.onForceClose(closeIsland);
api.onPass((st) => {
  passBlocked = st.blocked;
  pill.classList.toggle('ghost', !!st.ghost);
  // Fin de l'attente (ou Alt en mode « toujours ») avec la souris dessus : on ouvre
  if (!st.blocked && st.over && !pill.classList.contains('open')) openIsland();
});

// Informe le processus principal de la taille réelle de la pilule
let lastSize = '';
setInterval(() => {
  const r = pill.getBoundingClientRect();
  const key = Math.round(r.width) + 'x' + Math.round(r.height);
  if (key !== lastSize) { lastSize = key; api.setWidth(r.width, r.height); }
}, 120);

// ================= Onglets =================
// Onglet visible dans la pilule ouverte (pour ne rafraîchir que ce qu'on voit)
const panelShown = (name) => pill.classList.contains('open') && !!document.querySelector(`.panel.active[data-panel="${name}"]`);
function showTab(name) {
  if (name === 'music') lyricIndex = -1;   // recaler les paroles au retour sur l'onglet
  if (name === 'system') setTimeout(() => refreshStats(), 0);
  if (name === 'focus') setTimeout(() => renderFocus(), 0);
  document.querySelectorAll('.tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
  document.querySelectorAll('.panel').forEach((p) => p.classList.toggle('active', p.dataset.panel === name));
}
document.querySelectorAll('.tab').forEach((btn) => btn.addEventListener('click', () => showTab(btn.dataset.tab)));

// ================= Horloge =================
function tickClock() {
  const now = new Date();
  $('clock').textContent = now.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  $('c-date').textContent = now.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric' }).replace('.', '');
}
tickClock();
setInterval(tickClock, 1000);

// ================= Musique =================
let media = null;          // dernier état reçu de Windows
let currentKey = null;     // morceau en cours ("titre|artiste")
let lyrics = null;         // { synced: [{t,text}], plain }
let lyricIndex = -1;

const fmt = (s) => {
  s = Math.max(0, Math.floor(s || 0));
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
};

// Certains lecteurs ne donnent pas la position : on la compte nous-mêmes
const local = { elapsed: 0, last: Date.now() };

function hasTimeline() { return media && media.duration > 0; }

function currentDuration() {
  if (hasTimeline()) return media.duration;
  return (lyrics && lyrics.duration) || 0;
}

// Position actuelle, estimée entre deux mises à jour de Windows
function currentPos() {
  if (!media) return 0;
  if (!hasTimeline()) return local.elapsed;
  let pos = media.position || 0;
  if (media.status === 'Playing' && media.updated) pos += (Date.now() - media.updated) / 1000;
  return Math.min(pos, media.duration);
}

// "SDM - Topic" (YouTube) -> "SDM"
const cleanArtist = (a) => (a || '').replace(/\s*-\s*Topic$/i, '');

let lastMedia = null;
let pausedSince = 0;     // moment où la musique a été mise en pause (0 = en lecture)
let stoppedKey = null, stoppedAt = 0;   // musique arrêtée avec le bouton Stop
function onMedia(m) {
  // Juste après un Stop, ignorer les derniers états « en lecture » encore en route
  if (m && m.active && stoppedKey && m.key === stoppedKey && Date.now() - stoppedAt < 2000) m = { active: false };
  lastMedia = m;
  if (m && m.status === 'Playing') pausedSince = 0;
  else if (!pausedSince) pausedSince = Date.now();
  const show = S['music.enabled'] && m && m.active && (m.status === 'Playing' || m.status === 'Paused') && (m.title || m.artist);
  pill.classList.toggle('music', !!show);
  pill.classList.toggle('playing', !!show && m.status === 'Playing');
  if (!show) { media = null; return; }

  media = m;

  if (m.key !== currentKey) {
    currentKey = m.key;
    local.elapsed = 0;
    local.last = Date.now();
    $('m-title').textContent = m.title || 'Sans titre';
    $('m-artist').textContent = cleanArtist(m.artist);
    $('m-art').removeAttribute('src');
    $('c-art').removeAttribute('src');
    loadLyrics(m);
  }
  if (m.thumb) {
    $('m-art').src = m.thumb;
    $('c-art').src = m.thumb;
  }
}

async function loadLyrics(m) {
  const key = m.key;
  lyrics = null;
  lyricIndex = -1;
  $('m-lines').textContent = '';
  $('m-lines').classList.remove('plain');
  $('m-lines').style.transform = 'translateY(0)';
  $('m-nolyrics').textContent = 'Recherche des paroles…';
  $('m-nolyrics').style.display = '';

  if (!S['music.lyrics']) {
    $('m-nolyrics').textContent = 'Paroles désactivées dans les paramètres';
    return;
  }
  let res = null;
  try { res = await api.getLyrics({ title: m.title, artist: m.artist, duration: m.duration }); } catch { }
  if (key !== currentKey) return; // le morceau a changé entre-temps

  lyrics = res;
  const box = $('m-lines');
  if (res && res.synced && res.synced.length) {
    for (const l of res.synced) {
      const d = document.createElement('div');
      d.textContent = l.text || '♪';
      box.appendChild(d);
    }
    $('m-nolyrics').style.display = 'none';
  } else if (res && res.plain) {
    box.classList.add('plain');
    for (const t of res.plain.split(/\r?\n/).slice(0, 60)) {
      const d = document.createElement('div');
      d.textContent = t || ' ';
      box.appendChild(d);
    }
    $('m-nolyrics').style.display = 'none';
  } else {
    $('m-nolyrics').textContent = res && res.skipped ? 'Mix ou playlist : pas de paroles' : 'Pas de paroles trouvées';
  }
}

// Mise à jour de la barre de progression et de la ligne de paroles
function render() {
  const now = Date.now();
  const dt = Math.min((now - local.last) / 1000, 1);
  local.last = now;
  if (!media) return;
  if (media.status === 'Playing') local.elapsed += dt;

  const pos = currentPos();
  const dur = currentDuration();

  $('m-pos').textContent = fmt(pos);
  $('m-dur').textContent = dur > 0 ? fmt(dur) : '--:--';
  $('m-fill').style.width = dur > 0 ? (pos / dur * 100) + '%' : '0%';

  let compactText = [media.title, cleanArtist(media.artist)].filter(Boolean).join(' — ');

  if (lyrics && lyrics.synced && lyrics.synced.length) {
    const lines = lyrics.synced;
    let i = -1;
    for (let k = 0; k < lines.length; k++) { if (lines[k].t <= pos + 0.25) i = k; else break; }

    if (i !== lyricIndex) {
      lyricIndex = i;
      const els = $('m-lines').children;
      for (let k = 0; k < els.length; k++) els[k].classList.toggle('now', k === i);
      // Centre la ligne en cours dans la zone des paroles
      const target = els[Math.max(i, 0)];
      if (target) {
        const boxH = $('m-lines').parentElement.clientHeight;
        const y = target.offsetTop - boxH / 2 + target.offsetHeight / 2;
        $('m-lines').style.transform = `translateY(${-Math.max(0, y)}px)`;
      }
    }
    if (i >= 0 && lines[i].text && S['music.compactLyrics']) compactText = lines[i].text;
  }
  $('c-line').textContent = compactText;
}
setInterval(render, 200);

// Boutons lecture / pause / suivant / précédent
document.querySelectorAll('.ctl').forEach((b) =>
  b.addEventListener('click', () => {
    api.mediaCmd(b.dataset.cmd);
    if (b.dataset.cmd === 'stop') {
      // On retire tout de suite la musique de la pilule ; Windows confirme juste après
      stoppedKey = media ? media.key : null;
      stoppedAt = Date.now();
      onMedia({ active: false });
      return;
    }
    if (b.dataset.cmd === 'toggle' && media) {
      // Réaction immédiate à l'écran, Windows confirme juste après
      media.position = currentPos();
      media.updated = Date.now();
      media.status = media.status === 'Playing' ? 'Paused' : 'Playing';
      pill.classList.toggle('playing', media.status === 'Playing');
    }
  })
);

api.onMedia(onMedia);

// ================= Étagère à fichiers =================
const hasFiles = (e) => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
const hasText = (e) => e.dataTransfer && [...e.dataTransfer.types].includes('text/plain');

// Empêche Electron d'ouvrir un fichier lâché à côté
document.addEventListener('dragover', (e) => e.preventDefault());
document.addEventListener('drop', (e) => e.preventDefault());

pill.addEventListener('dragenter', (e) => {
  if (!hasFiles(e) && !hasText(e)) return;
  e.preventDefault();
  openIsland();
  showTab('files');
  showFilesView(hasFiles(e) ? 'shelf' : 'clips');
  if (hasFiles(e)) $('shelf').classList.add('drop');
});
pill.addEventListener('dragover', (e) => {
  if (!hasFiles(e) && !hasText(e)) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'copy';
});
pill.addEventListener('dragleave', (e) => {
  if (!pill.contains(e.relatedTarget)) $('shelf').classList.remove('drop');
});
pill.addEventListener('drop', async (e) => {
  e.preventDefault();
  $('shelf').classList.remove('drop');
  const paths = [...e.dataTransfer.files].map((f) => api.pathForFile(f)).filter(Boolean);
  if (paths.length) { renderShelf(await api.shelfAdd(paths)); return; }
  const text = e.dataTransfer.getData('text/plain');
  if (text) api.clipAdd(text);
});

function renderShelf(items) {
  const grid = $('shelf-grid');
  grid.textContent = '';
  $('shelf').classList.toggle('empty', items.length === 0);
  $('f-n-shelf').textContent = items.length;
  $('c-shelf').textContent = items.length ? '📎 ' + items.length : '';
  $('c-shelf').classList.toggle('on', items.length > 0);

  for (const it of items) {
    const el = document.createElement('div');
    el.className = 'item' + (it.missing ? ' missing' : '');
    el.title = it.missing ? it.path + '\n(introuvable)' : it.path + '\nDouble-clic : ouvrir · Clic droit : afficher dans le dossier';
    el.draggable = !it.missing;

    let icon;
    if (it.icon) { icon = document.createElement('img'); icon.src = it.icon; }
    else { icon = document.createElement('div'); icon.className = 'noicon'; }
    const name = document.createElement('span');
    name.textContent = it.name;
    const x = document.createElement('button');
    x.className = 'x';
    x.textContent = '×';
    x.title = "Retirer de l'étagère (le fichier n'est pas supprimé)";

    el.append(icon, name, x);

    // Glisser vers un dossier, un mail, WhatsApp Web…
    el.addEventListener('dragstart', (e) => { e.preventDefault(); api.shelfDrag(it.path); });
    el.addEventListener('dblclick', () => api.shelfOpen(it.path));
    el.addEventListener('contextmenu', (e) => { e.preventDefault(); api.shelfReveal(it.path); });
    x.addEventListener('click', async (e) => { e.stopPropagation(); renderShelf(await api.shelfRemove(it.path)); });

    grid.appendChild(el);
  }
}

// Le bouton « Tout retirer » agit sur la section affichée
$('f-clear').addEventListener('click', async () => {
  if (filesView === 'clips') api.clipClear();
  else renderShelf(await api.shelfClear());
});
api.shelfList().then(renderShelf);
api.onShelfChanged(renderShelf);

// ================= Alerte dans la pilule =================
let alertTimer = null;
let alertTab = null;

function chime(kind) {
  if (!S.sounds) return;
  try {
    const ctx = new AudioContext();
    const notes = kind === 'water' ? [880, 1175] : [660, 880, 1320];
    notes.forEach((f, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine';
      o.frequency.value = f;
      const t = ctx.currentTime + i * 0.16;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.25, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
      o.connect(g).connect(ctx.destination);
      o.start(t);
      o.stop(t + 0.4);
    });
    setTimeout(() => ctx.close(), 1500);
  } catch { }
}

// ================= Mise à jour prête =================
// Bouton vert « Mettre à jour » dans la pilule + une alerte, en plus de l'installation automatique
function updateReady(v) {
  if (!v) return;
  const b = $('upd-btn');
  b.hidden = false;
  b.title = `Installer Island ${v} et relancer (sinon elle s'installe seule au prochain démarrage)`;
  showAlert('⬆', `Island ${v} est prête`, null, 'info', { sub: 'Clique sur la flèche verte ⬆ pour l\'installer', duration: 9000 });
}
$('upd-btn').addEventListener('click', (e) => {
  e.stopPropagation();
  $('upd-btn').classList.add('busy');
  api.appAction('install-update');
  setTimeout(() => $('upd-btn').classList.remove('busy'), 15000);
});
api.onUpdate(updateReady);
api.appInfo().then((i) => { if (i && i.updateReady) updateReady(i.updateReady); }).catch(() => { });

function showAlert(icon, text, tab, kind, opts = {}) {
  // Pilule ouverte : on ne la déforme pas, un petit son suffit
  if (pill.classList.contains('open')) { if (opts.sound !== false) chime(kind); return; }
  const ic = $('a-icon');
  ic.textContent = '';
  if (icon instanceof Node) ic.appendChild(icon); else ic.textContent = icon;
  $('a-text').textContent = text;
  $('a-sub').textContent = opts.sub || '';
  alertTab = tab;
  pill.classList.toggle('notif', !!opts.sub);
  pill.classList.toggle('small-alert', !!opts.small && !opts.sub);
  pill.classList.add('alerting');
  if (opts.sound !== false) chime(kind);
  clearTimeout(alertTimer);
  alertTimer = setTimeout(() => {
    pill.classList.remove('alerting', 'notif', 'small-alert');
    alertTab = null;
  }, opts.duration || 8000);
}

// Si on survole pendant une alerte, on ouvre directement le bon onglet
pill.addEventListener('mouseenter', () => {
  if (passBlocked) return;
  if (alertTab) {
    showTab(alertTab);
    // Notification : la plus récente brille un instant (un clic dessus ouvre l'appli)
    if (alertTab === 'notifs') {
      const first = document.querySelector('#n-list li');
      if (first) { first.classList.add('fresh'); setTimeout(() => first.classList.remove('fresh'), 3000); }
    }
    alertTab = null;
    clearTimeout(alertTimer);
    pill.classList.remove('alerting', 'notif');
  }
});

// ================= Stockage local =================
const today = () => new Date().toISOString().slice(0, 10);
const load = (k, def) => { try { return { ...def, ...JSON.parse(localStorage.getItem(k)) }; } catch { return def; } };
const store = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { } };

// ================= Minuteur de concentration =================
const RING = 2 * Math.PI * 44;
const prefs = { get work() { return S['focus.work']; }, get brk() { return S['focus.brk']; } };
let stats = load('focus.stats', { date: today(), n: 0 });

const focus = {
  phase: 'work',          // 'work' ou 'break'
  running: false,
  endAt: 0,
  remaining: prefs.work * 60 * 1000,
  total: prefs.work * 60 * 1000
};

const phaseMs = (ph) => (ph === 'work' ? prefs.work : prefs.brk) * 60 * 1000;
const mmss = (ms) => {
  const t = Math.max(0, Math.ceil(ms / 1000));
  return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0');
};

function setPhase(ph) {
  focus.phase = ph;
  focus.total = phaseMs(ph);
  focus.remaining = focus.total;
  focus.endAt = Date.now() + focus.remaining;
}

function startPause() {
  if (focus.running) {
    focus.remaining = focus.endAt - Date.now();
    focus.running = false;
  } else {
    focus.endAt = Date.now() + focus.remaining;
    focus.running = true;
  }
  renderFocus();
}

function resetFocus() {
  focus.running = false;
  setPhase('work');
  renderFocus();
}

function finishPhase(skipped) {
  if (focus.phase === 'work') {
    if (!skipped) {
      if (stats.date !== today()) stats = { date: today(), n: 0 };
      stats.n++;
      store('focus.stats', stats);
      showAlert('☕', `Session terminée ! Pause de ${prefs.brk} min`, 'focus', 'focus');
    }
    setPhase('break');
    focus.running = S['focus.autoBreak'];   // la pause démarre toute seule (réglable)
  } else {
    if (!skipped) showAlert('🍅', 'Pause finie, on s\'y remet ?', 'focus', 'focus');
    setPhase('work');
    focus.running = false;       // on attend que tu relances
  }
  renderFocus();
}

function renderFocus() {
  if (focus.running) focus.remaining = focus.endAt - Date.now();
  if (focus.running && focus.remaining <= 0) return finishPhase(false);

  const isBreak = focus.phase === 'break';
  $('f-time').textContent = mmss(focus.remaining);
  $('f-phase').textContent = isBreak ? 'Pause' : 'Concentration';
  $('f-start').textContent = focus.running ? 'Pause' : (focus.remaining < focus.total ? 'Reprendre' : 'Démarrer');
  document.querySelector('.ring').classList.toggle('break', isBreak);
  $('ring-fill').style.strokeDashoffset = RING * (1 - focus.remaining / focus.total);

  if (stats.date !== today()) stats = { date: today(), n: 0 };
  $('f-count').textContent = stats.n === 0 ? 'Aucune session aujourd\'hui'
    : `🍅 ${stats.n} session${stats.n > 1 ? 's' : ''} aujourd'hui`;

  const idle = !focus.running && focus.phase === 'work' && focus.remaining === focus.total;
  document.querySelectorAll('.preset').forEach((b) => {
    b.classList.toggle('active', b.dataset.p === `${prefs.work},${prefs.brk}`);
    b.disabled = !idle;
  });

  // Affichage dans la pilule fermée
  const show = focus.running || !idle;
  const label = (isBreak ? '☕ ' : '⏱ ') + mmss(focus.remaining);
  for (const id of ['c-timer', 'c-mtimer']) {
    $(id).textContent = show ? label : '';
    $(id).classList.toggle('on', show);
    $(id).classList.toggle('break', isBreak);
  }
}

// Partage l'état du minuteur (îlot à côté du dock), au plus une fois par seconde
let lastTimerSig = '';
function shareTimer() {
  const idle = !focus.running && focus.phase === 'work' && focus.remaining === focus.total;
  const st = {
    visible: !idle, running: focus.running, phase: focus.phase,
    remaining: Math.max(0, Math.round(focus.remaining / 1000)), total: Math.round(focus.total / 1000)
  };
  const sig = JSON.stringify(st);
  if (sig !== lastTimerSig) { lastTimerSig = sig; api.timerState(st); }
}
setInterval(shareTimer, 500);
api.onTimerCmd((cmd) => { if (cmd === 'toggle') startPause(); else if (cmd === 'reset') resetFocus(); });

$('f-start').addEventListener('click', startPause);
$('f-reset').addEventListener('click', resetFocus);
$('f-skip').addEventListener('click', () => finishPhase(true));
document.querySelectorAll('.preset').forEach((b) => b.addEventListener('click', () => {
  const [w, br] = b.dataset.p.split(',').map(Number);
  api.setSetting('focus.work', w);
  api.setSetting('focus.brk', br);   // resetFocus() est appelé au retour du réglage
}));
setInterval(() => { if (focus.running || panelShown('focus')) renderFocus(); }, 250);
renderFocus();

// ================= Rappels d'eau =================
let water = load('water', { date: today(), n: 0 });   // seulement le compteur du jour
const W = { get on() { return S['water.on']; }, get goal() { return S['water.goal']; }, get every() { return S['water.every']; } };
let waterNext = Date.now() + W.every * 60 * 1000;
const isNight = () => { const h = new Date().getHours(); return h >= 22 || h < 7; };

function renderWater() {
  if (water.date !== today()) { water.date = today(); water.n = 0; store('water', water); }
  $('w-count').textContent = `${water.n} / ${W.goal}`;
  const g = $('w-glasses');
  g.style.gridTemplateColumns = `repeat(${Math.min(W.goal, 12)}, 1fr)`;
  if (g.children.length !== W.goal) {
    g.textContent = '';
    for (let i = 0; i < W.goal; i++) g.appendChild(document.createElement('i'));
  }
  [...g.children].forEach((el, i) => el.classList.toggle('full', i < water.n));
  $('w-on').checked = W.on;
  if (![...$('w-int').options].some((o) => o.value === String(W.every))) {
    $('w-int').add(new Option(W.every + ' min', String(W.every)));
  }
  $('w-int').value = String(W.every);
}

$('w-add').addEventListener('click', () => {
  water.n++;
  store('water', water);
  waterNext = Date.now() + W.every * 60 * 1000;   // on repart pour un intervalle complet
  renderWater();
});
$('w-on').addEventListener('change', (e) => api.setSetting('water.on', e.target.checked));
$('w-int').addEventListener('change', (e) => api.setSetting('water.every', Number(e.target.value)));

setInterval(() => {
  renderWater();
  if (W.on && Date.now() >= waterNext) {
    waterNext = Date.now() + W.every * 60 * 1000;
    const quiet = S['water.night'] && isNight();
    if (water.n < W.goal && !quiet) showAlert('💧', `Bois un verre d'eau (${water.n}/${W.goal})`, 'focus', 'water');
  }
}, 5000);
renderWater();

// ================= Tâches du jour =================
let todos = load('todos', { date: today(), items: [] });

// Nouveau jour : on enlève ce qui est fait, on reporte le reste
function rollover() {
  if (todos.date === today()) return;
  todos.items = S['todo.carry'] ? todos.items.filter((t) => !t.done).map((t) => ({ ...t, carried: true })) : [];
  todos.date = today();
  store('todos', todos);
}

function renderTodos() {
  rollover();
  const list = $('t-list');
  list.textContent = '';
  // Les tâches importantes d'abord, les faites à la fin
  const sorted = [...todos.items].sort((a, b) => (a.done - b.done) || (b.important - a.important));
  for (const t of sorted) {
    const li = document.createElement('li');
    li.className = (t.done ? 'done ' : '') + (t.important ? 'important' : '');
    const check = document.createElement('span');
    check.className = 't-check';
    check.textContent = t.done ? '✓' : '';
    const text = document.createElement('span');
    text.className = 't-text';
    text.textContent = t.text;
    text.title = t.text;
    li.append(check, text);
    if (t.carried && !t.done) {
      const tag = document.createElement('span');
      tag.className = 't-tag';
      tag.textContent = 'reportée';
      li.append(tag);
    }
    const del = document.createElement('button');
    del.className = 't-del';
    del.textContent = '×';
    del.title = 'Supprimer';
    li.append(del);

    check.addEventListener('click', () => { t.done = !t.done; saveTodos(); });
    text.addEventListener('dblclick', () => { t.done = !t.done; saveTodos(); });
    del.addEventListener('click', () => { todos.items = todos.items.filter((x) => x !== t); saveTodos(); });
    list.appendChild(li);
  }
  const done = todos.items.filter((t) => t.done).length;
  const total = todos.items.length;
  document.querySelector('.todo').classList.toggle('empty', total === 0);
  $('t-stat').textContent = `${done} / ${total}`;
  $('t-fill').style.width = total ? (done / total * 100) + '%' : '0%';
}

function saveTodos() {
  store('todos', todos);
  renderTodos();
}

function addTodo() {
  let text = $('t-input').value.trim();
  if (!text) return;
  const important = text.startsWith('!');
  if (important) text = text.replace(/^!+\s*/, '');
  if (!text) return;
  todos.items.push({ id: Date.now(), text, done: false, important });
  $('t-input').value = '';
  saveTodos();
}

// La touche Entrée est gérée directement (plus fiable que l'envoi du formulaire)
$('t-form').addEventListener('submit', (e) => { e.preventDefault(); addTodo(); });
$('t-add').addEventListener('mousedown', (e) => e.preventDefault()); // garde le curseur dans le champ
$('t-add').addEventListener('click', addTodo);
$('t-input').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.keyCode === 13) { e.preventDefault(); addTodo(); }
  else if (e.key === 'Escape') $('t-input').blur();
});
// En quittant le champ, on referme si la souris n'est plus sur la pilule
$('t-input').addEventListener('blur', () => {
  setTimeout(() => { if (!pill.matches(':hover')) closeIsland(); }, 150);
});
$('t-clear').addEventListener('click', () => { todos.items = todos.items.filter((t) => !t.done); saveTodos(); });

setInterval(() => { if (todos.date !== today()) renderTodos(); }, 60000);
renderTodos();

// ================= Système =================
const pct = (a, b) => (b > 0 ? Math.round(a / b * 100) : 0);
const gb = (n) => (n / 1024 ** 3).toFixed(n >= 100 * 1024 ** 3 ? 0 : 1) + ' Go';

function setBar(id, value, text, invert) {
  const el = $(id);
  el.style.width = Math.max(0, Math.min(100, value)) + '%';
  // invert : pour la batterie, c'est un niveau BAS qui est inquiétant
  const level = invert ? 100 - value : value;
  el.className = level >= 90 ? 'crit' : level >= 75 ? 'warn' : (invert ? 'ok' : '');
  $(id + '-v').textContent = text;
}

async function refreshStats() {
  try {
    const s = await api.sysStats();
    setBar('st-cpu', s.cpu, s.cpu + '%');
    const ramP = pct(s.ram.used, s.ram.total);
    setBar('st-ram', ramP, ramP + '%');
    if (s.disk) {
      const dP = pct(s.disk.used, s.disk.total);
      setBar('st-disk', dP, dP + '%');
    }
    const h = Math.floor(s.uptime / 3600);
    const m = Math.floor((s.uptime % 3600) / 60);
    $('st-extra').textContent = `${gb(s.ram.used)} / ${gb(s.ram.total)} · ⏻ ${h} h ${String(m).padStart(2, '0')}`;
    $('st-extra').title = 'RAM utilisée / totale · PC allumé depuis';
  } catch { }
}
setInterval(() => { if (panelShown('system')) refreshStats(); }, 2000);
refreshStats();

// ---------- Batterie ----------
let batteryWarned = 100;
let lastCharging = null;
function renderBattery(b) {
  const level = Math.round(b.level * 100);
  const desktop = b.charging && b.level === 1 && b.chargingTime === 0 && b.dischargingTime === Infinity;
  // Point de la pilule : vert si branché, gris sur batterie
  document.querySelector('.dot').classList.toggle('battery', !desktop && !b.charging);
  document.querySelector('.dot').title = desktop || b.charging ? 'Branché sur secteur' : 'Sur batterie';
  if (desktop) { setBar('st-bat', 100, 'Sect.', true); return; }
  // Chargeur branché ou débranché
  if (lastCharging !== null && b.charging !== lastCharging && S['activity.power']) {
    if (b.charging) showAlert('⚡', 'En charge', 'system', 'water', { sub: `Batterie ${level} %`, duration: 3500 });
    else showAlert('🔋', 'Sur batterie', 'system', 'water', { sub: `${level} % restants`, duration: 3500, sound: false });
  }
  lastCharging = b.charging;
  setBar('st-bat', level, level + '%' + (b.charging ? '⚡' : ''), true);

  // Alerte batterie faible (une fois à 20 %, une fois à 10 %)
  if (b.charging) { batteryWarned = 100; return; }
  for (const seuil of [10, 20]) {
    if (level <= seuil && batteryWarned > seuil) {
      batteryWarned = seuil;
      showAlert('🪫', `Batterie faible : ${level} %, branche le chargeur`, 'system', 'focus');
      break;
    }
  }
}
if (navigator.getBattery) {
  navigator.getBattery().then((b) => {
    const upd = () => renderBattery(b);
    ['levelchange', 'chargingchange', 'chargingtimechange', 'dischargingtimechange'].forEach((ev) => b.addEventListener(ev, upd));
    upd();
  }).catch(() => {});
}

// ---------- Météo ----------
const WX = [
  [[0], 'Ciel dégagé', '☀️', '🌙'],
  [[1], 'Plutôt dégagé', '🌤️', '🌙'],
  [[2], 'Partiellement nuageux', '⛅', '☁️'],
  [[3], 'Couvert', '☁️', '☁️'],
  [[45, 48], 'Brouillard', '🌫️', '🌫️'],
  [[51, 53, 55, 56, 57], 'Bruine', '🌦️', '🌧️'],
  [[61, 63, 65, 66, 67], 'Pluie', '🌧️', '🌧️'],
  [[71, 73, 75, 77, 85, 86], 'Neige', '❄️', '❄️'],
  [[80, 81, 82], 'Averses', '🌦️', '🌧️'],
  [[95, 96, 99], 'Orage', '⛈️', '⛈️']
];
const wxInfo = (code, day = true) => {
  const w = WX.find((x) => x[0].includes(code)) || [[], 'Météo', '🌡️', '🌡️'];
  return { label: w[1], icon: day ? w[2] : w[3] };
};

let lastWeather = null;
async function refreshWeather() {
  const w = await api.weather().catch(() => null);
  if (!w || w.error) {
    $('wx-desc').textContent = 'Météo indisponible';
    return;
  }
  const now = wxInfo(w.code, w.day);
  $('wx-icon').textContent = now.icon;
  $('wx-temp').textContent = Math.round(w.temp) + '°';
  $('wx-desc').textContent = now.label;
  $('wx-desc').title = w.place;
  $('wx-meta').textContent = `${w.place} · ressenti ${Math.round(w.feels)}°\n💧 ${w.humidity}%   💨 ${Math.round(w.wind)} km/h`;
  $('c-temp').textContent = now.icon + ' ' + Math.round(w.temp) + '°';
  lastWeather = { code: w.code, day: w.day };
  if (idleOn && window.IslandIdle) window.IslandIdle.update({ weather: lastWeather });

  const box = $('wx-days');
  box.textContent = '';
  w.days.slice(1, 4).forEach((d) => {
    const row = document.createElement('div');
    row.className = 'wx-day';
    const name = new Date(d.date + 'T12:00').toLocaleDateString('fr-FR', { weekday: 'short' }).replace('.', '');
    const b = document.createElement('b');
    b.textContent = name;
    const v = document.createElement('span');
    v.textContent = `${wxInfo(d.code).icon} ${Math.round(d.max)}° / ${Math.round(d.min)}°`;
    row.append(b, v);
    box.appendChild(row);
  });
}
setInterval(refreshWeather, 15 * 60 * 1000);
refreshWeather();

// ---------- Calendrier ----------
function renderCalendar() {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  $('cal-title').textContent = now.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
  const grid = $('cal-grid');
  grid.textContent = '';
  for (const d of ['L', 'M', 'M', 'J', 'V', 'S', 'D']) {
    const h = document.createElement('span');
    h.className = 'h';
    h.textContent = d;
    grid.appendChild(h);
  }
  const first = new Date(y, m, 1);
  const offset = (first.getDay() + 6) % 7;            // lundi = 0
  const start = new Date(y, m, 1 - offset);
  const weeks = Math.ceil((offset + new Date(y, m + 1, 0).getDate()) / 7);
  for (let i = 0; i < weeks * 7; i++) {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    const c = document.createElement('span');
    c.textContent = d.getDate();
    if (d.getMonth() !== m) c.className = 'out';
    else if (d.toDateString() === now.toDateString()) c.className = 'today';
    else if (i % 7 >= 5) c.className = 'we';
    grid.appendChild(c);
  }
}
renderCalendar();
setInterval(renderCalendar, 60 * 1000);

// ================= Notifications Windows =================
const nPrefs = load('notif.prefs', { cleared: 0 });   // seulement le repère "Effacer"
let notifList = [];
let unread = 0;

// Pastille de couleur avec l'initiale de l'appli (ou la photo de l'expéditeur)
const APP_COLORS = { WhatsApp: '#25d366', Brave: '#fb542b', Chrome: '#4285f4', Edge: '#0c8ce9', Outlook: '#0078d4',
  Teams: '#5b5fc7', Telegram: '#2aabee', Discord: '#5865f2', Spotify: '#1db954', Gmail: '#ea4335' };
function appIcon(n, small) {
  const el = document.createElement('span');
  el.className = 'app-ico' + (small ? ' sm' : '');
  if (n.image) {
    const img = document.createElement('img');
    img.src = n.image;
    el.appendChild(img);
  } else {
    let h = 0;
    for (const ch of n.app) h = (h * 31 + ch.charCodeAt(0)) % 360;
    el.style.background = APP_COLORS[n.app] || `hsl(${h} 55% 45%)`;
    el.textContent = n.app.charAt(0).toUpperCase();
  }
  return el;
}

function timeAgo(t) {
  const d = (Date.now() - t) / 1000;
  if (d < 60) return "à l'instant";
  if (d < 3600) return `il y a ${Math.floor(d / 60)} min`;
  const dt = new Date(t);
  return dt.toDateString() === new Date().toDateString()
    ? dt.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
    : dt.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
}

function renderNotifs() {
  const list = $('n-list');
  list.textContent = '';
  const items = notifList.filter((n) => n.id > nPrefs.cleared);
  for (const n of items) {
    const li = document.createElement('li');
    const txt = document.createElement('div');
    txt.className = 'n-txt';
    const top = document.createElement('div');
    top.className = 'n-top';
    const a = document.createElement('span');
    a.textContent = n.app;
    const t = document.createElement('span');
    t.textContent = timeAgo(n.time);
    top.append(a, t);
    const title = document.createElement('div');
    title.className = 'n-title';
    title.textContent = n.title;
    const body = document.createElement('div');
    body.className = 'n-body';
    body.textContent = n.body;
    li.title = [n.title, n.body].filter(Boolean).join('\n') + '\n\nClic : ouvrir ' + (n.app || 'l\'appli');
    txt.append(top, title, body);
    li.append(appIcon(n, true), txt);
    li.classList.add('clickable');
    li.addEventListener('click', () => { api.notifOpen(n.id); closeIsland && closeIsland(); });
    list.appendChild(li);
  }
  document.querySelector('.notifs').classList.toggle('empty', items.length === 0);
  $('n-badge').textContent = unread > 9 ? '9+' : String(unread);
  $('n-badge').classList.toggle('on', unread > 0);
}

api.onNotif((n) => {
  notifList.unshift(n);
  notifList = notifList.slice(0, 50);
  unread++;
  renderNotifs();
  const focusing = focus.running && focus.phase === 'work';
  const muted = (S['notif.muted'] || []).includes(n.app);
  if (S['notif.show'] && !muted && !(S['notif.focusMute'] && focusing) && !pill.classList.contains('open')) {
    showAlert(appIcon(n), n.title || n.app, 'notifs', 'notif',
      { sub: n.body || n.app, sound: false, duration: S['notif.duration'] * 1000 });
  }
});

// Ouvrir l'onglet efface le compteur
document.querySelector('.tab[data-tab="notifs"]').addEventListener('click', () => { unread = 0; renderNotifs(); });

$('n-show').addEventListener('change', (e) => api.setSetting('notif.show', e.target.checked));
$('n-focus').addEventListener('change', (e) => api.setSetting('notif.focusMute', e.target.checked));
$('n-clear').addEventListener('click', () => {
  nPrefs.cleared = notifList.reduce((m, n) => Math.max(m, n.id), nPrefs.cleared);
  store('notif.prefs', nPrefs);
  unread = 0;
  renderNotifs();
});

api.notifList().then((l) => { notifList = l || []; renderNotifs(); }).catch(() => {});
// La liste du démarrage peut arriver un peu après : on la redemande une fois
setTimeout(() => api.notifList().then((l) => { if (l && l.length && !notifList.length) { notifList = l; renderNotifs(); } }), 3000);
setInterval(renderNotifs, 60000);

// ================= Mise à jour prête =================
// (mise à jour prête : voir updateReady plus haut)

// ================= Clic droit : menu (Quitter, journal, démarrage…) =================
pill.addEventListener('contextmenu', (e) => {
  // Les fichiers de l'étagère et les champs de texte gardent leur propre clic droit
  if (e.target.closest('.item, input')) return;
  e.preventDefault();
  api.showMenu();
});

// ================= Application des paramètres =================
const TABS = ['music', 'files', 'focus', 'todo', 'system', 'notifs'];

function applySettings(all, key) {
  S = all;
  const c = pill.classList;

  // Pilule fermée : heure, date, température
  c.toggle('no-clock', !S.showClock);
  c.toggle('withdate', S.showDate);
  c.toggle('no-temp', !S.showTemp);

  // Onglets visibles (au moins un)
  let visible = TABS.filter((t) => S['pages.' + t]);
  if (!visible.length) visible = ['music'];
  for (const t of TABS) document.querySelector(`.tab[data-tab="${t}"]`).hidden = !visible.includes(t);
  const active = document.querySelector('.tab.active');
  if (!active || active.hidden) showTab(visible[0]);

  // Interrupteurs présents dans la pilule
  $('n-show').checked = S['notif.show'];
  $('n-focus').checked = S['notif.focusMute'];
  renderWater();

  if (key === 'music.enabled') onMedia(lastMedia);
  if (key === 'music.lyrics' && lastMedia && currentKey) { currentKey = null; onMedia(lastMedia); }
  if ((key === 'focus.work' || key === 'focus.brk') && !focus.running) resetFocus();
  if (key === 'water.every' || key === 'water.on') waterNext = Date.now() + W.every * 60 * 1000;
  if (key === 'weather.place') { $('wx-desc').textContent = 'Météo…'; setTimeout(refreshWeather, 300); }
  if (key === 'todo.carry') renderTodos();
}
api.onSettings(applySettings);
applySettings(S);

// Pilule minimale : toute petite quand rien ne se passe
setInterval(() => {
  const busy = (typeof musicActive === 'function' ? musicActive() : pill.classList.contains('music'))
    || pill.classList.contains('alerting') || $('c-timer').classList.contains('on');
  pill.classList.toggle('mini', !!S.minimal && !busy && !pill.classList.contains('open'));
}, 250);

// Bouton ⚙ : ouvre les paramètres
$('open-settings').addEventListener('click', () => { closeIsland(); api.openSettings(); });
// Éteindre Island : 1er clic = « Éteindre ? », 2e clic dans les 3 s = tout s'arrête (la barre Windows revient)
let pwrTimer = null;
$('power-off').addEventListener('click', (e) => {
  e.stopPropagation();
  const b = $('power-off');
  if (b.classList.contains('armed')) { clearTimeout(pwrTimer); api.appAction('quit'); return; }
  b.classList.add('armed');
  b.parentElement.classList.add('pwr-armed');
  pwrTimer = setTimeout(() => { b.classList.remove('armed'); b.parentElement.classList.remove('pwr-armed'); }, 3000);
});

// ================= Reprise des anciens réglages (versions ≤ 0.8) =================
if (!S.migrated) {
  try {
    const old = (k) => JSON.parse(localStorage.getItem(k) || 'null');
    const fp = old('focus.prefs');
    if (fp) { api.setSetting('focus.work', fp.work); api.setSetting('focus.brk', fp.brk); }
    const w = old('water');
    if (w) {
      if (typeof w.on === 'boolean') api.setSetting('water.on', w.on);
      if (w.every) api.setSetting('water.every', w.every);
      if (w.goal) api.setSetting('water.goal', w.goal);
    }
    const np = old('notif.prefs');
    if (np) {
      if (typeof np.show === 'boolean') api.setSetting('notif.show', np.show);
      if (typeof np.focusMute === 'boolean') api.setSetting('notif.focusMute', np.focusMute);
    }
  } catch { }
  api.setSetting('migrated', true);
}

// ================= Onglet Fichiers : fichiers / textes copiés =================
let filesView = 'shelf';
function showFilesView(v) {
  filesView = v;
  document.querySelectorAll('.f-switch button').forEach((b) => b.classList.toggle('on', b.dataset.view === v));
  $('shelf').hidden = v !== 'shelf';
  $('clips').hidden = v !== 'clips';
}
document.querySelectorAll('.f-switch button').forEach((b) => b.addEventListener('click', () => showFilesView(b.dataset.view)));

function clipAge(t) {
  const d = (Date.now() - t) / 1000;
  if (d < 60) return "à l'instant";
  if (d < 3600) return Math.floor(d / 60) + ' min';
  if (d < 86400) return Math.floor(d / 3600) + ' h';
  return new Date(t).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
}

let clipItems = [];
function renderClips(list) {
  if (list) clipItems = list;
  const ul = $('clip-list');
  ul.textContent = '';
  $('clips').classList.toggle('empty', !clipItems.length);
  $('f-n-clips').textContent = clipItems.length;
  for (const c of clipItems) {
    const li = document.createElement('li');
    li.title = c.text.length > 600 ? c.text.slice(0, 600) + '…' : c.text;
    const txt = document.createElement('span');
    txt.className = 'clip-txt';
    txt.textContent = c.text.replace(/\s+/g, ' ').trim();
    const time = document.createElement('span');
    time.className = 'clip-time';
    time.textContent = clipAge(c.time);
    const x = document.createElement('button');
    x.className = 'clip-x';
    x.textContent = '×';
    x.title = 'Retirer';
    li.append(txt, time, x);
    li.addEventListener('click', async () => {
      if (await api.clipCopy(c.id)) {
        li.classList.add('copied');
        time.textContent = 'Copié ✓';
      }
    });
    x.addEventListener('click', (e) => { e.stopPropagation(); api.clipRemove(c.id); });
    ul.appendChild(li);
  }
}
api.clipList().then(renderClips);
api.onClips(renderClips);
setInterval(() => { if (filesView === 'clips' && pill.classList.contains('open')) return; renderClips(); }, 60000);

// ================= Activités en direct =================
const fmtSize = (n) => n >= 1e9 ? (n / 1e9).toFixed(1) + ' Go' : n >= 1e6 ? (n / 1e6).toFixed(1) + ' Mo' : Math.max(1, Math.round(n / 1e3)) + ' Ko';
let activityTimer = null;

function showActivity(icon, text, sub) {
  $('act-icon').textContent = icon;
  $('act-text').textContent = text;
  $('act-sub').textContent = sub;
  pill.classList.add('activity');
  clearTimeout(activityTimer);
  // Sécurité : si plus aucune nouvelle pendant 8 s, on range l'activité
  activityTimer = setTimeout(hideActivity, 8000);
}
function hideActivity() {
  clearTimeout(activityTimer);
  pill.classList.remove('activity');
}

const DEVICE = {
  audio: ['🎧', 'Audio'], disk: ['💾', 'Clé USB / disque'], phone: ['📱', 'Téléphone'], mouse: ['🖱️', 'Souris'],
  keyboard: ['⌨️', 'Clavier'], camera: ['📷', 'Caméra'], bluetooth: ['🔵', 'Bluetooth'], monitor: ['🖥️', 'Écran'],
  usb: ['🔌', 'Appareil USB']
};

// ================= Petit rond à côté de la pilule =================
// Quand la musique occupe la pilule, les petites infos passent dans ce rond au lieu de la remplacer.
const BUBBLE_IC = {
  down: '<svg viewBox="0 0 24 24"><path d="M12 4v12M6 11l6 6 6-6"/></svg>',
  check: '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7"/></svg>',
  inbox: '<svg viewBox="0 0 24 24"><path d="M3 13h5l1.5 3h5L16 13h5"/><path d="M5.5 5h13L21 13v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-5z"/></svg>',
  clip: '<svg viewBox="0 0 24 24"><rect x="6" y="4" width="12" height="17" rx="2"/><path d="M9 4V3h6v1M9 10h6M9 14h4"/></svg>',
  folder: '<svg viewBox="0 0 24 24"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>',
  caps: '<svg viewBox="0 0 24 24"><path d="M12 4l7 8h-4v7H9v-7H5z"/></svg>',
  capsOff: '<svg viewBox="0 0 24 24"><path d="M12 20l7-8h-4V5H9v7H5z"/></svg>',
  warn: '<svg viewBox="0 0 24 24"><path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17v.5"/></svg>'
};
const bubbleEl = $('bubble');
let bubbleTimer = null, bubbleRaf = null, bubbleKind = null;
const musicOn = () => pill.classList.contains('music');
function placeBubble() {
  const r = pill.getBoundingClientRect();
  const gap = 6, size = 34;
  let left = r.right + gap;
  if (left + size > innerWidth - 2) left = r.left - gap - size;   // pilule collée à droite : rond à gauche
  bubbleEl.style.left = Math.round(left) + 'px';
  if (bubbleEl.classList.contains('on')) bubbleRaf = requestAnimationFrame(placeBubble);
}
// kind : 'progress' (pct ou null = en cours) | 'b-done' | 'received' | 'copy' | 'caps' | 'error'
function bubble(kind, opts = {}) {
  clearTimeout(bubbleTimer);
  const ic = $('b-ic');
  const cls = ['bubble', 'on'];
  let icon = '', life = 0;
  if (kind === 'progress') {
    cls.push('b-ring-on');
    icon = opts.folder ? BUBBLE_IC.folder : BUBBLE_IC.down;
    if (opts.pct == null) cls.push('b-spin');
    else $('b-fg').style.strokeDashoffset = String(94.25 * (1 - Math.max(0, Math.min(100, opts.pct)) / 100));
    life = 9000;   // sécurité si plus aucune nouvelle
  } else if (kind === 'done') {
    cls.push('b-ring-on', 'b-done', 'b-pop'); icon = BUBBLE_IC.check; life = 1800;
    $('b-fg').style.strokeDashoffset = '0';
  } else if (kind === 'received') { cls.push('b-bounce'); icon = BUBBLE_IC.inbox; life = 3200; }
  else if (kind === 'copy') { cls.push('b-pop'); icon = BUBBLE_IC.clip; life = 1600; }
  else if (kind === 'caps') { cls.push('b-pop'); icon = opts.on ? BUBBLE_IC.caps : BUBBLE_IC.capsOff; life = 1500; }
  else if (kind === 'error') { cls.push('b-pop'); icon = BUBBLE_IC.warn; life = 2500; }
  // Même animation relancée si le même type revient
  if (bubbleKind !== kind || kind !== 'progress') { bubbleEl.className = 'bubble'; void bubbleEl.offsetWidth; }
  bubbleEl.className = cls.join(' ');
  if (ic.innerHTML !== icon) ic.innerHTML = icon;
  bubbleKind = kind;
  bubbleEl.title = opts.title || '';
  cancelAnimationFrame(bubbleRaf);
  placeBubble();
  bubbleTimer = setTimeout(hideBubble, life);
}
function hideBubble() {
  clearTimeout(bubbleTimer);
  bubbleEl.classList.remove('on');
  bubbleKind = null;
  setTimeout(() => cancelAnimationFrame(bubbleRaf), 300);
}

api.onActivity((ev) => {
  // Verr. Maj : bref, puis retour à l'état normal
  if (ev.source === 'keys' && ev.type === 'caps') {
    if (!S['activity.capslock']) return;
    if (musicOn()) { bubble('caps', { on: ev.on }); return; }
    showAlert(ev.on ? '🔠' : '🔡', ev.on ? 'Majuscules activées' : 'Majuscules désactivées', null, 'water',
      { duration: 1500, sound: false, small: true });
    return;
  }
  // Copie : on dit QUOI a été copié (texte, image…), jamais le contenu
  if (ev.source === 'clipboard' && ev.type === 'copied') {
    if (!S['activity.copy']) return;
    if (musicOn()) { bubble('copy'); return; }
    const what = { text: 'Texte copié', image: 'Image copiée', files: 'Fichier copié' }[ev.kind] || 'Copié';
    showAlert('📋', what, ev.kind === 'text' ? 'files' : null, 'water', { duration: 1500, sound: false, small: true });
    return;
  }

  // Copies de Fichiers Island
  if (ev.source === 'fxcopy') {
    if (!S['activity.downloads']) return;
    const big = ev.total > 5e6 || (ev.kind !== 'copy' && ev.kind !== 'move');
    if (musicOn() || bubbleKind === 'progress') {
      if (!big) return;
      if (ev.state === 'run') bubble('progress', { pct: ev.total > 1 ? ev.pct : null, folder: true });
      else bubble(ev.state === 'done' ? 'done' : 'error');
      return;
    }
    if (ev.state === 'run') {
      if (big) showActivity('📁', `${ev.label}${ev.name ? ' · ' + ev.name : ''}`, ev.total > 1 ? `${ev.pct} %${ev.speed > 1e5 ? ' · ' + fmtSize(ev.speed) + '/s' : ''}` : '…');
    } else {
      hideActivity();
      if (ev.total > 5e6 || ev.kind === 'zip' || ev.kind === 'unzip') showAlert(ev.state === 'done' ? '✅' : '⚠️', ev.state === 'done' ? `${ev.label} terminée` : `${ev.label} : problème`, null, 'water', { duration: 2500, sound: false, small: true });
    }
    return;
  }

  if (ev.source === 'download') {
    if (ev.type === 'progress' && S['activity.downloads'] && musicOn()) {
      hideActivity();
      bubble('progress', { pct: null });   // le navigateur ne dit pas la taille totale : anneau qui tourne
    } else if (ev.type === 'progress' && S['activity.downloads']) {
      if (bubbleKind === 'progress') hideBubble();
      const more = ev.count > 1 ? ` · +${ev.count - 1}` : '';
      const speed = ev.speed > 1000 ? ` · ${fmtSize(ev.speed)}/s` : '';
      showActivity('⬇️', ev.name, `${fmtSize(ev.size)}${speed}${more}`);
    } else if (ev.type === 'idle') {
      hideActivity();
      if (bubbleKind === 'progress') hideBubble();
    } else if (ev.type === 'done') {
      const isDl = ev.kind === 'download';
      if ((isDl && !S['activity.downloads']) || (!isDl && !S['activity.received'])) return;
      hideActivity();
      if (musicOn() || bubbleKind === 'progress') { bubble(isDl ? 'done' : 'received'); return; }
      showAlert(isDl ? '✅' : '📥', isDl ? 'Téléchargement terminé' : 'Fichier reçu', 'files', 'water',
        { sub: `${ev.name} · ${fmtSize(ev.size)}`, duration: 5000 });
    }
    return;
  }

  if (ev.source === 'device') {
    if (ev.type === 'device' && S['activity.devices']) {
      const [icon, label] = DEVICE[ev.kind] || DEVICE.usb;
      const on = ev.action === 'added';
      const what = ev.kind === 'audio' || ev.kind === 'bluetooth'
        ? (on ? 'Connecté' : 'Déconnecté')
        : (on ? 'Branché' : 'Débranché');
      showAlert(icon, ev.name || label, null, 'water', { sub: `${label} · ${what}`, duration: 3500, sound: false });
    } else if (ev.type === 'network' && S['activity.network']) {
      const wifi = ev.net === 'wifi';
      if (ev.action === 'connected') {
        showAlert(wifi ? '📶' : '🌐', `Connecté à ${ev.name}`, null, 'water',
          { sub: wifi ? 'Wi-Fi' : 'Ethernet (câble)', duration: 3500, sound: false });
      } else {
        showAlert(wifi ? '📶' : '🌐', wifi ? 'Wi-Fi déconnecté' : 'Câble réseau débranché', null, 'water',
          { sub: ev.name, duration: 3500, sound: false });
      }
    }
  }
});

// ================= Apparence =================
function applyAppearance() {
  const notch = S['island.design'] === 'notch';
  document.body.classList.toggle('notch', notch);
  const glass = !notch && S['appearance.style'] === 'glass';
  pill.classList.toggle('glass', glass);
  for (const g of ['light', 'medium', 'strong']) pill.classList.toggle('g-' + g, glass && S['appearance.glass'] === g);
  for (const p of ['left', 'right']) document.body.classList.toggle('pos-' + p, !notch && S['appearance.position'] === p);
}
api.onSettings(() => applyAppearance());
applyAppearance();

// ================= Musique en pause depuis longtemps =================
// Après le délai d'inactivité, une musique en pause est « rangée » : la pilule revient
// à l'heure (et peut passer au fond animé). Le lecteur reste dans l'onglet Musique.
function updateMusicAsleep() {
  const c = pill.classList;
  const asleep = c.contains('music') && !c.contains('playing') && pausedSince > 0
    && Date.now() - pausedSince >= S['idle.delay'] * 1000;
  c.toggle('music-asleep', asleep);
}
const musicActive = () => pill.classList.contains('music') && !pill.classList.contains('music-asleep');

// ================= Inactivité : fond animé (image + météo) =================
let lastBusy = Date.now();
let idleOn = false;
let forceIdle = false;          // « Tester maintenant » depuis les paramètres
let idleImage = null;

async function loadIdleImage() {
  try { idleImage = await api.idleImage(); } catch { idleImage = null; }
  if (idleOn && window.IslandIdle) window.IslandIdle.update({ image: idleImage });
}
loadIdleImage();
api.onSettings((all, key) => {
  if (key === 'idle.image') loadIdleImage();
  if (key === 'idle.weather' && idleOn && window.IslandIdle) window.IslandIdle.update({ effects: all['idle.weather'] });
  if (key === 'idle.focus' && idleOn && window.IslandIdle) window.IslandIdle.update({ focus: all['idle.focus'] });
});
api.onIdleTest(() => { forceIdle = true; lastBusy = 0; });

function idleTick() {
  updateMusicAsleep();
  const c = pill.classList;
  const busy = c.contains('open') || musicActive() || c.contains('alerting') || c.contains('activity')
    || $('c-timer').classList.contains('on');
  if (busy) forceIdle = false;
  if (busy || !S['idle.anim']) lastBusy = Date.now();
  const shouldIdle = forceIdle ? !busy : Date.now() - lastBusy >= S['idle.delay'] * 1000;
  if (shouldIdle !== idleOn) {
    idleOn = shouldIdle;
    c.toggle('idle', idleOn);
    c.toggle('has-bg', idleOn);
    try {
      if (idleOn) {
        window.IslandIdle.start({
          slot: $('idle-slot'), bg: $('idle-bg'), image: idleImage, weather: lastWeather,
          effects: S['idle.weather'], focus: S['idle.focus']
        });
      } else {
        window.IslandIdle.stop();
      }
    } catch (e) { api.log('[inactivité] ' + e.message); }
  }
}
setInterval(idleTick, 500);
