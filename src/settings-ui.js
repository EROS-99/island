// Fenêtre des paramètres : construit les pages à partir de la liste SECTIONS
const api = window.islandApi;
window.addEventListener('error', (e) => api.log && api.log('[paramètres] ' + e.message + ' (' + e.filename + ':' + e.lineno + ')'));
window.addEventListener('unhandledrejection', (e) => api.log && api.log('[paramètres] ' + (e.reason && e.reason.message || e.reason)));
const $ = (id) => document.getElementById(id);
let S = api.getSettings();

// ---------- Icônes (traits blancs) ----------
const ICON = {
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/>',
  pill: '<rect x="3" y="8" width="18" height="8" rx="4"/>',
  pages: '<rect x="3" y="4" width="7" height="7" rx="1.5"/><rect x="14" y="4" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  music: '<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>',
  bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
  timer: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2 2M9 2h6"/>',
  drop: '<path d="M12 2.7 6.3 8.4a8 8 0 1 0 11.4 0z"/>',
  clip: '<path d="m21.4 11-9.2 9.2a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.8l8.5-8.5"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 16v-4M12 8h.01"/>',
  bolt: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
  dock: '<rect x="2" y="15" width="20" height="6" rx="3"/><path d="M6 11V7M10 11V4M14 11V6M18 11V8"/>',
  files: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  cursor: '<path d="M5 3v16l4.5-4 3 6.5 2.6-1.2-3-6.3H18z"/>',
  brush: '<path d="M18.4 2.6a2 2 0 0 1 2.9 2.9L11 15.8 8.2 13z"/><path d="M7 14.5c-2 0-3.5 1.6-3.5 3.5 0 1.2-.8 2-2 2 1 1 2.4 1.5 3.8 1.5A4.2 4.2 0 0 0 9.5 17z"/>'
};

