// Écran de verrouillage Island (côté page)
const api = window.islandApi;
const $ = (id) => document.getElementById(id);
let D = {};                 // réglages + données envoyés par Island
let media = null;
let lyrics = null, lyricKey = null, lyricIdx = -2;
let leaving = false;
const shownAt = Date.now();

// ---------- Heure ----------
function tick() {
  const now = new Date();
  $('time').textContent = now.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  const d = now.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
  $('date').textContent = d.charAt(0).toUpperCase() + d.slice(1);
  const h = now.getHours();
  const hi = h < 5 ? 'Bonne nuit' : h < 12 ? 'Bonjour' : h < 18 ? 'Bon après-midi' : 'Bonsoir';
  $('hello').textContent = D.name ? `${hi} ${D.name}` : hi;
}
tick();
setInterval(tick, 1000);

// ---------- Données d'Island ----------
function apply(d) {
  D = d || {};
  document.body.classList.toggle('secondary', !D.main);
  const bg = $('bg');
  if (D.bg) { bg.classList.remove('gradient'); bg.style.backgroundImage = `url("${D.bg}")`; }
  else { bg.style.backgroundImage = ''; bg.classList.add('gradient'); }
  tick();
  showQuote(quoteIdx >= 0 ? quoteIdx : (Number.isInteger(D.quote) && D.quote >= 0 ? D.quote : -1), false);
  if (!D.main) return;
  $('c-quote').hidden = !D.quotes;
  if (D.weather) loadWeather(); else $('c-wx').hidden = true;
  onMedia(D.media);
  onMissed(D.missed || []);
}

// ---------- Citation et son ambiance (choisie par Island : toutes passent avant qu'une revienne) ----------
const Q = window.ISLAND_QUOTES || [];
let quoteIdx = -1, cardScene = null, bgScene = null, sceneMood = '';
function showQuote(i, animate) {
  if (!Q.length) { $('c-quote').hidden = true; return; }
  if (i < 0 || i >= Q.length) i = Math.floor(Math.random() * Q.length);
  const [text, who, mood] = Q[i];
  const fullBg = D.bgKind === 'quote' && D.quotes !== false;
  document.body.classList.toggle('scene', fullBg);
  const fill = () => {
    quoteIdx = i;
    $('q-text').textContent = '«\u00a0' + text + '\u00a0»';
    $('q-who').textContent = '— ' + who;
    $('q-mood').textContent = 'Citation du moment · ' + ((window.ISLAND_MOODS || {})[mood] || '');
    // Fond plein écran (aussi sur les autres écrans) ou petite scène dans la carte
    $('scene-bg').hidden = !fullBg;
    if (fullBg) { $('bg').style.display = 'none'; if (!bgScene || sceneMood !== mood) { if (bgScene) bgScene.stop(); bgScene = IslandScene.create($('scene-bg'), mood, { scale: 0.5, fps: 30 }); } }
    else { $('bg').style.display = ''; if (bgScene) { bgScene.stop(); bgScene = null; } }
    if (D.main && !fullBg && D.quotes) { if (!cardScene || sceneMood !== mood) { if (cardScene) cardScene.stop(); cardScene = IslandScene.create($('q-scene'), mood, { scale: 1 }); } }
    else if (cardScene) { cardScene.stop(); cardScene = null; }
    sceneMood = mood;
  };
  if (!animate) { fill(); return; }
  $('c-quote').classList.add('swap'); $('scene-bg').classList.add('swap');
  setTimeout(() => { sceneMood = ''; fill(); $('c-quote').classList.remove('swap'); $('scene-bg').classList.remove('swap'); }, 500);
}
$('q-next').addEventListener('click', (e) => {
  e.stopPropagation();
  wake();
  let j = Math.floor(Math.random() * Q.length);
  if (j === quoteIdx) j = (j + 1) % Q.length;
  showQuote(j, true);
});

