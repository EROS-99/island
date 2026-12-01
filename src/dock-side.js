// Îlot à gauche du dock : musique en cours ou minuteur Focus
const api = window.islandApi;
const $ = (id) => document.getElementById(id);
const SIZES = { small: 40, medium: 48, large: 56 };
const RING = 2 * Math.PI * 16;
let kind = null;

const mmss = (s) => Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');

api.onSide((st) => {
  document.documentElement.style.setProperty('--cell', (SIZES[st.size] || 48) + 'px');
  const el = $('side');
  kind = st.kind;
  el.className = 'side ' + st.kind;
  if (st.kind === 'music') {
    el.classList.toggle('playing', st.playing);
    $('s-title').textContent = st.title || 'Sans titre';
    $('s-artist').textContent = st.artist || '';
    if (st.thumb) $('s-art').src = st.thumb; else $('s-art').removeAttribute('src');
    el.title = st.playing ? 'Clic : pause' : 'Clic : lecture';
  } else if (st.kind === 'timer') {
    el.classList.toggle('break', st.phase === 'break');
    el.classList.toggle('paused', !st.running);
    $('s-time').textContent = mmss(st.remaining);
    $('s-phase').textContent = (st.phase === 'break' ? 'Pause' : 'Concentration') + (st.running ? '' : ' · en pause');
    $('s-prog').style.strokeDashoffset = String(RING * (1 - st.remaining / Math.max(1, st.total)));
    el.title = 'Minuteur Focus';
  }
  requestAnimationFrame(() => {
    const el2 = $('side');
    el2.style.minWidth = '0';
    const w = Math.ceil(el2.scrollWidth) + 2;
    el2.style.minWidth = '';
    api.sideWidth(w);
  });
});

// Clic : pause / lecture de la musique, ou du minuteur
$('side').addEventListener('click', (e) => {
  if (kind === 'music') api.sideCmd({ media: 'toggle' });
  else if (kind === 'timer') api.sideCmd({ timer: 'toggle' });
  e.stopPropagation();
});
