// Centre de contrôle : Wi-Fi, musique, luminosité, volume, raccourcis, minuteur, alimentation
const api = window.islandApi;
const $ = (id) => document.getElementById(id);
let data = null;

const WIFI = '<path d="M2 8.8a15 15 0 0 1 20 0M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0"/><circle cx="12" cy="19.5" r="1" fill="currentColor"/>';
const ETH = '<rect x="4" y="4" width="16" height="12" rx="2"/><path d="M8 20h8M12 16v4M8 9v3M12 9v3M16 9v3"/>';
const OFF = '<path d="M2 8.8a15 15 0 0 1 20 0M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0" opacity=".4"/><path d="M3 3l18 18"/>';
const mmss = (s) => Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');

function render() {
  if (!data) return;
  const { sys, cc, music, timer } = data;

  // Réseau
  const n = sys.net;
  const tile = $('t-wifi');
  if (!n || n.type === 'none') {
    tile.classList.add('off'); $('w-ico').innerHTML = OFF; $('w-name').textContent = 'Hors ligne'; $('w-state').textContent = 'Clic : choisir un réseau';
  } else if (n.type === 'unknown') {
    tile.classList.remove('off'); $('w-ico').innerHTML = WIFI; $('w-name').textContent = 'Connecté'; $('w-state').textContent = 'Clic : choisir un réseau';
  } else {
    tile.classList.remove('off');
    $('w-ico').innerHTML = (n.type === 'ethernet' ? ETH : WIFI) + (n.internet ? '' : '<circle class="warn" cx="19.5" cy="18.5" r="3.5"/>');
    $('w-name').textContent = n.name || (n.type === 'ethernet' ? 'Câble' : 'Wi-Fi');
    $('w-state').textContent = (n.type === 'ethernet' ? 'Câble · ' : 'Wi-Fi · ') + (n.internet ? 'Connecté' : 'Sans Internet');
  }

  // Musique
  const mt = $('t-music');
  mt.classList.toggle('empty', !music);
  mt.classList.toggle('playing', !!(music && music.playing));
  $('m-title').textContent = music ? (music.title || 'Sans titre') : 'Rien en lecture';
  $('m-artist').textContent = music ? (music.artist || '') : 'Lance une musique';
  if (music && music.thumb) $('m-art').src = music.thumb; else $('m-art').removeAttribute('src');

  // Curseurs (pas pendant qu'on les fait glisser)
  if (!dragging.bright) setFill('s-bright', cc.brightness);
  if (!dragging.vol) setFill('s-vol', sys.mute ? 0 : sys.volume);
  $('s-bright').classList.toggle('na', cc.brightness < 0);
  $('s-bright').title = cc.brightness < 0 ? 'Luminosité : non réglable sur cet écran' : `Luminosité ${cc.brightness} %`;
  $('s-vol').title = sys.mute ? 'Son coupé' : `Volume ${Math.max(0, sys.volume)} %`;

  // Boutons
  $('b-mute').classList.toggle('on', !!sys.mute);
  $('b-bt').classList.toggle('on', cc.bt === 'on');
  $('b-bt').classList.toggle('na', cc.bt === 'none');
  $('bt-label').textContent = cc.bt === 'none' ? 'Bluetooth' : cc.bt === 'on' ? 'Bluetooth' : 'Bluetooth off';

  // Minuteur
  const bar = $('t-timer');
  bar.classList.toggle('break', !!(timer && timer.phase === 'break'));
  $('t-time').textContent = timer ? mmss(timer.remaining) : '';
  $('t-sub').textContent = !timer ? 'Clic pour démarrer une session'
    : (timer.phase === 'break' ? 'Pause' : 'Concentration') + (timer.running ? ' · visible à côté du dock' : ' · en pause');
}

function setFill(id, v) {
  const pct = v < 0 ? 0 : Math.max(0, Math.min(100, v));
  $(id).querySelector('i').style.height = pct + '%';
}

// ---------- Curseurs verticaux ----------
const dragging = { bright: false, vol: false };
function slider(id, key, action) {
  const el = $(id);
  let last = 0;
  const apply = (e, final) => {
    const r = el.getBoundingClientRect();
    const pct = Math.round(Math.max(0, Math.min(1, (r.bottom - e.clientY) / r.height)) * 100);
    setFill(id, pct);
    const now = Date.now();
    if (final || now - last > 60) { last = now; api.ccAction({ type: action, level: pct }); }
  };
  el.addEventListener('pointerdown', (e) => {
    if (el.classList.contains('na')) return;
    dragging[key] = true; el.setPointerCapture(e.pointerId); apply(e);
  });
  el.addEventListener('pointermove', (e) => { if (dragging[key]) apply(e); });
  el.addEventListener('pointerup', (e) => { if (dragging[key]) { apply(e, true); dragging[key] = false; } });
  el.addEventListener('wheel', (e) => {
    if (el.classList.contains('na')) return;
    e.preventDefault();
    const cur = key === 'vol' ? Math.max(0, data.sys.volume) : data.cc.brightness;
    api.ccAction({ type: action, level: Math.max(0, Math.min(100, cur + (e.deltaY < 0 ? 5 : -5))) });
  }, { passive: false });
}
slider('s-bright', 'bright', 'brightness');
slider('s-vol', 'vol', 'volume');

// ---------- Actions ----------
$('t-wifi').addEventListener('click', () => api.ccAction({ type: 'open', what: 'wifi' }));
document.querySelectorAll('.m-ctl button').forEach((b) => b.addEventListener('click', () => api.ccAction({ type: 'media', cmd: b.dataset.m })));
$('b-capture').addEventListener('click', () => api.ccAction({ type: 'capture' }));
$('b-mute').addEventListener('click', () => api.ccAction({ type: 'mute' }));
$('b-bt').addEventListener('click', () => api.ccAction({ type: 'bluetooth' }));
$('b-bt').addEventListener('contextmenu', (e) => { e.preventDefault(); api.ccAction({ type: 'open', what: 'bluetooth' }); });
$('b-settings').addEventListener('click', () => api.ccAction({ type: 'open', what: 'settings' }));
$('t-timer').addEventListener('click', () => api.ccAction({ type: 'timer', cmd: 'toggle' }));

// Alimentation : Redémarrer / Éteindre demandent une confirmation (2e clic)
document.querySelectorAll('.power button').forEach((b) => {
  const label = b.querySelector('span').textContent;
  let timer = null;
  b.addEventListener('click', () => {
    const risky = b.dataset.p === 'restart' || b.dataset.p === 'shutdown';
    if (risky && !b.classList.contains('confirm')) {
      b.classList.add('confirm');
      b.querySelector('span').textContent = 'Confirmer ?';
      timer = setTimeout(() => { b.classList.remove('confirm'); b.querySelector('span').textContent = label; }, 3000);
      return;
    }
    clearTimeout(timer);
    api.ccAction({ type: 'power', action: b.dataset.p });
  });
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') api.ccAction({ type: 'close' }); });

api.onCC((d) => { data = d; render(); });
