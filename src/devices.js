// Lance devices.ps1 et relaie les événements appareils / réseau
const { spawn } = require('child_process');
const readline = require('readline');
const path = require('path');

const SCRIPT = path.join(__dirname, 'devices.ps1').replace('app.asar', 'app.asar.unpacked');

class DeviceWatcher {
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
      if (ev.type === 'ready') {
        this.log('[appareils] surveillance active', ev.events ? '(événements Windows)' : '(vérification régulière)',
          '· réseaux :', (ev.networks || []).join(', ') || 'aucun');
        return;
      }
      if (ev.type === 'error') { this.log('[appareils] erreur :', ev.message); return; }
      if (ev.type === 'netstate') {
        const list = (ev.list || []).filter((n) => n && typeof n === 'object');
        const sig = list.map((n) => `${n.type}:${n.name}:${n.internet ? 'internet' : 'local'}`).join(', ');
        if (sig !== this.lastNet) { this.lastNet = sig; this.log('[appareils] réseau :', sig || 'aucun réseau détecté'); }
        ev.list = list;
      } else this.log('[appareils]', ev.type, ev.action, ev.kind || ev.net || '', '-', ev.name || '');
      this.onEvent(ev);
    });
    this.proc.stderr.on('data', (d) => this.log('[appareils]', d.toString().trim()));
    this.proc.on('exit', (code) => {
      this.proc = null;
      if (!this.stopping) {
        this.log('[appareils] arrêté (code ' + code + '), relance dans 10 s');
        setTimeout(() => this.start(), 10000);
      }
    });
  }

  stop() {
    this.stopping = true;
    if (this.proc) this.proc.kill();
  }
}

module.exports = { DeviceWatcher };
