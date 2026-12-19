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

// ================= Cases rapides =================
const SV = (d) => `<svg viewBox="0 0 24 24">${d}</svg>`;
const TILES = {
  wifi: { label: 'Wi-Fi', split: true, icon: SV('<path d="M2 8.8a15 15 0 0 1 20 0M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0"/><circle cx="12" cy="19.5" r="1" fill="currentColor"/>') },
  bt: { label: 'Bluetooth', split: true, icon: SV('<path d="m7 7 10 10-5 5V2l5 5L7 17"/>') },
  hotspot: { label: "Point d'accès", split: true, icon: SV('<circle cx="12" cy="12" r="2"/><path d="M8.5 15.5a5 5 0 0 1 0-7M15.5 8.5a5 5 0 0 1 0 7M5.6 18.4a9 9 0 0 1 0-12.8M18.4 5.6a9 9 0 0 1 0 12.8"/>') },
  mute: { label: 'Muet', icon: SV('<path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16 9l5 6M21 9l-5 6"/>') },
  capture: { label: 'Capture', icon: SV('<path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3"/><circle cx="12" cy="12" r="3"/>') },
  settings: { label: 'Réglages', icon: SV('<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/>') },
  saver: { label: "Économie d'énergie", icon: SV('<path d="M5 19c0-8 5-13 15-14-1 10-6 15-14 15"/><path d="M5 19 13 11"/>') },
  airplane: { label: 'Mode avion', icon: SV('<path d="M10.5 21 12 18l1.5 3M12 18V13l9 4v-2l-9-6V4.5a1.5 1.5 0 0 0-3 0V9l-9 6v2l9-4"/>') },
  dark: { label: 'Mode sombre', icon: SV('<circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor"/>') },
  project: { label: 'Projeter', icon: SV('<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>') },
  desktop: { label: 'Bureau', icon: SV('<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M3 13h18"/>') },
  emoji: { label: 'Emoji', icon: SV('<circle cx="12" cy="12" r="9"/><path d="M8.5 14.5a4.5 4.5 0 0 0 7 0M9 9.5h.01M15 9.5h.01"/>') }
};
let editing = false;
let quickSig = '';
const tilesNow = () => (data && Array.isArray(data.tiles) ? data.tiles : ['wifi', 'bt', 'hotspot', 'mute', 'capture', 'settings']);
const airplaneOn = () => wifiOn() === 'off' && data.cc.bt !== 'on';

function buildQuick() {
  const list = tilesNow();
  const sig = JSON.stringify([list, editing]);
  if (sig === quickSig) return;
  quickSig = sig;
  const box = $('quick');
  box.textContent = '';
  box.classList.toggle('editing', editing);
  $('v-main').classList.toggle('edit-mode', editing);
  for (const id of list) {
    const t = TILES[id];
    if (!t) continue;
    const q = document.createElement('div');
    q.className = 'q' + (t.split ? ' split' : '');
    q.dataset.id = id;
    q.innerHTML = t.split
      ? `<button class="q-main">${t.icon}</button><button class="q-more">›</button><span class="q-label">${t.label}</span>`
      : `<button class="q-main full">${t.icon}</button><span class="q-label">${t.label}</span>`;
    if (editing) {
      const rm = document.createElement('button');
      rm.className = 'rm'; rm.textContent = '−'; rm.title = 'Retirer';
      rm.addEventListener('click', () => saveTiles(tilesNow().filter((x) => x !== id)));
      q.appendChild(rm);
      dragTile(q);
    } else {
      q.querySelector('.q-main').addEventListener('click', () => tileClick(id));
      const more = q.querySelector('.q-more');
      if (more) more.addEventListener('click', () => openView(id));
    }
    box.appendChild(q);
  }
  // Cases à ajouter
  $('add-box').hidden = !editing;
  const add = $('add-list');
  add.textContent = '';
  const rest = Object.keys(TILES).filter((id) => !list.includes(id));
  if (!rest.length) add.innerHTML = '<span class="none">Toutes les cases sont déjà là.</span>';
  for (const id of rest) {
    const c = document.createElement('button');
    c.className = 'add-chip';
    c.innerHTML = TILES[id].icon + '<span>+ ' + TILES[id].label + '</span>';
    c.addEventListener('click', () => saveTiles([...tilesNow(), id]));
    add.appendChild(c);
  }
  $('edit').classList.toggle('done', editing);
  $('edit').querySelector('span').textContent = editing ? 'Terminé' : 'Modifier';
}
function saveTiles(list) { data.tiles = list; act({ type: 'tiles', list }); buildQuick(); updateQuick(); }
$('edit').addEventListener('click', () => { editing = !editing; quickSig = ''; buildQuick(); updateQuick(); });

