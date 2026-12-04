// Centre de contrôle : Wi-Fi, Bluetooth, point d'accès (avec leurs listes), son, luminosité,
// capture, minuteur, alimentation
const api = window.islandApi;
const $ = (id) => document.getElementById(id);
let data = null;
let view = 'main';          // main | wifi | bt | hotspot
let openItem = null;        // réseau / appareil déplié dans la liste
let showPass = false;
let lastSig = '';

const ICON = {
  lock: '<svg class="lock" viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>',
  head: '<svg viewBox="0 0 24 24"><path d="M4 15v-3a8 8 0 0 1 16 0v3"/><rect x="3" y="14" width="4" height="7" rx="1.5"/><rect x="17" y="14" width="4" height="7" rx="1.5"/></svg>',
  bt: '<svg viewBox="0 0 24 24"><path d="m7 7 10 10-5 5V2l5 5L7 17"/></svg>',
  eye: '<svg viewBox="0 0 24 24"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
  copy: '<svg viewBox="0 0 24 24"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a1 1 0 0 1 1-1h10"/></svg>'
};
// Icône Wi-Fi avec la force du signal (0 à 4 barres)
function wifiIcon(bars) {
  const arc = (d, on) => `<path d="${d}" opacity="${on ? 1 : 0.25}"/>`;
  return `<svg viewBox="0 0 24 24">${arc('M2 8.8a15 15 0 0 1 20 0', bars >= 4)}${arc('M5 12.5a10 10 0 0 1 14 0', bars >= 3)}${arc('M8.5 16a5 5 0 0 1 7 0', bars >= 2)}<circle cx="12" cy="19.5" r="1" fill="currentColor"/></svg>`;
}
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const mmss = (s) => Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
const act = (o) => api.ccAction(o);

// ================= Vue principale =================
function wifiOn() {
  const c = data.cc.wifi;
  if (c === 'on' || c === 'off' || c === 'none') return c;
  return data.sys.net && data.sys.net.type === 'wifi' ? 'on' : 'off';
}
function renderMain() {
  const { sys, cc, net, timer } = data;
  const n = sys.net;
  const w = wifiOn();
  $('q-wifi').classList.toggle('on', w === 'on');
  $('q-wifi').classList.toggle('na', w === 'none');
  $('l-wifi').textContent = n && n.type === 'wifi' && n.name ? n.name : n && n.type === 'ethernet' ? 'Câble' : 'Wi-Fi';

  $('q-bt').classList.toggle('on', cc.bt === 'on');
  $('q-bt').classList.toggle('na', cc.bt === 'none');
  const btDev = net.bt && net.bt.list.find((d) => d.connected);
  $('l-bt').textContent = cc.bt === 'on' && btDev ? btDev.name : 'Bluetooth';

  const h = net.hotspot;
  const hotOn = net.hotspotBusy ? !!net.hotspotWant : !!(h && h.state === 'on');
  $('q-hot').classList.toggle('on', hotOn);
  $('q-hot').classList.toggle('na', !!(h && h.state === 'none'));
  $('q-hot').classList.toggle('busy', !!net.hotspotBusy);
  $('l-hot').textContent = net.hotspotBusy ? (net.hotspotWant ? 'Activation…' : 'Arrêt…')
    : h && h.state === 'on' && h.clients ? `Point d'accès · ${h.clients}` : "Point d'accès";

  $('q-mute').classList.toggle('on', !!sys.mute);

  if (!dragging.bright) setFill('s-bright', cc.brightness);
  if (!dragging.vol) setFill('s-vol', sys.mute ? 0 : sys.volume);
  $('s-bright').classList.toggle('na', cc.brightness < 0);
  $('v-bright').textContent = cc.brightness < 0 ? '' : cc.brightness + ' %';
  $('v-vol').textContent = sys.mute ? 'muet' : Math.max(0, sys.volume) + ' %';

  const bar = $('t-timer');
  bar.classList.toggle('break', !!(timer && timer.phase === 'break'));
  $('t-time').textContent = timer ? mmss(timer.remaining) : '';
  $('t-sub').textContent = !timer ? 'Clic pour démarrer une session'
    : (timer.phase === 'break' ? 'Pause' : 'Concentration') + (timer.running ? ' · visible à côté du dock' : ' · en pause');
}

