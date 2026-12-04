// Aperçu des fenêtres d'une appli au survol de son icône.
// Les vignettes en direct sont dessinées par Windows, pile sur les emplacements « .slot ».
const api = window.islandApi;
const row = document.getElementById('row');

function render(d) {
  row.textContent = '';
  for (const w of d.windows) {
    const card = document.createElement('div');
    card.className = 'card' + (w.active ? ' active' : '');
    const head = document.createElement('div');
    head.className = 'head';
    if (d.icon) { const i = document.createElement('img'); i.src = d.icon; i.alt = ''; head.appendChild(i); }
    const t = document.createElement('b');
    t.textContent = w.title || d.name;
    head.appendChild(t);
    if (w.minimized) { const m = document.createElement('span'); m.className = 'min'; m.textContent = 'réduite'; head.appendChild(m); }
    const x = document.createElement('button');
    x.className = 'close';
    x.title = 'Fermer la fenêtre';
    x.textContent = '✕';
    x.addEventListener('click', (e) => { e.stopPropagation(); api.previewAction('close', w.hwnd); card.remove(); report(); });
    head.appendChild(x);
    const slot = document.createElement('div');
    slot.className = 'slot';
    slot.dataset.hwnd = w.hwnd;
    card.append(head, slot);
    card.addEventListener('click', () => api.previewAction('activate', w.hwnd));
    card.addEventListener('auxclick', (e) => { if (e.button === 1) { api.previewAction('close', w.hwnd); card.remove(); report(); } });
    row.appendChild(card);
  }
  requestAnimationFrame(() => requestAnimationFrame(report));
}

// Emplacements des vignettes (après l'animation d'apparition)
function report() {
  const slots = [...document.querySelectorAll('.slot')].map((s) => {
    const r = s.getBoundingClientRect();
    return { hwnd: Number(s.dataset.hwnd), x: Math.round(r.x + 3), y: Math.round(r.y + 3), width: Math.round(r.width - 6), height: Math.round(r.height - 6) };
  });
  api.previewSlots(slots);
}
row.addEventListener('animationend', report);
api.onPreview(render);