// Glisser une case pour changer l'ordre
let dragId = null;
function dragTile(q) {
  q.draggable = true;
  q.addEventListener('dragstart', () => { dragId = q.dataset.id; q.classList.add('drag'); });
  q.addEventListener('dragend', () => { dragId = null; q.classList.remove('drag'); document.querySelectorAll('.q.over').forEach((x) => x.classList.remove('over')); });
  q.addEventListener('dragover', (e) => { if (dragId && dragId !== q.dataset.id) { e.preventDefault(); q.classList.add('over'); } });
  q.addEventListener('dragleave', () => q.classList.remove('over'));
  q.addEventListener('drop', (e) => {
    e.preventDefault();
    if (!dragId || dragId === q.dataset.id) return;
    const list = tilesNow().filter((x) => x !== dragId);
    list.splice(list.indexOf(q.dataset.id), 0, dragId);
    saveTiles(list);
  });
}

// État de chaque case (allumée, indisponible, en cours) et son texte
function tileState(id) {
  const { sys, cc, net } = data;
  const n = sys.net;
  switch (id) {
    case 'wifi': {
      const w = wifiOn();
      return { on: w === 'on', na: w === 'none', label: n && n.type === 'wifi' && n.name ? n.name : n && n.type === 'ethernet' ? 'Câble' : 'Wi-Fi' };
    }
    case 'bt': {
      const dev = net.bt && net.bt.list.find((d) => d.connected);
      return { on: cc.bt === 'on', na: cc.bt === 'none', label: cc.bt === 'on' && dev ? dev.name : 'Bluetooth' };
    }
    case 'hotspot': {
      const h = net.hotspot;
      return {
        on: net.hotspotBusy ? !!net.hotspotWant : !!(h && h.state === 'on'), na: !!(h && h.state === 'none'), busy: !!net.hotspotBusy,
        label: net.hotspotBusy ? (net.hotspotWant ? 'Activation…' : 'Arrêt…') : h && h.state === 'on' && h.clients ? `Point d'accès · ${h.clients}` : "Point d'accès"
      };
    }
    case 'mute': return { on: !!sys.mute };
    case 'saver': return { on: cc.saver === 1, na: cc.saver === -1, title: cc.saver === -1 ? 'Pas de batterie sur ce PC' : "Économie d'énergie" };
    case 'airplane': return { on: airplaneOn() };
    case 'dark': return { on: !!cc.dark };
    default: return {};
  }
}
let noteShown = 0;
function showNote() {
  const cc = data.cc || {};
  let el = document.getElementById('cc-note');
  if (!el) {
    el = document.createElement('div');
    el.id = 'cc-note';
    el.style.cssText = 'margin:8px 4px 0;padding:8px 10px;border-radius:10px;background:rgba(255,159,10,.16);color:#ffd08a;font-size:12px;line-height:1.35;display:none';
    $('quick').after(el);
  }
  if (cc.note && cc.noteAt !== noteShown) {
    noteShown = cc.noteAt;
    el.textContent = cc.note;
    el.style.display = 'block';
    clearTimeout(showNote.t);
    showNote.t = setTimeout(() => { el.style.display = 'none'; }, 7000);
  }
}
function updateQuick() {
  if (!data) return;
  showNote();
  document.querySelectorAll('#quick .q').forEach((q) => {
    const st = tileState(q.dataset.id);
    q.classList.toggle('on', !!st.on);
    q.classList.toggle('na', !!st.na);
    q.classList.toggle('busy', !!st.busy);
    if (st.label) q.querySelector('.q-label').textContent = st.label;
    q.querySelector('.q-main').title = st.title || TILES[q.dataset.id].label;
  });
}
function tileClick(id) {
  if (!data) return;
  const { cc } = data;
  switch (id) {
    case 'wifi': if (wifiOn() !== 'none') act({ type: 'wifiRadio', on: wifiOn() !== 'on' }); break;
    case 'bt': if (cc.bt !== 'none') act({ type: 'bluetooth' }); break;
    case 'hotspot': {
      const h = data.net.hotspot;
      if (h && h.state === 'none') { openView('hotspot'); return; }
      act({ type: 'hotspot', on: !tileState('hotspot').on });
      break;
    }
    case 'mute': act({ type: 'mute' }); break;
    case 'capture': act({ type: 'capture' }); break;
    case 'settings': act({ type: 'open', what: 'settings' }); break;
    case 'saver': if (cc.saver !== -1) act({ type: 'saver', on: cc.saver !== 1 }); break;
    case 'airplane': act({ type: 'airplane', on: !airplaneOn() }); break;
    case 'dark': act({ type: 'dark', on: !cc.dark }); data.cc.dark = !cc.dark; updateQuick(); break;
    default: act({ type: id });
  }
}