function setFill(id, v) {
  const pct = v < 0 ? 0 : Math.max(0, Math.min(100, v));
  $(id).querySelector('i').style.width = pct + '%';
}

// Curseurs horizontaux
const dragging = { bright: false, vol: false };
function slider(id, key, action, valId) {
  const el = $(id);
  let last = 0;
  const apply = (e, final) => {
    const r = el.getBoundingClientRect();
    const pct = Math.round(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * 100);
    setFill(id, pct);
    $(valId).textContent = pct + ' %';
    const now = Date.now();
    if (final || now - last > 60) { last = now; act({ type: action, level: pct }); }
  };
  el.addEventListener('pointerdown', (e) => {
    if (el.classList.contains('na')) return;
    dragging[key] = true; el.setPointerCapture(e.pointerId); apply(e);
  });
  el.addEventListener('pointermove', (e) => { if (dragging[key]) apply(e); });
  el.addEventListener('pointerup', (e) => { if (dragging[key]) { apply(e, true); dragging[key] = false; } });
  el.addEventListener('wheel', (e) => {
    if (el.classList.contains('na') || !data) return;
    e.preventDefault();
    const cur = key === 'vol' ? Math.max(0, data.sys.volume) : data.cc.brightness;
    act({ type: action, level: Math.max(0, Math.min(100, cur + (e.deltaY < 0 ? 5 : -5))) });
  }, { passive: false });
}
slider('s-bright', 'bright', 'brightness', 'v-bright');
slider('s-vol', 'vol', 'volume', 'v-vol');

// Cases : l'icône allume / éteint, la flèche ouvre la liste
document.querySelectorAll('[data-toggle]').forEach((b) => b.addEventListener('click', () => {
  if (!data) return;
  const what = b.dataset.toggle;
  if (what === 'wifi') { if (wifiOn() !== 'none') act({ type: 'wifiRadio', on: wifiOn() !== 'on' }); }
  else if (what === 'bt') { if (data.cc.bt !== 'none') act({ type: 'bluetooth' }); }
  else if (what === 'hotspot') {
    const h = data.net.hotspot;
    if (h && h.state === 'none') { openView('hotspot'); return; }
    act({ type: 'hotspot', on: !(h && h.state === 'on') });
  }
}));
document.querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', () => openView(b.dataset.open)));
$('q-mute').querySelector('button').addEventListener('click', () => act({ type: 'mute' }));
$('q-capture').querySelector('button').addEventListener('click', () => act({ type: 'capture' }));
$('q-settings').querySelector('button').addEventListener('click', () => act({ type: 'open', what: 'settings' }));
$('t-timer').addEventListener('click', () => act({ type: 'timer', cmd: 'toggle' }));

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
    act({ type: 'power', action: b.dataset.p });
  });
});