// ---------- Météo ----------
const WX = [
  [[0], 'Ciel dégagé', '☀️', '🌙'], [[1], 'Plutôt dégagé', '🌤️', '🌙'], [[2], 'Partiellement nuageux', '⛅', '☁️'],
  [[3], 'Couvert', '☁️', '☁️'], [[45, 48], 'Brouillard', '🌫️', '🌫️'], [[51, 53, 55, 56, 57], 'Bruine', '🌦️', '🌧️'],
  [[61, 63, 65, 66, 67], 'Pluie', '🌧️', '🌧️'], [[71, 73, 75, 77, 85, 86], 'Neige', '❄️', '❄️'],
  [[80, 81, 82], 'Averses', '🌦️', '🌧️'], [[95, 96, 99], 'Orage', '⛈️', '⛈️']
];
const wxInfo = (code, day = true) => { const w = WX.find((x) => x[0].includes(code)) || [[], 'Météo', '🌡️', '🌡️']; return { label: w[1], icon: day ? w[2] : w[3] }; };
async function loadWeather() {
  const w = await api.weather().catch(() => null);
  if (!w || w.error || !Number.isFinite(w.temp)) { $('c-wx').hidden = true; return; }
  const now = wxInfo(w.code, w.day);
  $('wx-place').textContent = w.place || 'Météo';
  $('wx-icon').textContent = now.icon;
  $('wx-temp').textContent = Math.round(w.temp) + '°';
  $('wx-desc').textContent = now.label;
  const today = (w.days || [])[0];
  $('wx-mm').textContent = today ? `${Math.round(today.max)}° / ${Math.round(today.min)}°` : '';
  const box = $('wx-days');
  box.textContent = '';
  (w.days || []).slice(1, 4).forEach((d) => {
    const el = document.createElement('div');
    const b = document.createElement('b');
    b.textContent = new Date(d.date + 'T12:00').toLocaleDateString('fr-FR', { weekday: 'short' }).replace('.', '');
    const s = document.createElement('span');
    s.textContent = `${wxInfo(d.code).icon} ${Math.round(d.max)}°`;
    el.append(b, s);
    box.appendChild(el);
  });
  $('c-wx').hidden = false;
}

// ---------- Lecture en cours ----------
const cleanArtist = (a) => (a || '').replace(/\s*-\s*Topic$/i, '');
function appLabel(id) {
  id = (id || '').toLowerCase();
  if (/spotify/.test(id)) return 'Spotify';
  if (/zunemusic|music\.ui/.test(id)) return 'Lecteur multimédia';
  if (/vlc/.test(id)) return 'VLC';
  if (/deezer/.test(id)) return 'Deezer';
  if (/apple ?music|applemusic/.test(id)) return 'Apple Music';
  if (/brave|chrome|msedge|firefox|opera|308046b0af4a39cb|vivaldi/.test(id)) return 'Navigateur';
  return '';
}
function onMedia(m) {
  media = m;
  const ok = m && m.active && (m.status === 'Playing' || m.status === 'Paused') && (m.title || m.artist);
  $('c-media').hidden = !ok;
  if (!ok) return;
  const app = appLabel(m.app);
  $('m-app').textContent = app ? `Lecture en cours · ${app}` : 'Lecture en cours';
  $('m-title').textContent = m.title || 'Sans titre';
  $('m-artist').textContent = cleanArtist(m.artist);
  if (m.thumb && $('m-art').getAttribute('src') !== m.thumb) $('m-art').src = m.thumb;
  if (!m.thumb && m.key !== lyricKey) $('m-art').removeAttribute('src');
  $('m-ico').innerHTML = m.status === 'Playing'
    ? '<path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z"/>'
    : '<path d="M8 5v14l11-7z"/>';
  if (m.key !== lyricKey) {
    lyricKey = m.key; lyrics = null; lyricIdx = -2;
    if (D.mediaMode === 'lyrics') loadLyrics(m);
    else setLyricsMode(false);
  }
}
$('m-art').addEventListener('load', () => {
  const i = $('m-art');
  $('m-art-box').classList.toggle('wide', i.naturalWidth / Math.max(1, i.naturalHeight) > 1.3);
});

function setLyricsMode(on) {
  $('c-media').classList.toggle('lyrics', on);
  $('m-lyrics').hidden = !on;
}
async function loadLyrics(m) {
  const key = m.key;
  setLyricsMode(false);
  let res = null;
  try { res = await api.getLyrics({ title: m.title, artist: m.artist, duration: m.duration }); } catch { }
  if (key !== lyricKey) return;
  lyrics = res && res.synced && res.synced.length ? res.synced : null;
  setLyricsMode(!!lyrics);   // pas de paroles : on garde la grande miniature
}

