// Panneau ⋯ : mêmes cases que le dock, en grille
const SIZES = { small: 40, medium: 48, large: 56 };
window.islandApi.onDockOverflow(({ items, size }) => {
  document.documentElement.style.setProperty('--cell', (SIZES[size] || 48) + 'px');
  const panel = document.getElementById('panel');
  panel.style.gridTemplateColumns = `repeat(${Math.min(items.length, 6)}, var(--cell))`;
  panel.textContent = '';
  for (const it of items) panel.appendChild(DockCells.cellFor(it, { draggable: false }));
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') window.close(); });
