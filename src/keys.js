// Lance keys.ps1 : touche Verr. Maj et signal « quelque chose a été copié »
const { spawn } = require('child_process');
const readline = require('readline');
const path = require('path');

const SCRIPT = path.join(__dirname, 'keys.ps1').replace('app.asar', 'app.asar.unpacked');

class KeyWatcher {
  constructor(onEvent, logger = console.log) {
    this.onEvent = onEvent;
    this.log = logger;
    this.proc = null;
    this.stopping = false;
  }

  start() {
    if (process.platform !== 'win32') return;
    this.proc = spawn('powershell.exe', [
      '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', SCRIPT, '-ParentPid', String(process.pid)
    ], { windowsHide: true });
    readline.createInterface({ input: this.proc.stdout }).on('line', (line) => {
      let ev;
      try { ev = JSON.parse(line); } catch { return; }
      if (ev.type === 'ready') { this.log('[clavier] actif · Verr. Maj', ev.caps ? 'activée' : 'désactivée'); return; }
      try { this.onEvent(ev); } catch (e) { this.log('[clavier] événement ignoré :', e.message); }
    });
    this.proc.stderr.on('data', (d) => this.log('[clavier]', d.toString().trim()));
    this.proc.on('exit', (code) => {
      this.proc = null;
      if (!this.stopping) {
        this.log('[clavier] arrêté (code ' + code + '), relance dans 10 s');
        setTimeout(() => this.start(), 10000);
      }
    });
  }

  stop() {
    this.stopping = true;
    if (this.proc) this.proc.kill();
  }
}

module.exports = { KeyWatcher };