// ================= Listes =================
const TITLES = { wifi: 'Wi-Fi', bt: 'Bluetooth', hotspot: "Point d'accès mobile" };
function openView(v) {
  view = v;
  openItem = null;
  showPass = false;
  lastSig = '';
  $('v-main').hidden = true;
  $('v-sub').hidden = false;
  $('sub-title').textContent = TITLES[v];
  $('refresh').hidden = v === 'hotspot';
  if (v === 'wifi') act({ type: 'wifiScan' });
  if (v === 'bt') act({ type: 'btList' });
  if (v === 'hotspot') act({ type: 'hotspotState' });
  render();
}
function backToMain() {
  view = 'main';
  $('v-sub').hidden = true;
  $('v-main').hidden = false;
  $('v-main').classList.remove('back-in'); void $('v-main').offsetWidth; $('v-main').classList.add('back-in');
  render();
}
$('back').addEventListener('click', backToMain);
$('refresh').addEventListener('click', () => { if (view === 'wifi') act({ type: 'wifiScan' }); if (view === 'bt') act({ type: 'btList' }); });
$('sub-switch').addEventListener('change', (e) => {
  const on = e.target.checked;
  if (view === 'wifi') act({ type: 'wifiRadio', on });
  if (view === 'bt') act({ type: 'bluetooth' });
  if (view === 'hotspot') act({ type: 'hotspot', on });
});

function foot(links) {
  $('sub-foot').innerHTML = links.map(([what, label]) => `<button class="link" data-what="${what}">${label}</button>`).join('');
  $('sub-foot').querySelectorAll('.link').forEach((b) => b.addEventListener('click', () => act({ type: 'open', what: b.dataset.what })));
}
function empty(text, btn) {
  return `<div class="empty">${text}${btn ? `<br><button class="btn" data-what="${btn[0]}">${btn[1]}</button>` : ''}</div>`;
}

// Re-dessine la liste sans perdre le mot de passe en cours de saisie
function setBody(html) {
  const inp = $('sub-body').querySelector('input');
  const keep = inp ? { v: inp.value, f: document.activeElement === inp, s: inp.selectionStart } : null;
  $('sub-body').innerHTML = html;
  if (keep) {
    const n = $('sub-body').querySelector('input');
    if (n) { n.value = keep.v; if (keep.f) { n.focus(); try { n.setSelectionRange(keep.s, keep.s); } catch { } } }
  }
  $('sub-body').querySelectorAll('.empty .btn').forEach((b) => b.addEventListener('click', () => act({ type: 'open', what: b.dataset.what })));
}

function renderWifi() {
  const { net } = data;
  const w = net.wifi;
  const radio = w ? w.radio : wifiOn();
  $('sub-switch').checked = radio === 'on';
  $('sub-switch').disabled = radio === 'none';
  $('refresh').classList.toggle('spin', net.wifiBusy === 'scan');
  foot([['wifi', 'Plus de paramètres Wi-Fi']]);
  const sig = JSON.stringify([w, net.wifiBusy, net.wifiMsg, openItem]);
  if (sig === lastSig) return;
  lastSig = sig;
  if (!w) { setBody(empty('Recherche des réseaux…')); return; }
  if (!w.adapter) { setBody(empty('Aucune carte Wi-Fi trouvée sur ce PC.')); return; }
  if (w.radio === 'off') { setBody(empty('Le Wi-Fi est désactivé.<br>Active-le avec l\'interrupteur en haut.')); return; }
  if (!w.list.length) {
    setBody(/denied/i.test(w.access || '')
      ? empty('Windows ne laisse pas Island voir les réseaux.<br>Autorise l\'accès à la localisation pour les applications de bureau.', ['location', 'Ouvrir les réglages'])
      : empty(net.wifiBusy === 'scan' ? 'Recherche des réseaux…' : 'Aucun réseau trouvé.'));
    return;
  }
  setBody(w.list.map((n) => {
    const busy = net.wifiBusy === n.ssid;
    const msg = net.wifiMsg && net.wifiMsg.ssid === n.ssid ? net.wifiMsg.text : '';
    const sub = busy ? 'Connexion…' : n.connected ? 'Connecté' + (n.secure ? ', sécurisé' : '') : (n.secure ? 'Sécurisé' : 'Ouvert') + (n.known ? ' · enregistré' : '');
    const open = openItem === n.ssid;
    let actions = '';
    if (open) {
      if (n.connected) actions = `<div class="act-row"><button class="btn" data-do="disconnect">Se déconnecter</button></div>`;
      else {
        const needPass = n.secure && !n.known;
        actions = (needPass ? `<input type="password" placeholder="Mot de passe du réseau" data-pass>` : '') +
          (msg ? `<div class="err">${esc(msg)}</div>` : '') +
          `<div class="act-row"><button class="btn primary" data-do="connect" ${busy ? 'disabled' : ''}>${busy ? 'Connexion…' : 'Se connecter'}</button></div>`;
      }
    }
    return `<div class="item ${n.connected ? 'on' : ''} ${open ? 'open' : ''}" data-ssid="${esc(n.ssid)}">
      <button class="item-row">${wifiIcon(n.bars)}<span class="item-txt"><b>${esc(n.ssid)}</b><small>${sub}</small></span>${n.secure ? ICON.lock : ''}</button>
      ${open ? `<div class="item-act">${actions}</div>` : ''}</div>`;
  }).join(''));
  $('sub-body').querySelectorAll('.item').forEach((it) => {
    const ssid = it.dataset.ssid;
    it.querySelector('.item-row').addEventListener('click', () => { openItem = openItem === ssid ? null : ssid; lastSig = ''; render(); });
    const go = () => {
      const p = it.querySelector('[data-pass]');
      if (p && !p.value) { p.focus(); return; }
      act({ type: 'wifiConnect', ssid, password: p ? p.value : '' });
    };
    const c = it.querySelector('[data-do="connect"]');
    if (c) c.addEventListener('click', go);
    const p = it.querySelector('[data-pass]');
    if (p) { p.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); }); if (!net.wifiBusy) setTimeout(() => p.focus(), 0); }
    const d = it.querySelector('[data-do="disconnect"]');
    if (d) d.addEventListener('click', () => act({ type: 'wifiDisconnect' }));
  });
}