// ---------- Description des pages ----------
const SECTIONS = [
  { id: 'general', label: 'Général', icon: 'gear', color: '#8e8e93', groups: [
    { title: 'Dynamic Island', rows: [
      { type: 'toggle', key: 'island.enabled', label: 'Afficher la pilule',
        desc: 'Désactivée, Island reste ouvert près de l\'horloge (paramètres, mises à jour)' },
      { type: 'segment', key: 'island.passThrough', label: 'Cliquer derrière la pilule', col: true,
        desc: 'Navigateur : dans Brave, Chrome, Edge…, la pilule devient transparente au survol (clic rapide = sur tes onglets) et s\'ouvre après 3,5 s. Ailleurs, elle marche normalement. Alt maintenu : toujours traversable.',
        options: [['dwell', 'Navigateur'], ['alt', 'Seulement avec Alt'], ['always', 'Toujours laisser passer'], ['off', 'Jamais']] }
    ] },
    { title: 'Démarrage', rows: [
      { type: 'startup', label: 'Lancer avec Windows', desc: "Island s'ouvre tout seul à l'allumage du PC" }
    ] },
    { title: 'Sons', rows: [
      { type: 'toggle', key: 'sounds', label: 'Sons des rappels', desc: 'Pomodoro, eau et batterie faible' }
    ] },
    { title: 'Plein écran', rows: [
      { type: 'toggle', key: 'hideFullscreen', label: 'Masquer en plein écran', desc: 'Jeux, vidéos et diaporamas qui remplissent l\'écran' }
    ] }
  ] },

  { id: 'pill', label: 'Apparence', icon: 'brush', color: '#5e5ce6', groups: [
    { title: 'Forme', rows: [
      { type: 'segment', key: 'island.design', label: 'Forme d\'Island',
        desc: 'Pilule : flottante sous le haut de l\'écran. Encoche : collée tout en haut, comme sur un MacBook. Mêmes fonctions dans les deux.',
        options: [['pill', 'Pilule'], ['notch', 'Encoche']] }
    ] },
    { rows: [{ type: 'preview' }] },
    { title: 'Style', rows: [
      { type: 'segment', key: 'appearance.style', label: 'Style de la pilule',
        options: [['black', 'Noir'], ['glass', 'Verre']] },
      { type: 'segment', key: 'appearance.glass', label: 'Opacité du verre', when: (S) => S['appearance.style'] === 'glass',
        options: [['light', 'Léger'], ['medium', 'Moyen'], ['strong', 'Fort']] }
    ], desc: 'Verre : pilule translucide avec reflets. Windows ne permet pas de flouter le bureau derrière une fenêtre en forme de pilule.', when: (S) => S['island.design'] !== 'notch' },
    { title: 'Position', rows: [
      { type: 'segment', key: 'appearance.position', label: 'Emplacement',
        options: [['left', 'En haut à gauche'], ['center', 'Au centre'], ['right', 'À droite']] },
      { type: 'stepper', key: 'appearance.offsetY', label: 'Décalage depuis le haut', min: 0, max: 80, step: 4, unit: 'px' }
    ], when: (S) => S['island.design'] !== 'notch' },
    { title: 'Taille', rows: [
      { type: 'segment', key: 'size', col: true, label: 'Taille de la pilule', desc: 'Appliquée tout de suite',
        options: [['auto', 'Auto'], [1, '100 %'], [1.15, '115 %'], [1.3, '130 %'], [1.5, '150 %']] }
    ] },
    { title: 'Informations dans la pilule fermée', rows: [
      { type: 'toggle', key: 'showClock', label: 'Heure' },
      { type: 'toggle', key: 'showDate', label: 'Date', desc: 'Par exemple « Dim 29 »' },
      { type: 'toggle', key: 'showTemp', label: 'Température', desc: 'Avec l\'icône météo de la ville choisie' },
      { type: 'toggle', key: 'minimal', label: 'Pilule minimale', desc: 'Plus petite quand rien ne joue : heure, date et point seulement' }
    ] },
    { title: 'Fond animé d\'inactivité', rows: [
      { type: 'toggle', key: 'idle.anim', label: 'Fond animé', desc: 'Quand rien ne se passe, la pilule s\'élargit et montre ton image' },
      { type: 'idleImage', when: (S) => S['idle.anim'] },
      { type: 'idleFocus', when: (S) => S['idle.anim'] && S['idle.image'] },
      { type: 'toggle', key: 'idle.weather', label: 'Météo par-dessus', when: (S) => S['idle.anim'],
        desc: 'Pluie, orage, nuages, soleil ou étoiles selon la vraie météo' },
      { type: 'segment', key: 'idle.delay', label: 'Après', when: (S) => S['idle.anim'],
        options: [[30, '30 s'], [60, '1 min'], [300, '5 min']] },
      { type: 'idleTest', when: (S) => S['idle.anim'] }
    ] }
  ] },

  { id: 'dock', label: 'Barre des tâches', icon: 'dock', color: '#30b0c7', groups: [
    { title: 'Dock Island', rows: [
      { type: 'toggle', key: 'dock.enabled', label: 'Afficher le dock', desc: 'Remplace la barre des tâches : en verre, flottante et arrondie' }
    ], desc: 'Clic : ouvrir l\'appli, ou passer à sa fenêtre (re-clic = réduire). Clic droit : fenêtres, épingler, fermer. Glisse les icônes pour les réordonner, ou dépose un .exe / raccourci pour l\'ajouter.' },
    { title: 'Style', rows: [
      { type: 'segment', key: 'dock.layout', label: 'Forme', desc: 'Pleine largeur : musique, minuteur ou météo à gauche, rien de vide',
        options: [['full', 'Pleine largeur'], ['floating', 'Centré']] },
      { type: 'segment', key: 'dock.style', label: 'Effet', options: [['glass', 'Verre Island'], ['acrylic', 'Flou réel (Windows 11)']] },
      { type: 'segment', key: 'dock.size', label: 'Taille des icônes', options: [['small', 'Petite'], ['medium', 'Moyenne'], ['large', 'Grande']] },
      { type: 'segment', key: 'dock.maxApps', label: 'Applis visibles', desc: 'Au-delà, elles passent dans le bouton •••',
        options: [[0, 'Auto'], [6, '6'], [8, '8'], [10, '10'], [12, '12'], [16, '16']] },
      { type: 'stepper', key: 'dock.margin', label: 'Écart avec le bas', min: 0, max: 40, step: 2, unit: 'px' },
      { type: 'segment', key: 'dock.startButton', label: 'Bouton Démarrer', desc: 'Le clic droit ouvre toujours l\'autre',
        options: [['launcher', 'Menu Island'], ['windows', 'Menu de Windows']] },
      { type: 'segment', key: 'dock.minAnim', label: 'Réduire une fenêtre',
        desc: 'Windows : l\'animation habituelle. Glisser : la fenêtre rétrécit vers son icône du dock et s\'efface (effet léger d\'Island).',
        options: [['windows', 'Windows'], ['glide', 'Glisser']] },
      { type: 'toggle', key: 'dock.previews', label: 'Aperçu au survol',
        desc: 'Survoler une icône montre ses fenêtres en direct (clic : l\'ouvrir, ✕ ou clic molette : la fermer).' },
      { type: 'toggle', key: 'dock.winKey', label: 'Touche Windows → menu Island',
        desc: 'La touche Windows seule ouvre le menu Island. Les raccourcis (Windows + E, + D, + V…) marchent comme avant.' },
      { type: 'toggle', key: 'dock.side', label: 'Îlot à côté du dock', desc: 'Mode centré : musique ou minuteur, à gauche du dock', when: (S) => S['dock.layout'] === 'floating' },
      { type: 'toggle', key: 'dock.controlCenter', label: 'Centre de contrôle', desc: 'Clic sur Wi-Fi / son. Clic droit : réglages rapides de Windows' }
    ], when: (S) => S['dock.enabled'] },
    { title: 'Barre des tâches de Windows', rows: [
      { type: 'toggle', key: 'dock.replace', label: 'Remplacer la barre Windows',
        desc: 'La barre Windows est cachée, le dock prend sa place. Le bouton ⌃ du dock la montre quelques secondes (icônes cachées). Elle est remise comme avant quand Island se ferme.' },
      { type: 'toggle', key: 'dock.reserve', label: 'Réserver la place du dock', when: (S) => S['dock.replace'],
        desc: 'Les fenêtres agrandies s\'arrêtent au-dessus du dock, comme avec la barre Windows' }
    ], when: (S) => S['dock.enabled'] },
    { title: 'Applis', rows: [
      { type: 'action', label: 'Ajouter une appli', desc: 'Choisis un programme (.exe) ou un raccourci', text: 'Ajouter…', run: () => api.dockAddPin() },
      { type: 'action', label: 'Reprendre les applis de Windows', desc: 'Remplace le dock par les applis épinglées à la barre Windows', text: 'Réimporter',
        run: () => { api.dockReimport(); toast('Applis réimportées'); } }
    ], when: (S) => S['dock.enabled'] }
  ] },

  { id: 'files', label: 'Fichiers', icon: 'files', color: '#0a84ff', groups: [
    { rows: [{ type: 'openFiles' }, { type: 'filesStatus' }] },
    { title: 'Remplacer l\'Explorateur', rows: [
      { type: 'toggle', key: 'files.winE', label: 'Windows + E ouvre Fichiers Island' },
      { type: 'toggle', key: 'files.fromIsland', label: 'Dossiers ouverts depuis Island', desc: 'Dock, menu Démarrer, étagère, « afficher dans le dossier »' },
      { type: 'toggle', key: 'files.takeover', label: 'Remplacer les fenêtres de l\'Explorateur',
        desc: 'Toute fenêtre de l\'Explorateur qui s\'ouvre (Ce PC, Téléchargements, un dossier…) est refermée et rouverte dans Fichiers Island, au même endroit. Panneau de configuration et Corbeille restent à Windows.' },
      { type: 'toggle', key: 'files.default', label: 'Dossiers ouverts par toutes les applis',
        desc: 'Double-clic sur un dossier du bureau, raccourcis… Désactive ce réglage avant de désinstaller Island. Le bureau et les fenêtres « Enregistrer sous » restent ceux de Windows.' },
      { type: 'toggle', key: 'files.dialogHelper', label: 'Aide « Ouvrir / Enregistrer sous »', desc: 'Une petite liste « Aller vers… » apparaît à côté : dossiers ouverts dans Fichiers Island, récents, épinglés' }
    ] },
    { title: 'Affichage', rows: [
      { type: 'segment', key: 'files.theme', label: 'Thème', options: [['auto', 'Comme Windows'], ['dark', 'Sombre'], ['light', 'Clair']] },
      { type: 'segment', key: 'files.startAt', label: 'S\'ouvre sur', options: [['pc', 'Ce PC'], ['home', 'Accueil']] },
      { type: 'toggle', key: 'files.hidden', label: 'Afficher les fichiers cachés' },
      { type: 'toggle', key: 'files.ext', label: 'Afficher les extensions', desc: '.pdf, .docx, .jpg…' }
    ] }
  ] },

  { id: 'lock', label: 'Écran de verrouillage', icon: 'lock', color: '#0a84ff', groups: [
    { title: 'Écran Island', rows: [
      { type: 'toggle', key: 'lock.enabled', label: 'Écran de verrouillage Island',
        desc: 'Heure, météo, lecture en cours et citation. Il s\'affiche quand le PC est inactif, ou avec « Verrouiller » (menu Island, centre de contrôle).' },
      { type: 'segment', key: 'lock.idleMin', label: 'Quand le PC est inactif', when: (S) => S['lock.enabled'],
        desc: 'Pas pendant une vidéo en plein écran ou regardée dans le navigateur',
        options: [[0, 'Jamais'], [2, '2 min'], [5, '5 min'], [10, '10 min'], [15, '15 min'], [30, '30 min']] },
      { type: 'toggle', key: 'lock.lockWindows', label: 'Verrouiller Windows en sortant', when: (S) => S['lock.enabled'],
        desc: 'Une touche ou un clic : l\'écran remonte et Windows demande ton code PIN. Désactivé : il se ferme simplement, comme un écran de veille.' },
      { type: 'noCurtain', when: (S) => S['lock.enabled'] && S['lock.lockWindows'] },
      { type: 'lockTest', when: (S) => S['lock.enabled'] }
    ] },
    { title: 'Contenu', rows: [
      { type: 'segment', key: 'lock.media', label: 'Lecture en cours', desc: 'YouTube, Spotify… Sans paroles trouvées, la miniature reste',
        options: [['cover', 'Grande miniature'], ['lyrics', 'Paroles']] },
      { type: 'toggle', key: 'lock.weather', label: 'Météo', desc: 'Ville choisie dans la page Météo, et les 3 jours suivants' },
      { type: 'toggle', key: 'lock.quotes', label: 'Citation', desc: '169 citations (proverbes africains, La Fontaine, Hugo, Mandela…), chacune avec son ambiance animée. Toutes passent avant qu\'une revienne.' },
      { type: 'text', key: 'lock.name', label: 'Ton prénom', desc: 'Pour « Bonsoir … ». Vide : le nom du compte Windows', placeholder: 'Henoc' }
    ], when: (S) => S['lock.enabled'] },
    { title: 'Apparence', rows: [
      { type: 'segment', key: 'lock.bg', label: 'Fond', desc: 'Ambiance : le paysage animé de la citation (lever de soleil, mer, montagne, savane…) remplit tout l\'écran',
        options: [['quote', 'Ambiance de la citation'], ['wallpaper', 'Fond du bureau'], ['gradient', 'Dégradé animé']] },
      { type: 'toggle', key: 'lock.dim', label: 'Assombrir après 30 s', desc: 'Économise la batterie ; bouger la souris rallume' }
    ], when: (S) => S['lock.enabled'] }
  ] },

  { id: 'activity', label: 'Activités', icon: 'bolt', color: '#ff9f0a', groups: [
    { title: 'Fichiers', rows: [
      { type: 'toggle', key: 'activity.downloads', label: 'Téléchargements', desc: 'Progression (taille, vitesse) puis « terminé »' },
      { type: 'toggle', key: 'activity.received', label: 'Fichiers reçus', desc: 'Nouveau fichier dans Téléchargements (partage, Bluetooth…)' },
      { type: 'toggle', key: 'activity.addToShelf', label: 'Ajouter à l\'étagère', desc: 'Les fichiers téléchargés ou reçus vont aussi dans l\'onglet Fichiers' }
    ] },
    { title: 'Appareils et réseau', rows: [
      { type: 'toggle', key: 'activity.power', label: 'Chargeur', desc: 'Branché / débranché, avec le niveau de batterie' },
      { type: 'toggle', key: 'activity.devices', label: 'Appareils', desc: 'Clé USB, écouteurs, AirPods, souris, téléphone…' },
      { type: 'toggle', key: 'activity.network', label: 'Réseau', desc: 'Connexion à un Wi-Fi ou à un câble Ethernet' }
    ] },
    { title: 'Clavier et copie', rows: [
      { type: 'toggle', key: 'activity.capslock', label: 'Verr. Maj', desc: 'Affiche « activé » ou « désactivé » à chaque appui' },
      { type: 'toggle', key: 'activity.copy', label: 'Copie', desc: 'Indique qu\'un texte, une image ou un fichier a été copié, sans montrer le contenu' }
    ] }
  ] },

  { id: 'cursor', label: 'Curseurs', icon: 'cursor', color: '#34c759', groups: [
    { title: 'Curseurs Island', rows: [
      { type: 'toggle', key: 'cursor.enabled', label: 'Utiliser les curseurs Island',
        desc: 'Remplace les curseurs de Windows partout. Désactivé : les curseurs d\'avant sont remis.' }
    ] },
    { title: 'Thème', rows: [{ type: 'cursorThemes' }] },
    { title: 'Mon image', when: (S) => S['cursor.theme'] === 'custom', rows: [{ type: 'cursorCustom' }],
      desc: 'Une image PNG avec un fond transparent rend le mieux. Les autres curseurs (texte, flèches…) prennent la couleur choisie.' },
    { title: 'Réglages', rows: [
      { type: 'cursorColor' },
      { type: 'segment', key: 'cursor.size', label: 'Taille', options: [[32, 'Petit'], [48, 'Moyen'], [64, 'Grand'], [96, 'Très grand'], [128, 'Géant']] },
      { type: 'toggle', key: 'cursor.anim', label: 'Animation', when: (S) => S['cursor.theme'] !== 'custom',
        desc: 'Les yeux clignent, les flammes dansent, la fumée d\'ombre bouge, le néon pulse… (Occupé tourne toujours)' }
    ] },
    { title: 'Aperçu', rows: [{ type: 'cursorPreview' }] }
  ] },

  { id: 'pages', label: 'Onglets', icon: 'pages', color: '#0a84ff', groups: [
    { title: 'Onglets affichés dans la pilule ouverte', desc: 'Il en faut au moins un.', rows: [
      { type: 'toggle', key: 'pages.music', label: 'Musique' },
      { type: 'toggle', key: 'pages.files', label: 'Fichiers' },
      { type: 'toggle', key: 'pages.focus', label: 'Focus', desc: 'Pomodoro et eau' },
      { type: 'toggle', key: 'pages.todo', label: 'Tâches' },
      { type: 'toggle', key: 'pages.system', label: 'Système', desc: 'Météo, PC et calendrier' },
      { type: 'toggle', key: 'pages.notifs', label: 'Notifs' }
    ] }
  ] },

  { id: 'music', label: 'Musique et paroles', icon: 'music', color: '#ff375f', groups: [
    { title: 'Musique', rows: [
      { type: 'toggle', key: 'music.enabled', label: 'Afficher la musique', desc: 'Pochette, titre et contrôles (Spotify, YouTube…)' }
    ] },
    { title: 'Paroles', rows: [
      { type: 'toggle', key: 'music.lyrics', label: 'Paroles synchronisées', desc: 'Recherchées sur LRCLIB' },
      { type: 'toggle', key: 'music.compactLyrics', label: 'Paroles dans la pilule fermée', desc: 'Sinon : titre — artiste' }
    ] }
  ] },

  { id: 'notifs', label: 'Notifications', icon: 'bell', color: '#ff453a', groups: [
    { title: 'Affichage', rows: [
      { type: 'toggle', key: 'notif.show', label: 'Afficher dans la pilule', desc: 'WhatsApp, navigateur, Outlook…' },
      { type: 'toggle', key: 'notif.focusMute', label: 'Silence pendant le Focus', desc: 'Rien ne s\'affiche pendant une session de travail' },
      { type: 'segment', key: 'notif.duration', label: 'Durée d\'affichage', options: [[4, '4 s'], [6, '6 s'], [10, '10 s']] }
    ] },
    { title: 'Applis', desc: 'Les applis désactivées restent dans l\'onglet Notifs, mais ne s\'affichent plus dans la pilule.', rows: [
      { type: 'apps' }
    ] }
  ] },

  { id: 'todo', label: 'Tâches', icon: 'check', color: '#30d158', groups: [
    { title: 'Nouveau jour', rows: [
      { type: 'toggle', key: 'todo.carry', label: 'Reporter les tâches non faites', desc: 'Sinon, la liste repart à zéro chaque matin' }
    ] }
  ] },

  { id: 'focus', label: 'Pomodoro', icon: 'timer', color: '#bf5af2', groups: [
    { title: 'Durées', rows: [
      { type: 'stepper', key: 'focus.work', label: 'Concentration', min: 5, max: 120, step: 5, unit: 'min' },
      { type: 'stepper', key: 'focus.brk', label: 'Pause', min: 1, max: 60, step: 1, unit: 'min' }
    ] },
    { title: 'Enchaînement', rows: [
      { type: 'toggle', key: 'focus.autoBreak', label: 'Lancer la pause automatiquement', desc: 'À la fin d\'une session de concentration' }
    ] }
  ] },

  { id: 'water', label: 'Eau', icon: 'drop', color: '#32ade6', groups: [
    { title: 'Rappels', rows: [
      { type: 'toggle', key: 'water.on', label: 'Rappels pour boire' },
      { type: 'segment', key: 'water.every', label: 'Intervalle', options: [[30, '30 min'], [45, '45 min'], [60, '1 h'], [90, '1 h 30']] },
      { type: 'toggle', key: 'water.night', label: 'Pas de rappel la nuit', desc: 'Entre 22 h et 7 h' }
    ] },
    { title: 'Objectif', rows: [
      { type: 'stepper', key: 'water.goal', label: 'Verres par jour', min: 1, max: 20, step: 1, unit: 'verres' }
    ] }
  ] },

  { id: 'shelf', label: 'Fichiers et textes', icon: 'clip', color: '#ff9f0a', groups: [
    { title: 'Textes copiés', rows: [
      { type: 'toggle', key: 'clip.enabled', label: 'Garder les textes copiés', desc: 'Ctrl+C : le texte apparaît dans l\'onglet Fichiers' },
      { type: 'segment', key: 'clip.max', label: 'Textes au maximum', options: [[10, '10'], [30, '30'], [50, '50']] }
    ], desc: 'Temporaires : gardés seulement pendant la session, jamais enregistrés sur le disque. Ils disparaissent quand Island se ferme ou se met à jour. Les mots de passe copiés depuis un gestionnaire (Bitwarden, KeePass…) ne sont jamais gardés.' },
    { title: 'Fichiers', rows: [
      { type: 'segment', key: 'shelf.max', label: 'Fichiers au maximum', options: [[10, '10'], [20, '20'], [30, '30'], [50, '50']] }
    ], desc: 'La liste est gardée en permanence, même après un redémarrage ou une mise à jour. Island garde un lien vers chaque fichier : s\'il est supprimé ou déplacé, il apparaît grisé.' },
    { title: 'Étagère', rows: [
      { type: 'button', label: 'Vider l\'étagère', desc: 'Les fichiers ne sont pas supprimés de ton PC', text: 'Tout retirer', action: 'shelf-clear', danger: true }
    ] }
  ] },

  { id: 'weather', label: 'Météo', icon: 'sun', color: '#ffb800', groups: [
    { title: 'Ville', rows: [{ type: 'place' }] }
  ] },

  { id: 'about', label: 'À propos', icon: 'info', color: '#636366', bottom: true, groups: [
    { rows: [{ type: 'about' }] }
  ] }
];

