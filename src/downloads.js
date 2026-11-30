// Surveille le dossier Téléchargements :
// - téléchargement en cours (fichiers .crdownload, .part…) -> taille et vitesse
// - fichier terminé ou reçu -> notification dans la pilule
const fs = require('fs');
const path = require('path');

const TEMP = /\.(crdownload|part|partial|download|opdownload|!ut)$/i;
// Un fichier temporaire qui ne grossit plus depuis 12 s n'est plus un téléchargement actif
// (téléchargement abandonné, en pause, ou resté dans le dossier)
const STALE_MS = 12000;
const IGNORE = /^(desktop\.ini|thumbs\.db)$|^~\$|^\.|\.tmp$/i;

class DownloadWatcher {
  constructor(dir, onEvent, logger = console.log) {
    this.dir = dir;
    this.onEvent = onEvent;
    this.log = logger;
    this.known = new Map();     // nom -> taille (fichiers terminés)
    this.temps = new Map();     // nom temporaire -> { size, at, speed, first }
    this.lastTempAt = 0;        // dernier moment où un téléchargement était en cours
    this.timer = null;
    this.watcher = null;
    this.scanTimer = null;
  }

  start() {
    if (!this.dir || !fs.existsSync(this.dir)) { this.log('[téléch.] dossier introuvable :', this.dir); return; }
    for (const e of this.list()) {
      if (TEMP.test(e.name)) this.temps.set(e.name, { size: e.size, at: Date.now(), speed: 0, changedAt: 0 });
      else this.known.set(e.name, e.size);
    }
    try {
      this.watcher = fs.watch(this.dir, () => this.schedule());
    } catch (err) { this.log('[téléch.] surveillance impossible :', err.message); }
    // Filet de sécurité : un tour toutes les 3 s (1 s pendant un téléchargement)
    this.ticks = 0;
    this.timer = setInterval(() => {
      this.ticks++;
      const busy = [...this.temps.values()].some((t) => Date.now() - t.changedAt < STALE_MS);
      if (busy || this.ticks % 3 === 0) this.scan();
    }, 1000);
    this.log('[téléch.] surveillance de', this.dir);
  }

  stop() {
    if (this.watcher) this.watcher.close();
    clearInterval(this.timer);
  }

  schedule() {
    clearTimeout(this.scanTimer);
    this.scanTimer = setTimeout(() => this.scan(), 250);
  }

  list() {
    let names = [];
    try { names = fs.readdirSync(this.dir); } catch { return []; }
    const out = [];
    for (const name of names) {
      if (IGNORE.test(name)) continue;
      try {
        const st = fs.statSync(path.join(this.dir, name));
        if (st.isFile()) out.push({ name, size: st.size });
      } catch { /* fichier en cours de renommage */ }
    }
    return out;
  }

  // Nom lisible d'un fichier temporaire
  static display(name) {
    const base = name.replace(TEMP, '');
    return /^(unconfirmed|non confirmé)\s*\d+$/i.test(base) ? 'Téléchargement…' : base;
  }

  scan() {
    const now = Date.now();
    const entries = this.list();
    const seenTemps = new Set();

    for (const e of entries) {
      if (TEMP.test(e.name)) {
        seenTemps.add(e.name);
        const prev = this.temps.get(e.name);
        if (!prev) {
          this.temps.set(e.name, { size: e.size, at: now, speed: 0, changedAt: now });   // nouveau : actif
        } else if (e.size !== prev.size) {
          const dt = (now - prev.at) / 1000;
          const inst = dt > 0 ? (e.size - prev.size) / dt : 0;
          prev.speed = prev.speed ? prev.speed * 0.6 + inst * 0.4 : inst;   // vitesse lissée
          prev.size = e.size;
          prev.at = now;
          prev.changedAt = now;
        }
      }
    }
    // Téléchargements disparus (terminés ou annulés)
    for (const name of [...this.temps.keys()]) if (!seenTemps.has(name)) this.temps.delete(name);

    // Progression : seulement les téléchargements qui avancent vraiment
    const active = [...this.temps].filter(([, t]) => now - t.changedAt < STALE_MS);
    if (active.length) {
      this.lastTempAt = now;
      let best = null;
      for (const [name, t] of active) if (!best || t.size > best.size) best = { name, ...t };
      // Vitesse : retombe à 0 si le fichier n'a pas bougé depuis 3 s
      const speed = now - best.changedAt > 3000 ? 0 : Math.max(0, best.speed || 0);
      this.onEvent({
        type: 'progress',
        name: DownloadWatcher.display(best.name),
        size: best.size,
        speed,
        count: active.length
      });
      this.wasActive = true;
    } else if (this.wasActive) {
      this.wasActive = false;
      this.onEvent({ type: 'idle' });
    }

    // Nouveaux fichiers terminés
    for (const e of entries) {
      if (TEMP.test(e.name)) continue;
      const before = this.known.get(e.name);
      this.known.set(e.name, e.size);
      if (e.size === 0) continue;                       // Firefox crée d'abord un fichier vide
      if (before !== undefined && before > 0) continue; // déjà connu
      const viaBrowser = now - this.lastTempAt < 15000;
      this.onEvent({
        type: 'done',
        kind: viaBrowser ? 'download' : 'received',
        name: e.name,
        path: path.join(this.dir, e.name),
        size: e.size
      });
    }
    // Fichiers supprimés : on les oublie
    const names = new Set(entries.map((e) => e.name));
    for (const n of [...this.known.keys()]) if (!names.has(n)) this.known.delete(n);
  }
}

module.exports = { DownloadWatcher };