function position() {
  if (!media) return 0;
  let p = media.position || 0;
  if (media.status === 'Playing' && media.updated) p += (Date.now() - media.updated) / 1000;
  return media.duration > 0 ? Math.min(p, media.duration) : p;
}
setInterval(() => {
  if (!media || $('c-media').hidden) return;
  const pos = position();
  $('m-fill').style.width = media.duration > 0 ? (pos / media.duration * 100) + '%' : '0%';
  if (!lyrics) return;
  let i = -1;
  for (let k = 0; k < lyrics.length; k++) { if (lyrics[k].t <= pos + 0.25) i = k; else break; }
  if (i === lyricIdx) return;
  lyricIdx = i;
  const now = i >= 0 ? (lyrics[i].text || '♪') : '♪';
  const next = lyrics[i + 1] ? (lyrics[i + 1].text || '♪') : '';
  const l1 = $('m-l1');
  l1.classList.add('swap');
  setTimeout(() => { l1.textContent = now; $('m-l2').textContent = next; l1.classList.remove('swap'); }, 160);
}, 250);

document.querySelectorAll('.m-ctl button').forEach((b) => b.addEventListener('click', (e) => {
  e.stopPropagation();
  api.lockMedia(b.dataset.cmd);
}));

// ---------- Notifications reçues pendant l'écran ----------
function onMissed(list) {
  const box = $('missed');
  box.textContent = '';
  for (const it of list.slice(0, 6)) {
    const s = document.createElement('span');
    s.textContent = it.app;
    const b = document.createElement('b');
    b.textContent = it.n;
    s.appendChild(b);
    box.appendChild(s);
  }
  box.hidden = !list.length;
}

// ---------- Batterie ----------
if (navigator.getBattery) {
  navigator.getBattery().then((b) => {
    const upd = () => {
      const pct = Math.round(b.level * 100);
      const el = $('bat');
      // PC fixe : batterie « pleine et branchée » en permanence → rien à montrer
      if (b.charging && pct === 100 && b.chargingTime === 0 && b.dischargingTime === Infinity) { el.hidden = true; return; }
      el.hidden = false;
      $('bat-pct').textContent = pct + ' %' + (b.charging ? ' · en charge' : '');
      $('bat-fill').setAttribute('width', String(Math.max(1.5, 17 * b.level)));
      el.classList.toggle('charging', b.charging);
      el.classList.toggle('low', !b.charging && pct <= 20);
    };
    ['levelchange', 'chargingchange'].forEach((ev) => b.addEventListener(ev, upd));
    upd();
  }).catch(() => { });
}

// ---------- Réveil, assombrissement, déverrouillage ----------
let dimTimer = null;
function wake() {
  document.body.classList.remove('dimmed', 'nocursor');
  document.body.classList.add('awake');
  clearTimeout(dimTimer);
  dimTimer = setTimeout(() => {
    document.body.classList.remove('awake');
    document.body.classList.add('nocursor');
    if (D.dim !== false) document.body.classList.add('dimmed');
  }, 30000);
}
wake();

function leave() {
  if (leaving || Date.now() - shownAt < 700) return;   // ignorer le clic qui a ouvert l'écran
  leaving = true;
  document.body.classList.add('leaving');
  setTimeout(() => api.lockDismiss(), 380);
}
let lastMove = null;
window.addEventListener('mousemove', (e) => {
  // Chromium envoie parfois un faux mouvement à l'ouverture : il faut vraiment bouger
  if (lastMove && Math.hypot(e.screenX - lastMove.x, e.screenY - lastMove.y) > 4) wake();
  lastMove = { x: e.screenX, y: e.screenY };
});
window.addEventListener('keydown', (e) => { e.preventDefault(); if (document.body.classList.contains('dimmed')) { wake(); return; } leave(); });
window.addEventListener('mousedown', (e) => {
  if (e.target.closest('.m-ctl, .q-next')) return;
  if (document.body.classList.contains('dimmed')) { wake(); return; }
  leave();
});
window.addEventListener('wheel', (e) => { if (e.deltaY < -20) leave(); else wake(); }, { passive: true });

api.onLockData(apply);
api.onLockMedia(onMedia);
api.onLockMissed(onMissed);
api.onLockLeave(() => { leaving = true; document.body.classList.add('leaving'); });