// ---------- Petits outils ----------
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}
function labelBox(label, desc) {
  const box = el('div', 'label');
  box.appendChild(el('b', '', label));
  if (desc) box.appendChild(el('small', '', desc));
  return box;
}
function toast(msg) {
  let t = document.querySelector('.toast');
  if (!t) { t = el('div', 'toast'); document.body.appendChild(t); }
  t.textContent = msg;
  t.classList.add('on');
  clearTimeout(t._h);
  t._h = setTimeout(() => t.classList.remove('on'), 1400);
}
async function setSetting(key, value) {
  const ok = await api.setSetting(key, value);
  if (!ok) toast('Valeur refusée');
}
function switchEl(checked, onChange) {
  const lab = el('label', 'switch');
  const input = el('input');
  input.type = 'checkbox';
  input.checked = !!checked;
  input.addEventListener('change', () => onChange(input.checked, input));
  lab.append(input, el('i'));
  return lab;
}

// Curseurs : options de dessin + image perso (gardée en mémoire)
function curOpts(theme, color) {
  return { theme, color, anim: S['cursor.anim'], hot: S['cursor.hot'] };
}
let curImgSrc = null, curImgP = null;
function curCustomImg() {
  return api.cursorImage().then((src) => {
    if (src !== curImgSrc || !curImgP) { curImgSrc = src; curImgP = window.CursorDraw.loadImage(src); }
    return curImgP;
  });
}