// ================= Vue principale =================
function wifiOn() {
  const c = data.cc.wifi;
  if (c === 'on' || c === 'off' || c === 'none') return c;
  return data.sys.net && data.sys.net.type === 'wifi' ? 'on' : 'off';
}
function renderMain() {
  const { sys, cc, net, timer } = data;
  buildQuick();
  updateQuick();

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
        actions = (needPass ? `<div class="pass"><input type="${passDraft.show ? 'text' : 'password'}" placeholder="Mot de passe du réseau" data-pass spellcheck="false" autocomplete="off"><button class="eye" data-eye title="${passDraft.show ? 'Masquer' : 'Afficher'} le mot de passe">${passDraft.show ? EYE_OFF : EYE}</button></div>` : '') +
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
    if (p) {
      // le mot de passe tapé est gardé si la liste se met à jour pendant la saisie
      if (passDraft.ssid === ssid) p.value = passDraft.value; else passDraft = { ssid, value: '', show: false };
      p.addEventListener('input', () => { passDraft.value = p.value; });
      p.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
      if (!net.wifiBusy) setTimeout(() => { p.focus(); p.setSelectionRange(p.value.length, p.value.length); }, 0);
      // œil : afficher / masquer le mot de passe
      const eye = it.querySelector('[data-eye]');
      eye.addEventListener('mousedown', (e) => e.preventDefault());   // garder le curseur dans le champ
      eye.addEventListener('click', () => {
        passDraft.show = !passDraft.show;
        p.type = passDraft.show ? 'text' : 'password';
        eye.innerHTML = passDraft.show ? EYE_OFF : EYE;
        eye.title = (passDraft.show ? 'Masquer' : 'Afficher') + ' le mot de passe';
        p.focus();
      });
    }
    const d = it.querySelector('[data-do="disconnect"]');
    if (d) d.addEventListener('click', () => act({ type: 'wifiDisconnect' }));
  });
}

// Mot de passe Wi-Fi en cours de saisie (et s'il est affiché en clair)
let passDraft = { ssid: null, value: '', show: false };
const EYE = '<svg viewBox="0 0 24 24"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
const EYE_OFF = '<svg viewBox="0 0 24 24"><path d="M3 3l18 18M10.6 6.1A10 10 0 0 1 12 6c6 0 10 6 10 6a17 17 0 0 1-3.4 3.9M6.6 6.6A17 17 0 0 0 2 12s4 6 10 6a9.7 9.7 0 0 0 4.4-1"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>';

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
  if (editing) { editing = false; quickSig = ''; buildQuick(); updateQuick(); return; }
  if (view !== 'main') backToMain(); else act({ type: 'close' });
});

api.onCC((d) => { data = d; render(); });

// Listes ouvertes : mises à jour régulières (nouveaux réseaux, appareils connectés au point d'accès)
setInterval(() => {
  if (view === 'wifi' && data && !(data.net && data.net.wifiBusy) && !$('sub-body').querySelector('input:focus')) act({ type: 'wifiScan' });
}, 15000);
setInterval(() => { if (view === 'hotspot') act({ type: 'hotspotState' }); if (view === 'bt') act({ type: 'btList' }); }, 6000);