function renderBt() {
  const { net, cc } = data;
  const b = net.bt;
  const radio = b ? b.radio : cc.bt;
  $('sub-switch').checked = radio === 'on';
  $('sub-switch').disabled = radio === 'none';
  $('refresh').classList.toggle('spin', false);
  foot([['btadd', '+ Ajouter un appareil'], ['bluetooth', 'Plus de paramètres']]);
  const sig = JSON.stringify([b, net.btBusy, net.btMsg, openItem]);
  if (sig === lastSig) return;
  lastSig = sig;
  if (!b) { setBody(empty('Recherche des appareils…')); return; }
  if (b.radio === 'none') { setBody(empty('Pas de Bluetooth sur ce PC.')); return; }
  if (b.radio === 'off') { setBody(empty('Le Bluetooth est désactivé.<br>Active-le avec l\'interrupteur en haut.')); return; }
  if (!b.list.length) { setBody(empty('Aucun appareil associé.', ['btadd', 'Ajouter un appareil'])); return; }
  setBody(b.list.map((d) => {
    const busy = net.btBusy === d.name;
    const msg = net.btMsg && net.btMsg.name === d.name ? net.btMsg.text : '';
    const sub = busy ? (d.connected ? 'Déconnexion…' : 'Connexion…') : d.connected ? 'Connecté' : 'Associé';
    const open = openItem === d.name;
    let actions = '';
    if (open) {
      actions = d.audio
        ? `${msg ? `<div class="err">${esc(msg)}</div>` : ''}<div class="act-row"><button class="btn ${d.connected ? '' : 'primary'}" data-do="toggle" ${busy ? 'disabled' : ''}>${d.connected ? 'Déconnecter' : 'Connecter'}</button></div>`
        : `<div class="act-row"><button class="btn" data-do="settings">Gérer dans les paramètres</button></div>`;
    }
    return `<div class="item ${d.connected ? 'on' : ''} ${open ? 'open' : ''}" data-name="${esc(d.name)}">
      <button class="item-row">${d.audio ? ICON.head : ICON.bt}<span class="item-txt"><b>${esc(d.name)}</b><small>${sub}</small></span></button>
      ${open ? `<div class="item-act">${actions}</div>` : ''}</div>`;
  }).join(''));
  $('sub-body').querySelectorAll('.item').forEach((it) => {
    const name = it.dataset.name;
    const d = b.list.find((x) => x.name === name);
    it.querySelector('.item-row').addEventListener('click', () => { openItem = openItem === name ? null : name; lastSig = ''; render(); });
    const t = it.querySelector('[data-do="toggle"]');
    if (t) t.addEventListener('click', () => act({ type: 'btConnect', name, on: !d.connected }));
    const s = it.querySelector('[data-do="settings"]');
    if (s) s.addEventListener('click', () => act({ type: 'open', what: 'bluetooth' }));
  });
}