// ---------- Construction des lignes ----------
const builders = {
  toggle(r) {
    const row = el('div', 'row');
    row.append(labelBox(r.label, r.desc), switchEl(S[r.key], (on, input) => {
      // Onglets : il en faut au moins un
      if (!on && r.key.startsWith('pages.')) {
        const left = Object.keys(S).filter((k) => k.startsWith('pages.') && S[k] && k !== r.key);
        if (!left.length) { input.checked = true; toast('Il faut garder au moins un onglet'); return; }
      }
      setSetting(r.key, on);
    }));
    return row;
  },

  segment(r) {
    const row = el('div', 'row' + (r.col ? ' col' : ''));
    if (r.col) {
      const head = el('div', 'label');
      head.appendChild(el('b', '', r.label));
      if (r.desc) head.appendChild(el('small', '', r.desc));
      row.appendChild(head);
    } else row.appendChild(labelBox(r.label, r.desc));
    const seg = el('div', 'seg');
    for (const [val, text] of r.options) {
      const b = el('button', S[r.key] === val ? 'active' : '', text);
      b.addEventListener('click', () => setSetting(r.key, val));
      seg.appendChild(b);
    }
    row.appendChild(seg);
    return row;
  },

  stepper(r) {
    const row = el('div', 'row');
    row.appendChild(labelBox(r.label, r.desc));
    const st = el('div', 'stepper');
    const minus = el('button', '', '−');
    const val = el('span', '', `${S[r.key]} ${r.unit}`);
    const plus = el('button', '', '+');
    const change = (d) => {
      const v = Math.min(r.max, Math.max(r.min, S[r.key] + d));
      if (v !== S[r.key]) setSetting(r.key, v);
    };
    minus.addEventListener('click', () => change(-r.step));
    plus.addEventListener('click', () => change(r.step));
    st.append(minus, val, plus);
    row.appendChild(st);
    return row;
  },

  action(r) {
    const row = el('div', 'row');
    row.appendChild(labelBox(r.label, r.desc));
    const b = el('button', 'btn', r.text);
    b.addEventListener('click', () => r.run());
    row.appendChild(b);
    return row;
  },

  button(r) {
    const row = el('div', 'row');
    row.appendChild(labelBox(r.label, r.desc));
    const b = el('button', 'btn' + (r.danger ? ' danger' : ''), r.text);
    b.addEventListener('click', () => { api.appAction(r.action); toast('C\'est fait'); });
    row.appendChild(b);
    return row;
  },

  startup(r) {
    const row = el('div', 'row');
    row.appendChild(labelBox(r.label, r.desc));
    const sw = switchEl(false, async (on) => { await api.startup(on); toast(on ? 'Activé' : 'Désactivé'); });
    row.appendChild(sw);
    api.startup().then((st) => {
      sw.querySelector('input').checked = st.on;
      if (!st.packaged) {
        row.classList.add('disabled');
        row.querySelector('small').textContent = 'Disponible dans la version installée';
      }
    });
    return row;
  },

  apps() {
    const wrap = el('div');
    api.notifApps().then((apps) => {
      if (!apps.length) {
        const row = el('div', 'row');
        row.appendChild(el('span', 'muted', 'Aucune appli pour l\'instant : elles apparaîtront ici après leurs premières notifications.'));
        wrap.appendChild(row);
        return;
      }
      for (const name of apps) {
        const row = el('div', 'row');
        row.appendChild(labelBox(name));
        const muted = S['notif.muted'] || [];
        row.appendChild(switchEl(!muted.includes(name), (on) => {
          const list = new Set(S['notif.muted'] || []);
          if (on) list.delete(name); else list.add(name);
          setSetting('notif.muted', [...list]);
        }));
        wrap.appendChild(row);
      }
    });
    wrap.className = 'rows';
    return wrap;
  },

  place() {
    const wrap = el('div', 'rows');
    const cur = el('div', 'row');
    const p = S['weather.place'];
    cur.appendChild(labelBox(p.name, [p.region, p.country].filter(Boolean).join(', ') || 'Ville actuelle'));
    wrap.appendChild(cur);

    const row = el('div', 'row col');
    const form = el('form', 'search');
    const input = el('input');
    input.placeholder = 'Chercher une ville (ex. Kara, Sokodé, Paris…)';
    const btn = el('button', 'btn primary', 'Chercher');
    form.append(input, btn);
    const results = el('div', 'results');
    row.append(form, results);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      results.textContent = '';
      results.appendChild(el('span', 'muted', 'Recherche…'));
      const list = await api.searchPlace(input.value);
      results.textContent = '';
      if (!list.length) { results.appendChild(el('span', 'muted', 'Aucune ville trouvée.')); return; }
      for (const r of list) {
        const b = el('button');
        b.type = 'button';
        b.append(document.createTextNode(r.name), el('small', '', [r.region, r.country].filter(Boolean).join(', ')));
        b.addEventListener('click', () => {
          setSetting('weather.place', { name: r.name, region: r.region, country: r.country, lat: r.lat, lon: r.lon });
          toast('Ville : ' + r.name);
        });
        results.appendChild(b);
      }
    });
    wrap.appendChild(row);
    return wrap;
  },

  idleImage() {
    const row = el('div', 'row');
    const thumb = el('div', 'idle-thumb');
    row.appendChild(thumb);
    row.appendChild(labelBox('Image de fond', S['idle.image'] ? 'Elle zoome et glisse lentement' : 'Aucune : un ciel qui suit l\'heure'));
    const pick = el('button', 'btn primary', S['idle.image'] ? 'Changer…' : 'Choisir une image…');
    pick.addEventListener('click', async () => { if (await api.idlePickImage()) toast('Image enregistrée'); });
    row.appendChild(pick);
    if (S['idle.image']) {
      const rm = el('button', 'btn', 'Retirer');
      rm.addEventListener('click', () => api.idleClearImage());
      row.appendChild(rm);
    }
    api.idleImage().then((src) => {
      if (src) thumb.style.backgroundImage = `url("${src}")`;
      else thumb.classList.add('sky');
    });
    return row;
  },

  // ---------- Curseurs ----------
  cursorThemes() {
    const D = window.CursorDraw;
    const row = el('div', 'row col');
    const grid = el('div', 'cur-themes');
    for (const [id, th] of Object.entries(D.THEMES)) {
      const b = el('button', 'cur-theme' + (S['cursor.theme'] === id ? ' active' : ''));
      const c = el('canvas'); c.width = c.height = 56;
      const o = curOpts(id, S['cursor.theme'] === id ? S['cursor.color'] : th.color);
      if (id === 'custom') curCustomImg().then((img) => { o.img = img; D.draw(c, 'arrow', o); });
      else D.draw(c, 'arrow', o);
      b.append(c, el('span', '', th.name));
      b.addEventListener('click', async () => {
        if (id === 'custom' && !(await api.cursorImage())) { if (!(await api.cursorPickImage())) return; return; }
        await api.setSetting('cursor.color', th.color);
        setSetting('cursor.theme', id);
      });
      grid.appendChild(b);
    }
    row.appendChild(grid);
    return row;
  },

  cursorColor() {
    const row = el('div', 'row');
    row.appendChild(labelBox('Couleur'));
    const box = el('div', 'cur-colors');
    for (const c of ['#5ad41e', '#34c759', '#64d2ff', '#0a84ff', '#a78bfa', '#ff6fae', '#ff453a', '#ffa646', '#ffd60a', '#8e8e93']) {
      const b = el('button', 'cur-sw' + (S['cursor.color'].toLowerCase() === c ? ' active' : ''));
      b.style.background = c;
      b.title = c;
      b.addEventListener('click', () => setSetting('cursor.color', c));
      box.appendChild(b);
    }
    const pick = el('input', 'cur-pick');
    pick.type = 'color';
    pick.value = S['cursor.color'];
    pick.title = 'Autre couleur';
    pick.addEventListener('change', () => setSetting('cursor.color', pick.value));
    box.appendChild(pick);
    row.appendChild(box);
    return row;
  },

  // Image perso + point de clic (clic sur l'image pour le placer)
  cursorCustom() {
    const row = el('div', 'row col');
    const top = el('div', 'cur-custom-top');
    top.appendChild(labelBox('Image du curseur', 'Clique sur l\'image à l\'endroit qui doit cliquer (la croix rouge)'));
    const pick = el('button', 'btn primary', S['cursor.custom'] ? 'Changer…' : 'Choisir une image…');
    pick.addEventListener('click', async () => { if (await api.cursorPickImage()) toast('Image enregistrée'); });
    top.appendChild(pick);
    row.appendChild(top);
    const stage = el('div', 'cur-hot');
    const img = el('img');
    const mark = el('i');
    stage.append(img, mark);
    const place = () => { mark.style.left = (S['cursor.hot'].x * 100) + '%'; mark.style.top = (S['cursor.hot'].y * 100) + '%'; };
    place();
    api.cursorImage().then((src) => { if (src) img.src = src; else stage.classList.add('none'); });
    stage.addEventListener('click', (e) => {
      const r = stage.getBoundingClientRect();
      const x = Math.round(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * 100) / 100;
      const y = Math.round(Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) * 100) / 100;
      S['cursor.hot'] = { x, y };
      place();
      setSetting('cursor.hot', { x, y });
    });
    row.appendChild(stage);
    return row;
  },

  // Tous les curseurs du thème, animés, + une zone pour les essayer
  cursorPreview() {
    const D = window.CursorDraw;
    const row = el('div', 'row col');
    const grid = el('div', 'cur-grid');
    const o = curOpts(S['cursor.theme'], S['cursor.color']);
    const cells = [];
    for (const role of D.ROLES) {
      const cell = el('div', 'cur-cell');
      const c = el('canvas'); c.width = c.height = 48;
      cell.append(c, el('small', '', D.LABELS[role]));
      grid.appendChild(cell);
      cells.push({ c, role, fr: D.frames(role, o) });
    }
    row.appendChild(grid);
    const zone = el('div', 'cur-try');
    const tries = [['arrow', 'Survole ici'], ['hand', 'Un lien'], ['text', 'Du texte'], ['busy', 'Occupé']];
    const zones = tries.map(([role, text]) => { const z = el('div', '', text); zone.appendChild(z); return { z, role }; });
    row.appendChild(zone);
    row.appendChild(el('small', 'cur-note', S['cursor.enabled']
      ? 'Les curseurs Island sont actifs dans tout Windows.'
      : 'Aperçu seulement : active « Utiliser les curseurs Island » pour les mettre dans Windows.'));

    const start = (img) => {
      o.img = img;
      // Zone d'essai : vrai curseur CSS (taille réelle, 128 px au plus)
      const S0 = Math.min(128, S['cursor.size']);
      for (const { z, role } of zones) {
        const cv = el('canvas'); cv.width = cv.height = S0;
        D.draw(cv, role, o, 0, D.frames(role, o).n);
        const [hx, hy] = D.hotspot(role, o).map((v) => Math.round((v / 32) * S0));
        z.style.cursor = `url(${cv.toDataURL()}) ${hx} ${hy}, auto`;
      }
      const t0 = performance.now();
      const tick = (now) => {
        if (!grid.isConnected) return;
        for (const { c, role, fr } of cells) {
          // image de l'animation selon le temps écoulé (durées en 1/60 s)
          let f = 0;
          if (fr.n > 1) {
            const total = fr.rates.reduce((a, b) => a + b, 0);
            let t = ((now - t0) / (1000 / 60)) % total;
            while (t >= fr.rates[f]) { t -= fr.rates[f]; f++; }
          }
          if (c._f !== f) { c._f = f; D.draw(c, role, o, f, fr.n); }
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    };
    if (o.theme === 'custom') curCustomImg().then(start); else start(null);
    return row;
  },

  // Éditeur de cadrage : un cadre en forme de pilule à déplacer sur l'image + zoom
  idleFocus() {
    const PILL_RATIO = 260 / 34;   // forme de la pilule inactive
    const row = el('div', 'row col');
    row.appendChild(labelBox('Cadrage', 'Fais glisser le cadre sur la partie à montrer, puis règle le zoom'));
    const stage = el('div', 'fx-stage');
    const img = el('img', 'fx-img');
    const frame = el('div', 'fx-frame');
    stage.append(img, frame);
    row.appendChild(stage);

    const ctrl = el('div', 'fx-ctrl');
    ctrl.appendChild(el('span', 'muted', 'Zoom'));
    const zoom = el('input');
    zoom.type = 'range'; zoom.min = '1'; zoom.max = '4'; zoom.step = '0.05';
    const zv = el('span', 'fx-zv');
    const reset = el('button', 'btn', 'Recentrer');
    ctrl.append(zoom, zv, reset);
    row.appendChild(ctrl);

    let f = { ...(S['idle.focus'] || { x: 0.5, y: 0.5, zoom: 1 }) };
    zoom.value = String(f.zoom);

    // Même calcul que la pilule (idle.js)
    const region = () => {
      const R = img.naturalWidth / img.naturalHeight;
      let w = 1, h = 1;
      if (R >= PILL_RATIO) w = PILL_RATIO / R; else h = R / PILL_RATIO;
      w /= f.zoom; h /= f.zoom;
      f.x = Math.max(w / 2, Math.min(1 - w / 2, f.x));
      f.y = Math.max(h / 2, Math.min(1 - h / 2, f.y));
      return { w, h };
    };
    const draw = () => {
      if (!img.naturalWidth) return;
      const r = region();
      const W = img.clientWidth, H = img.clientHeight;
      frame.style.width = r.w * W + 'px';
      frame.style.height = r.h * H + 'px';
      frame.style.left = (f.x - r.w / 2) * W + 'px';
      frame.style.top = (f.y - r.h / 2) * H + 'px';
      zv.textContent = '×' + Number(f.zoom).toFixed(1);
    };
    const save = () => setSetting('idle.focus', { x: +f.x.toFixed(4), y: +f.y.toFixed(4), zoom: +Number(f.zoom).toFixed(2) });

    // Glisser le cadre
    let drag = null;
    frame.addEventListener('pointerdown', (e) => {
      drag = { x: e.clientX, y: e.clientY, fx: f.x, fy: f.y };
      frame.setPointerCapture(e.pointerId);
    });
    frame.addEventListener('pointermove', (e) => {
      if (!drag) return;
      f.x = drag.fx + (e.clientX - drag.x) / img.clientWidth;
      f.y = drag.fy + (e.clientY - drag.y) / img.clientHeight;
      draw();
    });
    frame.addEventListener('pointerup', () => { if (drag) { drag = null; save(); } });
    // Clic ailleurs sur l'image : le cadre s'y centre
    img.addEventListener('pointerdown', (e) => {
      const b = img.getBoundingClientRect();
      f.x = (e.clientX - b.left) / b.width;
      f.y = (e.clientY - b.top) / b.height;
      draw();
      save();
    });
    zoom.addEventListener('input', () => { f.zoom = Number(zoom.value); draw(); });
    zoom.addEventListener('change', save);
    reset.addEventListener('click', () => { f = { x: 0.5, y: 0.5, zoom: 1 }; zoom.value = '1'; draw(); save(); });

    img.onload = draw;
    api.idleImage().then((src) => { if (src) img.src = src; });
    return row;
  },

  text(r) {
    const row = el('div', 'row');
    row.appendChild(labelBox(r.label, r.desc));
    const inp = el('input', 'txt');
    inp.type = 'text';
    inp.maxLength = 30;
    inp.placeholder = r.placeholder || '';
    inp.value = S[r.key] || '';
    const save = () => { if (inp.value.trim() !== S[r.key]) setSetting(r.key, inp.value.trim()); };
    inp.addEventListener('change', save);
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') inp.blur(); });
    row.appendChild(inp);
    return row;
  },

  openFiles() {
    const row = el('div', 'row');
    row.appendChild(labelBox('Fichiers Island', 'Ton explorateur de fichiers : onglets, double panneau, aperçu rapide (Espace), étiquettes, ZIP, téléphone…'));
    const b = el('button', 'btn', 'Ouvrir');
    b.addEventListener('click', () => api.openFiles());
    row.appendChild(b);
    return row;
  },

  filesStatus() {
    const row = el('div', 'row');
    const lb = labelBox('État', 'Vérification…');
    row.appendChild(lb);
    const b = el('button', 'btn', 'Revérifier');
    const run = async () => {
      const d = lb.querySelector('.desc') || lb.lastChild;
      d.textContent = 'Vérification…';
      const s = await api.fx('status').catch(() => null);
      if (!s) { d.textContent = 'Impossible de vérifier.'; return; }
      if (!s.win) { d.textContent = 'Fonctions Windows indisponibles (pas sur Windows).'; return; }
      const parts = [];
      parts.push(s.ready ? `✅ Partie Windows active${s.ping != null ? ` (répond en ${s.ping} ms)` : ''}` : s.running ? '⏳ Partie Windows en démarrage…' : '❌ Partie Windows arrêtée');
      if (s.restarts) parts.push(`${s.restarts} redémarrage(s)`);
      if (s.lastError) parts.push('Dernière erreur : ' + s.lastError);
      if (s.lastEvent) parts.push('Dernier évènement : ' + s.lastEvent);
      d.textContent = parts.join(' · ');
      d.style.userSelect = 'text';
    };
    b.addEventListener('click', run);
    row.appendChild(b);
    setTimeout(run, 50);
    return row;
  },

  lockTest() {
    const row = el('div', 'row');
    row.appendChild(labelBox('Voir l\'écran', 'L\'affiche tout de suite. Avec « Verrouiller Windows », il faudra ton code PIN pour revenir.'));
    const b = el('button', 'btn', 'Tester maintenant');
    b.addEventListener('click', () => api.lockShow());
    row.appendChild(b);
    return row;
  },

  noCurtain() {
    const row = el('div', 'row');
    row.appendChild(labelBox('Aller directement au code PIN',
      'Saute la photo de Windows après l\'écran Island. Windows demande l\'autorisation (administrateur). Peut ne pas marcher sur certaines éditions de Windows.'));
    const sw = switchEl(false, async (on, input) => {
      input.disabled = true;
      const ok = await api.lockNoCurtain(on);
      input.disabled = false;
      if (!ok) { input.checked = !on; toast('Autorisation refusée'); } else toast(on ? 'Code PIN directement' : 'Photo de Windows remise');
    });
    api.lockNoCurtain().then((v) => { sw.querySelector('input').checked = !!v; });
    row.appendChild(sw);
    return row;
  },

  idleTest() {
    const row = el('div', 'row');
    row.appendChild(labelBox('Voir le résultat', 'Montre le fond tout de suite (passe la souris sur la pilule pour l\'arrêter)'));
    const b = el('button', 'btn', 'Tester maintenant');
    b.addEventListener('click', () => { api.idleTest(); toast('Regarde la pilule'); });
    row.appendChild(b);
    return row;
  },

  preview() {
    const box = el('div', 'preview');
    const pill = el('div', 'pv-pill');
    const glass = S['appearance.style'] === 'glass';
    pill.classList.toggle('glass', glass);
    pill.classList.add('g-' + S['appearance.glass']);
    const parts = [];
    const now = new Date();
    if (S.showClock) parts.push(['b', now.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })]);
    if (S.showDate) parts.push(['span', now.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric' }).replace('.', '')]);
    if (S.showTemp && !S.minimal) parts.push(['span', '☀️ 31°']);
    const left = el('span', 'pv-left');
    for (const [tag, txt] of parts) left.appendChild(el(tag, '', txt));
    pill.appendChild(left);
    pill.appendChild(el('i', 'pv-dot'));
    if (S.minimal) pill.classList.add('mini');
    box.classList.add('pos-' + S['appearance.position']);
    box.appendChild(pill);
    return box;
  },

  about() {
    const box = el('div', 'about');
    const logo = el('img', 'logo');
    logo.src = '../assets/icon256.png';
    const h = el('h2', '', 'Island');
    const v = el('div', 'muted', '…');
    const st = el('div', 'muted', '');
    const actions = el('div', 'actions');
    const upd = el('button', 'btn primary', 'Rechercher une mise à jour');
    const gh = el('button', 'btn', 'Voir sur GitHub');
    const logb = el('button', 'btn', 'Ouvrir le journal');
    const quit = el('button', 'btn danger', 'Quitter Island');
    actions.append(upd, gh, logb, quit);
    box.append(logo, h, v, st, actions, el('div', 'muted', 'Dynamic Island pour Windows · Henoc GOZAN'));

    const STATUS = {
      dev: 'Mode développement : pas de mise à jour automatique',
      idle: '', checking: 'Recherche en cours…', none: 'Island est à jour ✓',
      downloading: 'Nouvelle version en cours de téléchargement…', ready: 'Mise à jour prête',
      error: 'Impossible de vérifier (connexion ?)'
    };
    let info = null;
    let cur = 'idle', prog = null;
    const showStatus = (s) => {
      cur = s;
      st.textContent = s === 'downloading' && prog
        ? `Téléchargement de la version ${prog.version} : ${prog.percent} %${prog.speed ? ` (${prog.speed} Ko/s)` : ''}`
        : (s === 'ready' && info && info.updateReady ? `Version ${info.updateReady} prête : elle s'installe dès que le PC est inactif 2 min` : STATUS[s] || '');
      upd.textContent = s === 'ready' ? 'Installer et redémarrer' : 'Rechercher une mise à jour';
      upd.disabled = s === 'dev' || s === 'checking' || s === 'downloading';
      upd.style.opacity = upd.disabled ? .5 : 1;
    };
    api.appInfo().then((i) => {
      info = i;
      v.textContent = 'Version ' + i.version;
      prog = i.updateProgress;
      showStatus(i.update);
    });
    api.onUpdateStatus((s) => { if (s === 'ready') api.appInfo().then((i) => { info = i; showStatus(s); }); else showStatus(s); });
    api.onUpdateProgress((p) => { prog = p; if (cur === 'downloading') showStatus(cur); });
    upd.addEventListener('click', () => api.appAction(cur === 'ready' ? 'install-update' : 'check-updates'));
    gh.addEventListener('click', () => api.appAction('open-github'));
    logb.addEventListener('click', () => api.appAction('open-log'));
    quit.addEventListener('click', () => api.appAction('quit'));
    return box;
  }
};

// ---------- Rendu ----------
let current = 'general';

function renderNav() {
  for (const [boxId, bottom] of [['nav', false], ['nav-bottom', true]]) {
    const nav = $(boxId);
    nav.textContent = '';
    for (const sec of SECTIONS.filter((x) => !!x.bottom === bottom)) {
      const b = el('button', sec.id === current ? 'active' : '');
      const ico = el('span', 'ico');
      ico.style.background = sec.color;
      ico.innerHTML = `<svg viewBox="0 0 24 24">${ICON[sec.icon]}</svg>`;
      b.append(ico, document.createTextNode(sec.label));
      b.addEventListener('click', () => show(sec.id));
      nav.appendChild(b);
    }
  }
}

function renderPage() {
  const sec = SECTIONS.find((x) => x.id === current) || SECTIONS[0];
  $('title').textContent = sec.label;
  const body = $('body');
  const scroll = document.querySelector('.content').scrollTop;
  body.textContent = '';
  for (const g of sec.groups) {
    if (g.when && !g.when(S)) continue;
    const group = el('div', 'group');
    if (g.title) group.appendChild(el('div', 'group-title', g.title));
    const card = el('div', 'card');
    for (const r of g.rows) {
      if (r.when && !r.when(S)) continue;
      card.appendChild(builders[r.type](r));
    }
    group.appendChild(card);
    if (g.desc) group.appendChild(el('div', 'group-desc', g.desc));
    body.appendChild(group);
  }
  document.querySelector('.content').scrollTop = scroll;
}

function show(id) {
  if (!SECTIONS.some((x) => x.id === id)) id = 'general';
  current = id;
  document.querySelector('.content').scrollTop = 0;
  renderNav();
  renderPage();
}

// Un réglage a changé (ici ou dans la pilule) : on redessine la page
api.onSettings((all, key) => {
  S = all;
  // Pendant une recherche de ville, on ne redessine que si la ville change
  if (current === 'weather' && key !== 'weather.place') return;
  renderPage();
});
api.onGoto(show);

$('close').addEventListener('click', () => api.appAction('close-settings'));
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') api.appAction('close-settings'); });

show(decodeURIComponent(location.hash.slice(1)) || 'general');
