// ============================================================
//  Fond animé d'inactivité de la pilule
// ============================================================
// Concept : l'image de ton choix qui zoome et glisse lentement (effet Ken Burns),
// avec la vraie météo par-dessus : pluie, orage, nuages, brouillard, soleil, étoiles.
// Sans image choisie : un ciel dont la couleur suit l'heure de la journée.
//
// La pilule appelle :
//   IslandIdle.start({ slot, bg, image, weather, effects })  quand rien ne se passe
//   IslandIdle.update({ image, weather, effects })           si la météo ou l'image change
//   IslandIdle.stop()                                          dès qu'il se passe quelque chose
// `bg` couvre toute la pilule (derrière l'heure), `slot` est un petit emplacement libre.
// `weather` = { code, day } (codes météo Open-Meteo).
// `focus` = { x, y, zoom } : partie de l'image choisie dans les paramètres (centre 0..1 + zoom 1..4).

(function () {
  let st = null;   // état de l'animation en cours

  // Type d'effet selon le code météo
  function kindOf(w) {
    if (!w || w.code === undefined) return 'none';
    const c = w.code;
    if ([95, 96, 99].includes(c)) return 'storm';
    if ([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82].includes(c)) return 'rain';
    if ([71, 73, 75, 77, 85, 86].includes(c)) return 'snow';
    if ([45, 48].includes(c)) return 'fog';
    if ([2, 3].includes(c)) return w.day ? 'clouds' : 'cloudy-night';
    return w.day ? 'sun' : 'stars';
  }

  // Ciel par défaut (sans image) selon l'heure
  function skyColors() {
    const h = new Date().getHours() + new Date().getMinutes() / 60;
    if (h < 5.5 || h >= 20) return ['#0b1a33', '#1c2f55'];      // nuit
    if (h < 7.5) return ['#f0997b', '#7f77dd'];                  // lever
    if (h < 17) return ['#378add', '#85b7eb'];                   // jour
    if (h < 19) return ['#ef9f27', '#d85a30'];                   // fin d'après-midi
    return ['#993c1d', '#3c3489'];                               // coucher
  }

  // Partie de l'image visible : même calcul que l'éditeur des paramètres.
  // R = largeur/hauteur de l'image, A = largeur/hauteur de la pilule.
  function region(R, A, f) {
    const z = Math.max(1, Math.min(4, (f && f.zoom) || 1));
    let w = 1, h = 1;
    if (R >= A) w = A / R; else h = R / A;
    w /= z; h /= z;
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    const cx = clamp(f && Number.isFinite(f.x) ? f.x : 0.5, w / 2, 1 - w / 2);
    const cy = clamp(f && Number.isFinite(f.y) ? f.y : 0.5, h / 2, 1 - h / 2);
    return { w, h, cx, cy };
  }

  // Place l'image pour que la pilule montre exactement la partie choisie
  function layoutImage() {
    const img = st && st.img;
    if (!img || !img.naturalWidth) return;
    const Pw = st.bg.clientWidth, Ph = st.bg.clientHeight;
    if (!Pw || !Ph) return;
    const key = `${Pw}x${Ph}|${JSON.stringify(st.focus || {})}|${img.src.length}`;
    if (key === st.layoutKey) return;
    st.layoutKey = key;
    const R = img.naturalWidth / img.naturalHeight;
    const r = region(R, Pw / Ph, st.focus);
    const Dw = Pw / r.w;
    const Dh = Dw / R;
    img.style.width = Dw + 'px';
    img.style.height = Dh + 'px';
    img.style.left = (-(r.cx - r.w / 2) * Dw) + 'px';
    img.style.top = (-(r.cy - r.h / 2) * Dh) + 'px';
  }

  function buildBackground() {
    const { bg, image } = st;
    bg.textContent = '';
    st.img = null;
    st.layoutKey = '';
    if (image) {
      // Le cadre "kb" bouge (zoom lent depuis un point qui se déplace) : jamais de bord vide
      const kb = document.createElement('div');
      kb.className = 'idle-kb';
      const img = document.createElement('img');
      img.className = 'idle-photo';
      img.alt = '';
      img.onload = layoutImage;
      img.src = image;
      kb.appendChild(img);
      bg.appendChild(kb);
      st.img = img;
    } else {
      const sky = document.createElement('div');
      sky.className = 'idle-img idle-sky';
      const [a, b] = skyColors();
      sky.style.background = `linear-gradient(100deg, ${a}, ${b})`;
      bg.appendChild(sky);
    }
    const shade = document.createElement('div');
    shade.className = 'idle-shade';
    bg.appendChild(shade);
    const cv = document.createElement('canvas');
    cv.className = 'idle-fx';
    bg.appendChild(cv);
    st.canvas = cv;
    st.ctx = cv.getContext('2d');
    st.particles = null;
  }

  // ---------- Effets météo (dessinés sur le canvas) ----------
  function resize() {
    const { canvas, bg } = st;
    const r = window.devicePixelRatio || 1;
    const w = Math.max(1, Math.round(bg.clientWidth * r));
    const h = Math.max(1, Math.round(bg.clientHeight * r));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; st.particles = null; }
    return { w, h, r };
  }

  function initParticles(kind, w, h, r) {
    const rnd = (a, b) => a + Math.random() * (b - a);
    const p = [];
    if (kind === 'rain' || kind === 'storm') {
      for (let i = 0; i < 70; i++) p.push({ x: rnd(0, w), y: rnd(0, h), v: rnd(2.5, 4.5) * r, l: rnd(5, 10) * r });
    } else if (kind === 'snow') {
      for (let i = 0; i < 40; i++) p.push({ x: rnd(0, w), y: rnd(0, h), v: rnd(0.3, 0.8) * r, s: rnd(1, 2.2) * r, o: rnd(0, 6) });
    } else if (kind === 'stars' || kind === 'cloudy-night') {
      for (let i = 0; i < 30; i++) p.push({ x: rnd(0, w), y: rnd(0, h), s: rnd(0.5, 1.3) * r, o: rnd(0, 6), sp: rnd(0.01, 0.03) });
    }
    if (kind === 'clouds' || kind === 'cloudy-night' || kind === 'fog') {
      const n = kind === 'fog' ? 4 : 5;
      for (let i = 0; i < n; i++) {
        p.push({ cloud: true, x: rnd(-0.2, 1) * w, y: rnd(0.1, 0.9) * h, rx: rnd(0.12, 0.25) * w, ry: rnd(0.35, 0.7) * h, v: rnd(0.08, 0.2) * r });
      }
    }
    return p;
  }

  // Économe : 30 images/s au plus, rien du tout quand il n'y a pas d'effet météo à animer
  // (l'image de fond bouge en CSS, sans calcul), et pause quand la pilule n'est pas visible.
  let lastDraw = 0;
  function drawFrame(now) {
    if (!st) return;
    st.raf = 0;
    if (document.hidden) return;                       // reprend avec « visibilitychange »
    const kind = st.effects ? kindOf(st.weather) : 'none';
    if (kind === 'none') {
      const { w, h } = resize();
      layoutImage();
      st.ctx.clearRect(0, 0, w, h);
      return;                                          // plus de boucle : rien ne bouge sur la toile
    }
    st.raf = requestAnimationFrame(drawFrame);
    if (now && now - lastDraw < 32) return;            // ~30 images par seconde
    lastDraw = now || 0;
    const { w, h, r } = resize();
    layoutImage();
    const g = st.ctx;
    g.clearRect(0, 0, w, h);
    if (!st.particles || st.kind !== kind) { st.particles = initParticles(kind, w, h, r); st.kind = kind; st.flash = 0; }
    const t = performance.now() / 1000;

    for (const q of st.particles) {
      if (q.cloud) {
        q.x += q.v;
        if (q.x - q.rx > w) q.x = -q.rx;
        const grad = g.createRadialGradient(q.x, q.y, 0, q.x, q.y, q.rx);
        const a = kind === 'fog' ? 0.22 : kind === 'cloudy-night' ? 0.16 : 0.3;
        grad.addColorStop(0, `rgba(255,255,255,${a})`);
        grad.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = grad;
        g.beginPath();
        g.ellipse(q.x, q.y, q.rx, q.ry, 0, 0, Math.PI * 2);
        g.fill();
      }
    }

    if (kind === 'rain' || kind === 'storm') {
      g.strokeStyle = 'rgba(200,225,255,0.55)';
      g.lineWidth = 1.2 * r;
      g.beginPath();
      for (const d of st.particles) {
        g.moveTo(d.x, d.y);
        g.lineTo(d.x - 1.5 * r, d.y + d.l);
        d.y += d.v;
        d.x -= 0.4 * r;
        if (d.y > h) { d.y = -d.l; d.x = Math.random() * (w + 20); }
      }
      g.stroke();
      if (kind === 'storm') {
        if (st.flash <= 0 && Math.random() < 0.004) st.flash = 1;
        if (st.flash > 0) {
          g.fillStyle = `rgba(255,255,255,${st.flash * 0.45})`;
          g.fillRect(0, 0, w, h);
          st.flash -= 0.06;
        }
      }
    } else if (kind === 'snow') {
      g.fillStyle = 'rgba(255,255,255,0.85)';
      for (const f of st.particles) {
        g.beginPath();
        g.arc(f.x + Math.sin(t + f.o) * 2 * r, f.y, f.s, 0, Math.PI * 2);
        g.fill();
        f.y += f.v;
        if (f.y > h) { f.y = -4; f.x = Math.random() * w; }
      }
    } else if (kind === 'stars' || kind === 'cloudy-night') {
      for (const s of st.particles) {
        if (s.cloud) continue;
        const a = 0.25 + 0.6 * (0.5 + 0.5 * Math.sin(t * 2 + s.o));
        g.fillStyle = `rgba(255,255,255,${a})`;
        g.beginPath();
        g.arc(s.x, s.y, s.s, 0, Math.PI * 2);
        g.fill();
      }
    } else if (kind === 'sun') {
      // Reflet de soleil qui glisse doucement
      const x = w * (0.75 + 0.12 * Math.sin(t * 0.25));
      const glow = g.createRadialGradient(x, -h * 0.2, 0, x, -h * 0.2, h * 1.6);
      glow.addColorStop(0, 'rgba(255,236,170,0.55)');
      glow.addColorStop(0.4, 'rgba(255,220,140,0.18)');
      glow.addColorStop(1, 'rgba(255,220,140,0)');
      g.fillStyle = glow;
      g.fillRect(0, 0, w, h);
    }
  }

  // La nuit, l'image est assombrie pour faire ressortir les étoiles
  function applyNight() {
    st.bg.classList.toggle('night', !!(st.weather && st.weather.day === false));
  }

  document.addEventListener('visibilitychange', () => { if (st && !document.hidden && !st.raf) st.raf = requestAnimationFrame(drawFrame); });
  // Relance le dessin après un changement (météo, image, cadrage)
  function kick() { if (st && !st.raf) st.raf = requestAnimationFrame(drawFrame); }

  window.IslandIdle = {
    start(opts) {
      if (st) this.stop(true);
      st = { ...opts, effects: opts.effects !== false };
      buildBackground();
      applyNight();
      st.bg.classList.add('on');
      st.raf = requestAnimationFrame(drawFrame);
      // La pilule change de taille : on recadre l'image une fois (pas en boucle)
      try { st.ro = new ResizeObserver(kick); st.ro.observe(st.bg); } catch { }
    },

    update(opts) {
      if (!st) return;
      const imageChanged = 'image' in opts && opts.image !== st.image;
      Object.assign(st, opts);
      if (imageChanged) buildBackground();
      applyNight();
      kick();
    },

    stop(immediate) {
      if (!st) return;
      const { bg, raf } = st;
      cancelAnimationFrame(raf);
      try { if (st.ro) st.ro.disconnect(); } catch { }
      bg.classList.remove('on');
      const old = st;
      st = null;
      // On vide après le fondu
      setTimeout(() => { if (!st) bg.textContent = ''; }, immediate ? 0 : 800);
      void old;
    }
  };
})();
