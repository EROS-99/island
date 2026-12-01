// Lance media.ps1 en arrière-plan et relaie l'état de la musique
const { spawn } = require('child_process');
const readline = require('readline');
const path = require('path');

const SCRIPT = path.join(__dirname, 'media.ps1').replace('app.asar', 'app.asar.unpacked');
const COMMANDS = new Set(['toggle', 'next', 'prev', 'stop']);

class MediaBridge {
  constructor(onUpdate, logger = console.log) {
    this.onUpdate = onUpdate;
    this.out = logger;
    this.proc = null;
    this.stopping = false;
  }

  start() {
    if (process.platform !== 'win32') return;
    this.proc = spawn('powershell.exe', [
      '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', SCRIPT
    ], { windowsHide: true });

    readline.createInterface({ input: this.proc.stdout }).on('line', (line) => {
      let state;
      try { state = JSON.parse(line); } catch { return; /* ligne incomplète */ }
      try { this.log(state); this.onUpdate(state); } catch (e) { this.out('[media] événement ignoré :', e.message); }
    });
    this.proc.stderr.on('data', (d) => this.out('[media]', d.toString().trim()));

    // Redémarre le pont s'il plante
    this.proc.on('exit', (code) => {
      this.proc = null;
      if (!this.stopping) {
        this.out('[media] arrêté (code ' + code + '), relance dans 3 s');
        setTimeout(() => this.start(), 3000);
      }
    });
  }

  // Affiche dans le terminal les changements (utile pour le diagnostic)
  log(st) {
    if (st.error) this.out('[media] erreur :', st.error);
    if (!st.active) {
      const why = st.hidden === 'stop' ? 'none-stop' : st.hidden === 'silence' ? 'none-silence' : 'none';
      if (this.last !== why) this.out(why === 'none-stop' ? '[media] musique arrêtée depuis Island'
        : why === 'none-silence' ? '[media] musique cachée : « en lecture » mais aucun son depuis 60 s'
        : '[media] aucune musique');
      this.last = why; return;
    }
    if (st.silent >= 10 && this.lastSilent !== st.key) { this.lastSilent = st.key; this.out('[media] aucun son depuis 10 s : affichée en pause'); }
    const sig = `${st.app} | ${st.status} | ${st.title} — ${st.artist}`;
    if (sig !== this.last) {
      this.last = sig;
      this.out(`[media] ${sig} | position ${Math.round(st.position)}s / durée ${Math.round(st.duration)}s`);
    }
    if (st.thumb) this.out('[media] pochette mise à jour (' + Math.round(st.thumb.length / 1024) + ' Ko)');
  }

  send(cmd) {
    if (this.proc && COMMANDS.has(cmd)) this.proc.stdin.write(cmd + '\n');
  }

  stop() {
    this.stopping = true;
    if (this.proc) this.proc.kill();
  }
}

module.exports = { MediaBridge };
