// ============================================================
//  Animation d'inactivité de la pilule — EMPLACEMENT RÉSERVÉ
// ============================================================
// Ce fichier est fait pour être remplacé quand le concept sera prêt.
// La pilule appelle :
//   IslandIdle.start(slot)  quand rien ne se passe depuis le délai réglé
//   IslandIdle.stop(slot)   dès qu'il se passe quelque chose (musique, alerte, survol…)
// `slot` est un <span> vide, entre l'heure et les indicateurs de la pilule fermée
// (environ 60 à 110 px de large sur 34 px de haut, fond noir ou verre).
// Tout ce qui est mis dedans doit être nettoyé dans stop().
//
// Animation provisoire : trois points qui respirent doucement.

window.IslandIdle = {
  start(slot) {
    if (slot.firstChild) return;
    const wrap = document.createElement('span');
    wrap.style.cssText = 'display:flex;gap:5px;align-items:center';
    for (let i = 0; i < 3; i++) {
      const d = document.createElement('i');
      d.style.cssText = 'width:5px;height:5px;border-radius:50%;background:#fff;opacity:.25;'
        + `animation:island-breathe 2.4s ease-in-out ${i * 0.3}s infinite`;
      wrap.appendChild(d);
    }
    if (!document.getElementById('island-idle-style')) {
      const st = document.createElement('style');
      st.id = 'island-idle-style';
      st.textContent = '@keyframes island-breathe{0%,100%{opacity:.18;transform:scale(.8)}50%{opacity:.7;transform:scale(1.15)}}';
      document.head.appendChild(st);
    }
    slot.appendChild(wrap);
  },

  stop(slot) {
    slot.textContent = '';
  }
};
