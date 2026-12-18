// Pont sécurisé entre la page et le processus principal
const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('islandApi', {
  log: (msg) => ipcRenderer.send('app:log', String(msg)),

  onUpdate: (cb) => ipcRenderer.on('update:ready', (_e, v) => cb(v)),

  showMenu: () => ipcRenderer.send('menu:show'),

  // Paramètres
  getSettings: () => ipcRenderer.sendSync('settings:getSync'),
  setSetting: (key, value) => ipcRenderer.invoke('settings:set', key, value),
  onSettings: (cb) => ipcRenderer.on('settings:changed', (_e, all, key) => cb(all, key)),
  openSettings: (section) => ipcRenderer.send('settings:open', section),
  onGoto: (cb) => ipcRenderer.on('settings:goto', (_e, section) => cb(section)),
  startup: (on) => ipcRenderer.invoke('settings:startup', on),
  searchPlace: (q) => ipcRenderer.invoke('settings:searchPlace', q),
  notifApps: () => ipcRenderer.invoke('settings:notifApps'),
  appInfo: () => ipcRenderer.invoke('app:info'),
  appAction: (action) => ipcRenderer.send('app:action', action),
  onUpdateStatus: (cb) => ipcRenderer.on('update:status', (_e, st) => cb(st)),
  onUpdateProgress: (cb) => ipcRenderer.on('update:progress', (_e, p) => cb(p)),
  onShelfChanged: (cb) => ipcRenderer.on('shelf:changed', (_e, l) => cb(l)),

  // Pilule
  setHover: (isOpen) => ipcRenderer.send('island:hover', isOpen),
  setWidth: (w, h) => ipcRenderer.send('island:width', w, h),
  onForceClose: (cb) => ipcRenderer.on('island:force-close', () => cb()),
  onPass: (cb) => ipcRenderer.on('island:pass', (_e, st) => cb(st)),

  // Musique
  onMedia: (cb) => ipcRenderer.on('media:update', (_e, state) => cb(state)),
  mediaCmd: (cmd) => ipcRenderer.send('media:cmd', cmd),
  getLyrics: (info) => ipcRenderer.invoke('lyrics:get', info),

  // Système
  sysStats: () => ipcRenderer.invoke('sys:stats'),
  weather: () => ipcRenderer.invoke('sys:weather'),

  // Notifications
  notifList: () => ipcRenderer.invoke('notif:list'),
  onNotif: (cb) => ipcRenderer.on('notif:new', (_e, n) => cb(n)),
  notifOpen: (id) => ipcRenderer.send('notif:open', id),

  // Activités en direct (téléchargements, appareils, réseau)
  onActivity: (cb) => ipcRenderer.on('activity', (_e, ev) => cb(ev)),

  // Fond d'inactivité
  idlePickImage: () => ipcRenderer.invoke('idle:pickImage'),
  idleImage: () => ipcRenderer.invoke('idle:image'),
  idleClearImage: () => ipcRenderer.send('idle:clearImage'),
  idleTest: () => ipcRenderer.send('idle:test'),
  onIdleTest: (cb) => ipcRenderer.on('idle:test', () => cb()),

  // Minuteur partagé avec l'îlot du dock
  timerState: (st) => ipcRenderer.send('timer:state', st),
  onTimerCmd: (cb) => ipcRenderer.on('timer:cmd', (_e, c) => cb(c)),

  // Îlot à côté du dock
  onSide: (cb) => ipcRenderer.on('side:state', (_e, st) => cb(st)),
  sideCmd: (c) => ipcRenderer.send('side:cmd', c),
  sideWidth: (w) => ipcRenderer.send('side:width', w),

  // Dock (barre des tâches)
  onDock: (cb) => ipcRenderer.on('dock:state', (_e, st) => cb(st)),
  dockClick: (key) => ipcRenderer.send('dock:click', key),
  dockMenu: (key) => ipcRenderer.send('dock:menu', key),
  dockStart: (alt) => ipcRenderer.send('dock:start', !!alt),

  // Centre de contrôle
  onCC: (cb) => ipcRenderer.on('cc:data', (_e, d) => cb(d)),
  ccAction: (a) => ipcRenderer.send('cc:action', a),

  // Curseurs
  cursorPickImage: () => ipcRenderer.invoke('cursor:pickImage'),
  cursorImage: () => ipcRenderer.invoke('cursor:image'),

  // Lanceur d'applis
  onLauncher: (cb) => ipcRenderer.on('launcher:data', (_e, d) => cb(d)),
  launcherOpen: (id) => ipcRenderer.send('launcher:open', id),
  launcherPin: (id) => ipcRenderer.send('launcher:pin', id),
  launcherClose: () => ipcRenderer.send('launcher:close'),
  launcherStartPin: (id, how) => ipcRenderer.send('launcher:startPin', id, how),
  launcherReorder: (ids) => ipcRenderer.send('launcher:reorder', ids),
  launcherFile: (p, how) => ipcRenderer.send('launcher:file', p, how),
  launcherFolder: (which) => ipcRenderer.send('launcher:folder', which),
  launcherSetting: (id) => ipcRenderer.send('launcher:setting', id),
  launcherWeb: (q) => ipcRenderer.send('launcher:web', q),
  launcherSearch: (q) => ipcRenderer.send('launcher:search', q),
  launcherPower: (a) => ipcRenderer.send('launcher:power', a),
  onLauncherResults: (cb) => ipcRenderer.on('launcher:results', (_e, r) => cb(r)),
  onLauncherReset: (cb) => ipcRenderer.on('launcher:reset', () => cb()),
  dockSys: (what) => ipcRenderer.send('dock:sys', what),
  dockVolume: (v) => ipcRenderer.send('dock:volume', v),
  onDockSys: (cb) => ipcRenderer.on('dock:sysState', (_e, st) => cb(st)),
  onDockWidget: (cb) => ipcRenderer.on('dock:widget', (_e, w) => cb(w)),
  dockOverflow: (keys, anchor) => ipcRenderer.send('dock:overflow', keys, anchor),
  dockHover: (key, rect) => ipcRenderer.send('dock:hover', key, rect),
  dockHoverOut: () => ipcRenderer.send('dock:hoverOut'),
  dockRects: (r) => ipcRenderer.send('dock:rects', r),
  onPreview: (cb) => ipcRenderer.on('preview:data', (_e, d) => cb(d)),
  previewSlots: (slots) => ipcRenderer.send('preview:slots', slots),
  previewAction: (what, hwnd) => ipcRenderer.send('preview:action', what, hwnd),
  onDockOverflow: (cb) => ipcRenderer.on('dock:overflowItems', (_e, data) => cb(data)),
  dockWidth: (w) => ipcRenderer.send('dock:width', w),
  dockReorder: (ids) => ipcRenderer.send('dock:reorder', ids),
  dockDropFiles: (paths) => ipcRenderer.send('dock:dropFiles', paths),
  dockAddPin: () => ipcRenderer.invoke('dock:addPin'),
  dockReimport: () => ipcRenderer.send('dock:reimport'),

  // Textes copiés
  clipList: () => ipcRenderer.invoke('clip:list'),
  clipCopy: (id) => ipcRenderer.invoke('clip:copy', id),
  clipRemove: (id) => ipcRenderer.send('clip:remove', id),
  clipClear: () => ipcRenderer.send('clip:clear'),
  clipAdd: (text) => ipcRenderer.send('clip:add', text),
  onClips: (cb) => ipcRenderer.on('clip:changed', (_e, l) => cb(l)),

  // Étagère à fichiers
  pathForFile: (file) => { try { return webUtils.getPathForFile(file); } catch { return ''; } },
  shelfList: () => ipcRenderer.invoke('shelf:list'),
  shelfAdd: (paths) => ipcRenderer.invoke('shelf:add', paths),
  shelfRemove: (p) => ipcRenderer.invoke('shelf:remove', p),
  shelfClear: () => ipcRenderer.invoke('shelf:clear'),
  shelfOpen: (p) => ipcRenderer.send('shelf:open', p),
  shelfReveal: (p) => ipcRenderer.send('shelf:reveal', p),
  shelfDrag: (p) => ipcRenderer.send('shelf:drag', p),

  // Fichiers Island
  fx: (cmd, a) => ipcRenderer.invoke('fx', cmd, a),
  onFx: (ch, cb) => { if (/^fx:/.test(ch)) ipcRenderer.on(ch, (_e, d) => cb(d)); },
  fxSend: (ch) => { if (/^fx:/.test(ch)) ipcRenderer.send(ch); },
  openFiles: (p) => ipcRenderer.send('files:open', p || null),

  // Écran de verrouillage
  onLockData: (cb) => ipcRenderer.on('lock:data', (_e, d) => cb(d)),
  onLockMedia: (cb) => ipcRenderer.on('lock:media', (_e, m) => cb(m)),
  onLockMissed: (cb) => ipcRenderer.on('lock:missed', (_e, l) => cb(l)),
  onLockLeave: (cb) => ipcRenderer.on('lock:leave', () => cb()),
  lockDismiss: () => ipcRenderer.send('lock:dismiss'),
  lockMedia: (cmd) => ipcRenderer.send('lock:media', cmd),
  lockShow: () => ipcRenderer.send('lock:show'),
  lockNoCurtain: (on) => ipcRenderer.invoke('lock:nocurtain', on)
});