function renderHotspot() {
  const { net } = data;
  const h = net.hotspot;
  $('sub-switch').checked = net.hotspotBusy ? !!net.hotspotWant : !!(h && h.state === 'on');
  $('sub-switch').disabled = !h || h.state === 'none';
  foot([['hotspot', 'Plus de paramètres']]);
  const sig = JSON.stringify([h, net.hotspotBusy, net.hotspotWant, net.hotspotMsg, showPass]);
  if (sig === lastSig) return;
  lastSig = sig;
  if (!h) { setBody(empty('Lecture du point d\'accès…')); return; }
  if (h.state === 'none') { setBody(empty('Pas de connexion Internet à partager.<br>Connecte-toi d\'abord à un réseau (Wi-Fi ou câble).')); return; }
  const status = net.hotspotBusy ? (net.hotspotWant ? 'Activation…' : 'Arrêt…') : h.state === 'on' ? 'Activé' : 'Désactivé';
  setBody(`
    <div class="kv"><span>État</span><b>${status}</b></div>
    <div class="kv"><span>Nom du réseau</span><b>${esc(h.ssid || '—')}</b><button class="icon-btn" data-copy="${esc(h.ssid || '')}" title="Copier">${ICON.copy}</button></div>
    <div class="kv"><span>Mot de passe</span><b>${h.pass ? esc(showPass ? h.pass : '•'.repeat(Math.min(12, h.pass.length))) : '—'}</b>
      <button class="icon-btn" data-eye title="${showPass ? 'Masquer' : 'Afficher'}">${ICON.eye}</button>
      <button class="icon-btn" data-copy="${esc(h.pass || '')}" title="Copier">${ICON.copy}</button></div>
    <div class="kv"><span>Appareils connectés</span><b>${h.state === 'on' ? `${h.clients || 0} sur ${h.max || 8}` : '—'}</b></div>
    ${net.hotspotMsg ? `<div class="err">${esc(net.hotspotMsg)}</div>` : ''}`);
  const eye = $('sub-body').querySelector('[data-eye]');
  if (eye) eye.addEventListener('click', () => { showPass = !showPass; render(); });
  $('sub-body').querySelectorAll('[data-copy]').forEach((b) => b.addEventListener('click', () => { act({ type: 'copy', text: b.dataset.copy }); b.title = 'Copié ✓'; }));
}

function render() {
  if (!data) return;
  renderMain();
  if (view === 'wifi') renderWifi();
  else if (view === 'bt') renderBt();
  else if (view === 'hotspot') renderHotspot();
}

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (view !== 'main') backToMain(); else act({ type: 'close' });
});

api.onCC((d) => { data = d; render(); });

// Listes ouvertes : mises à jour régulières (nouveaux réseaux, appareils connectés au point d'accès)
setInterval(() => {
  if (view === 'wifi' && data && !(data.net && data.net.wifiBusy) && !$('sub-body').querySelector('input:focus')) act({ type: 'wifiScan' });
}, 15000);
setInterval(() => { if (view === 'hotspot') act({ type: 'hotspotState' }); if (view === 'bt') act({ type: 'btList' }); }, 6000);
