// Case d'une appli (utilisée par le dock et par le panneau ⋯)
window.DockCells = (function () {
  const api = window.islandApi;
function cellFor(it, opts = {}) {
  const b = document.createElement('button');
  b.className = 'cell';
  b.dataset.key = it.key;
  if (it.pinId) b.dataset.pin = it.pinId;
  const titles = it.windows.map((w) => w.title).filter(Boolean);
  b.title = titles.length ? it.name + '\n' + titles.slice(0, 5).join('\n') : it.name;

  if (it.icon) {
    const img = document.createElement('img');
    img.src = it.icon;
    img.alt = '';
    b.appendChild(img);
  } else {
    const l = document.createElement('span');
    l.className = 'letter';
    l.textContent = (it.name || '?').charAt(0).toUpperCase();
    b.appendChild(l);
  }
  if (it.windows.length) {
    const ind = document.createElement('span');
    ind.className = 'ind';
    b.appendChild(ind);
    b.classList.toggle('multi', it.windows.length > 1);
    b.classList.toggle('active', it.active);
    b.classList.toggle('minimized', it.windows.every((w) => w.minimized));
  }

  b.addEventListener('click', () => {
    if (!it.windows.length) {
      b.classList.add('launching');
      setTimeout(() => b.classList.remove('launching'), 1200);
    }
    api.dockClick(it.key);
  });
  b.addEventListener('contextmenu', (e) => { e.preventDefault(); api.dockHoverOut(); api.dockMenu(it.key); });
  // Aperçu des fenêtres au survol
  b.addEventListener('mouseenter', () => {
    const r = b.getBoundingClientRect();
    api.dockHover(it.key, { x: r.x, y: r.y, width: r.width, height: r.height });
  });
  b.addEventListener('mouseleave', () => api.dockHoverOut());

  // Réordonner les applis épinglées (seulement dans le dock)
  if (it.pinned && opts.draggable !== false) {
    b.draggable = true;
    b.addEventListener('dragstart', (e) => { b.classList.add('dragging'); e.dataTransfer.setData('application/x-island-pin', String(it.pinId)); });
    b.addEventListener('dragend', () => b.classList.remove('dragging'));
  }
  return b;
}

  return { cellFor };
})();
