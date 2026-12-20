// Fonds animés « ambiance de la citation » (dessinés en direct, sans internet)
// IslandScene.create(canvas, mood, { scale }) → { stop() }
(function () {
  const TAU = Math.PI * 2;
  const R = (a, b) => a + Math.random() * (b - a);
  const lerp = (a, b, k) => a + (b - a) * k;

  function vgrad(c, h, stops, y0 = 0, y1 = h) {
    const g = c.createLinearGradient(0, y0, 0, y1);
    for (const [k, col] of stops) g.addColorStop(k, col);
    return g;
  }
  function glow(c, x, y, r, col, a = 1) {
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, col); g.addColorStop(1, 'rgba(0,0,0,0)');
    c.globalAlpha = a; c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2); c.globalAlpha = 1;
  }
  // Crête (collines, montagnes) : somme de sinus, remplie jusqu'en bas
  function ridge(c, w, h, base, amp, seed, col, jag = 0, shift = 0) {
    c.beginPath(); c.moveTo(0, h);
    for (let x = 0; x <= w + 8; x += 8) {
      const u = (x + shift) / w;
      let y = base - amp * (0.55 * Math.sin(u * 5.1 + seed) + 0.3 * Math.sin(u * 11.3 + seed * 2.7) + 0.15 * Math.sin(u * 23.7 + seed * 1.3));
      if (jag) y -= jag * Math.abs(Math.sin(u * 61 + seed * 4)) * Math.abs(Math.sin(u * 7 + seed));
      c.lineTo(x, y);
    }
    c.lineTo(w, h); c.closePath(); c.fillStyle = col; c.fill();
  }
  function bird(c, x, y, s, t, ph) {
    const f = Math.sin(t * 6 + ph) * 0.6;
    c.beginPath(); c.moveTo(x - s, y - s * f); c.quadraticCurveTo(x - s * 0.4, y - s * 0.2, x, y); c.quadraticCurveTo(x + s * 0.4, y - s * 0.2, x + s, y - s * f); c.stroke();
  }
  function stars(n, w, h, maxY = 1) { return Array.from({ length: n }, () => ({ x: Math.random() * w, y: Math.random() * h * maxY, r: R(0.3, 1.4), p: R(0, TAU), s: R(0.5, 2) })); }
  function drawStars(c, list, t, a = 1) {
    c.fillStyle = '#fff';
    for (const s of list) { c.globalAlpha = a * (0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * s.s + s.p))); c.beginPath(); c.arc(s.x, s.y, s.r, 0, TAU); c.fill(); }
    c.globalAlpha = 1;
  }
  const birdsInit = (n, w, h, y0, y1) => Array.from({ length: n }, () => ({ x: R(-w * 0.3, w), y: R(h * y0, h * y1), s: R(0.006, 0.012) * w, v: R(0.012, 0.03) * w, p: R(0, TAU) }));
  function drawBirds(c, list, w, t, col) {
    c.strokeStyle = col; c.lineWidth = Math.max(1, w * 0.0018); c.lineCap = 'round';
    for (const b of list) { const x = ((b.x + t * b.v) % (w * 1.4)) - w * 0.2; bird(c, x, b.y + Math.sin(t * 0.7 + b.p) * b.s, b.s, t, b.p); }
  }

  const S = {};

  // Espoir : lever de soleil sur les collines
  S.aube = {
    init: (w, h) => ({ birds: birdsInit(6, w, h, 0.22, 0.45) }),
    draw(c, w, h, t, st) {
      const hz = h * 0.68;
      const up = Math.min(1, t / 45);
      c.fillStyle = vgrad(c, h, [[0, lerp(0, 1, up) > .5 ? '#2a3d7a' : '#1b2550'], [0.4, '#6b4c9a'], [0.75, '#f08a6c'], [1, '#ffd59a']], 0, hz);
      c.fillRect(0, 0, w, h);
      const sx = w * 0.62, sy = hz + h * 0.08 - up * h * 0.2;
      glow(c, sx, sy, h * 0.9, 'rgba(255,190,120,.55)');
      glow(c, sx, sy, h * 0.25, 'rgba(255,235,180,.9)');
      c.fillStyle = '#fff3d6'; c.beginPath(); c.arc(sx, sy, h * 0.06, 0, TAU); c.fill();
      // rayons
      c.save(); c.globalCompositeOperation = 'lighter'; c.translate(sx, sy);
      for (let i = 0; i < 12; i++) {
        c.rotate(TAU / 12 + Math.sin(t * 0.05) * 0.002);
        c.fillStyle = 'rgba(255,220,160,.035)';
        c.beginPath(); c.moveTo(0, 0); c.lineTo(w * 1.2, -h * 0.05); c.lineTo(w * 1.2, h * 0.05); c.fill();
      }
      c.restore();
      ridge(c, w, h, hz + h * 0.02, h * 0.06, 1.2, '#7a4b78');
      ridge(c, w, h, hz + h * 0.1, h * 0.07, 3.4, '#4a2c5c');
      ridge(c, w, h, hz + h * 0.2, h * 0.08, 5.1, '#26173a');
      drawBirds(c, st.birds, w, t, 'rgba(40,20,50,.75)');
    }
  };

  // Sérénité : mer au crépuscule
  S.mer = {
    init: (w, h) => ({ glints: Array.from({ length: 90 }, () => ({ x: R(-1, 1), y: Math.pow(Math.random(), 1.6), p: R(0, TAU) })) }),
    draw(c, w, h, t, st) {
      const hz = h * 0.52;
      c.fillStyle = vgrad(c, h, [[0, '#0f1d45'], [0.55, '#3c5c96'], [0.85, '#e7a07e'], [1, '#ffd2a1']], 0, hz);
      c.fillRect(0, 0, w, hz + 1);
      const sx = w * 0.5, sy = hz - h * 0.03;
      glow(c, sx, sy, h * 0.55, 'rgba(255,200,150,.5)');
      c.fillStyle = '#ffe9c7'; c.beginPath(); c.arc(sx, sy, h * 0.055, 0, TAU); c.fill();
      c.fillStyle = vgrad(c, h, [[0, '#4f6fa6'], [0.35, '#1f3a6e'], [1, '#081631']], hz, h);
      c.fillRect(0, hz, w, h - hz);
      // vagues
      for (let i = 0; i < 7; i++) {
        const k = i / 6, y = hz + (h - hz) * (0.06 + k * k * 0.9), A = h * (0.004 + k * 0.022), L = w * (0.08 + k * 0.25);
        c.beginPath(); c.moveTo(0, h);
        for (let x = 0; x <= w + 10; x += 10) c.lineTo(x, y + A * Math.sin(x / L * TAU + t * (0.35 + k * 0.5) * (i % 2 ? 1 : -1)) + A * 0.4 * Math.sin(x / L * 9 + t));
        c.lineTo(w, h); c.closePath();
        c.fillStyle = `rgba(${lerp(70, 8, k) | 0},${lerp(100, 30, k) | 0},${lerp(160, 70, k) | 0},.55)`; c.fill();
      }
      // reflet du soleil
      c.save(); c.globalCompositeOperation = 'lighter';
      for (const g of st.glints) {
        const y = hz + 4 + g.y * (h - hz) * 0.9, spread = w * (0.03 + g.y * 0.2);
        const a = 0.5 + 0.5 * Math.sin(t * 2.2 + g.p);
        c.fillStyle = `rgba(255,220,170,${0.5 * a * (1 - g.y * 0.7)})`;
        c.fillRect(sx + g.x * spread, y, w * (0.012 + 0.03 * (1 - g.y)), Math.max(1, h * 0.003));
      }
      c.restore();
    }
  };

  // Persévérance : chaînes de montagnes, brume, drapeau au sommet
  S.montagne = {
    init: (w, h) => ({ mist: Array.from({ length: 7 }, () => ({ x: R(0, w), y: R(0.5, 0.8) * h, r: R(0.25, 0.5) * w, v: R(4, 12) / 1000 * w })) }),
    draw(c, w, h, t, st) {
      c.fillStyle = vgrad(c, h, [[0, '#1c2a62'], [0.5, '#7a6fb0'], [0.8, '#f2b8c0'], [1, '#fde2c8']], 0, h * 0.75);
      c.fillRect(0, 0, w, h);
      glow(c, w * 0.25, h * 0.55, h * 0.6, 'rgba(255,215,190,.45)');
      ridge(c, w, h, h * 0.52, h * 0.1, 0.7, '#a89ac8', h * 0.04);
      // la grande montagne
      const px = w * 0.58, py = h * 0.2;
      c.beginPath(); c.moveTo(w * 0.18, h); c.lineTo(px - w * 0.06, py + h * 0.1); c.lineTo(px - w * 0.025, py + h * 0.06); c.lineTo(px, py);
      c.lineTo(px + w * 0.03, py + h * 0.07); c.lineTo(px + w * 0.07, py + h * 0.05); c.lineTo(w * 1.02, h); c.closePath();
      c.fillStyle = vgrad(c, h, [[0, '#6e6aa8'], [1, '#3b3a6e']], py, h); c.fill();
      // neige
      c.beginPath(); c.moveTo(px - w * 0.045, py + h * 0.085); c.lineTo(px - w * 0.025, py + h * 0.06); c.lineTo(px, py); c.lineTo(px + w * 0.03, py + h * 0.07);
      c.lineTo(px + w * 0.012, py + h * 0.06); c.lineTo(px - w * 0.005, py + h * 0.08); c.lineTo(px - w * 0.02, py + h * 0.07); c.closePath();
      c.fillStyle = 'rgba(255,245,250,.85)'; c.fill();
      // drapeau qui flotte
      const fh = h * 0.06, fw = w * 0.03;
      c.strokeStyle = '#fff'; c.lineWidth = Math.max(1, w * 0.0015);
      c.beginPath(); c.moveTo(px, py); c.lineTo(px, py - fh); c.stroke();
      c.beginPath(); c.moveTo(px, py - fh);
      for (let k = 0; k <= 10; k++) c.lineTo(px + fw * k / 10, py - fh + Math.sin(t * 5 - k * 0.7) * fh * 0.06 * k / 10);
      for (let k = 10; k >= 0; k--) c.lineTo(px + fw * k / 10, py - fh * 0.55 + Math.sin(t * 5 - k * 0.7) * fh * 0.06 * k / 10);
      c.closePath(); c.fillStyle = '#ff5a5f'; c.fill();
      glow(c, px, py - fh * 0.8, h * 0.05, `rgba(255,255,255,${0.3 + 0.2 * Math.sin(t * 2)})`);
      for (const m of st.mist) { glow(c, (m.x + t * m.v) % (w + m.r * 2) - m.r, m.y, m.r, 'rgba(255,240,245,.22)'); }
      ridge(c, w, h, h * 0.8, h * 0.07, 2.2, '#2a2752', h * 0.02);
      ridge(c, w, h, h * 0.93, h * 0.05, 4.8, '#14132e');
    }
  };

  // Rêve : nuit étoilée, voie lactée, étoile filante
  S.nuit = {
    init(w, h) {
      const mw = Array.from({ length: 500 }, () => { const u = Math.random(), d = (Math.random() + Math.random() - 1) * 0.12; return { x: u * w, y: h * (0.75 - u * 0.6 + d), r: R(0.2, 0.9), a: R(0.2, 0.7) }; });
      const moon = document.createElement('canvas'); const mr = Math.max(8, h * 0.06) | 0; moon.width = moon.height = mr * 2 + 4;
      const m = moon.getContext('2d'); m.fillStyle = '#fff6dc'; m.beginPath(); m.arc(mr + 2, mr + 2, mr, 0, TAU); m.fill();
      m.globalCompositeOperation = 'destination-out'; m.beginPath(); m.arc(mr + 2 + mr * 0.45, mr + 2 - mr * 0.25, mr, 0, TAU); m.fill();
      return { st: stars(320, w, h, 0.85), mw, moon, shoot: null, nextShoot: 2 };
    },
    draw(c, w, h, t, st) {
      c.fillStyle = vgrad(c, h, [[0, '#02040f'], [0.6, '#0b1645'], [1, '#26306e']]);
      c.fillRect(0, 0, w, h);
      glow(c, w * 0.45, h * 0.45, h * 0.6, 'rgba(120,90,200,.18)');
      glow(c, w * 0.7, h * 0.3, h * 0.4, 'rgba(60,140,200,.12)');
      c.fillStyle = '#dfe6ff';
      for (const s of st.mw) { c.globalAlpha = s.a; c.fillRect(s.x, s.y, s.r * 1.4, s.r * 1.4); }
      c.globalAlpha = 1;
      drawStars(c, st.st, t);
      glow(c, w * 0.8, h * 0.2, h * 0.2, 'rgba(255,240,200,.25)');
      c.drawImage(st.moon, w * 0.8 - st.moon.width / 2, h * 0.2 - st.moon.height / 2);
      // étoile filante
      if (!st.shoot && t > st.nextShoot) st.shoot = { x: R(0.1, 0.7) * w, y: R(0.05, 0.3) * h, t0: t, d: R(0.8, 1.3) };
      if (st.shoot) {
        const k = (t - st.shoot.t0) / st.shoot.d;
        if (k > 1) { st.shoot = null; st.nextShoot = t + R(4, 9); }
        else {
          const x = st.shoot.x + k * w * 0.25, y = st.shoot.y + k * h * 0.15;
          const g = c.createLinearGradient(x, y, x - w * 0.08, y - h * 0.05);
          g.addColorStop(0, `rgba(255,255,255,${1 - k})`); g.addColorStop(1, 'rgba(255,255,255,0)');
          c.strokeStyle = g; c.lineWidth = Math.max(1, h * 0.004); c.beginPath(); c.moveTo(x, y); c.lineTo(x - w * 0.08, y - h * 0.05); c.stroke();
        }
      }
      ridge(c, w, h, h * 0.88, h * 0.06, 2.0, '#070a1f');
      // petite maison éclairée
      const hx = w * 0.28, hy = h * 0.86 - h * 0.06 * (0.55 * Math.sin(0.28 * 5.1 + 2) + 0.3 * Math.sin(0.28 * 11.3 + 5.4) + 0.15 * Math.sin(0.28 * 23.7 + 2.6));
      glow(c, hx, hy - h * 0.015, h * 0.05, `rgba(255,200,110,${0.45 + 0.08 * Math.sin(t * 3)})`);
      c.fillStyle = '#ffd27a'; c.fillRect(hx - h * 0.006, hy - h * 0.02, h * 0.012, h * 0.012);
    }
  };

  // Croissance : forêt, rayons de lumière, lucioles
  S.foret = {
    init(w, h) {
      const layer = (n, base, hmin, hmax) => Array.from({ length: n }, (_, i) => ({ x: (i + R(-0.3, 0.3)) / n * w * 1.05, y: base, ht: R(hmin, hmax) * h, wd: R(0.035, 0.06) * w }));
      return {
        layers: [layer(16, h * 0.78, 0.22, 0.34), layer(11, h * 0.9, 0.32, 0.48), layer(7, h * 1.02, 0.45, 0.66)],
        motes: Array.from({ length: 70 }, () => ({ x: R(0, w), y: R(0.2, 1) * h, r: R(0.6, 2.2), p: R(0, TAU), v: R(4, 14) / 1000 * h }))
      };
    },
    draw(c, w, h, t, st) {
      c.fillStyle = vgrad(c, h, [[0, '#d9efb4'], [0.35, '#6fae7c'], [0.75, '#24563f'], [1, '#0d2a20']]);
      c.fillRect(0, 0, w, h);
      // rayons
      c.save(); c.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 6; i++) {
        const x = w * (0.15 + i * 0.13) + Math.sin(t * 0.15 + i) * w * 0.02, a = 0.05 + 0.03 * Math.sin(t * 0.4 + i * 1.7);
        const g = c.createLinearGradient(x, 0, x + w * 0.25, h);
        g.addColorStop(0, `rgba(255,250,200,${a})`); g.addColorStop(1, 'rgba(255,250,200,0)');
        c.fillStyle = g; c.beginPath(); c.moveTo(x, 0); c.lineTo(x + w * 0.05, 0); c.lineTo(x + w * 0.35, h); c.lineTo(x + w * 0.2, h); c.fill();
      }
      c.restore();
      const cols = ['#3f7d5e', '#1f4a37', '#0b2219'];
      st.layers.forEach((L, li) => {
        c.fillStyle = cols[li];
        for (const tr of L) {
          const sway = Math.sin(t * 0.6 + tr.x) * tr.wd * 0.04 * (li + 1);
          c.fillRect(tr.x - tr.wd * 0.06, tr.y - tr.ht * 0.25, tr.wd * 0.12, tr.ht * 0.3);
          for (let k = 0; k < 4; k++) {
            const by = tr.y - tr.ht * (0.18 + k * 0.2), ww = tr.wd * (1 - k * 0.2);
            c.beginPath(); c.moveTo(tr.x - ww, by); c.lineTo(tr.x + sway * (k + 1), by - tr.ht * 0.32); c.lineTo(tr.x + ww, by); c.closePath(); c.fill();
          }
        }
        if (li === 0) { c.fillRect(0, h * 0.78, w, h); }
      });
      c.save(); c.globalCompositeOperation = 'lighter';
      for (const m of st.motes) {
        const y = (m.y - t * m.v) % h, yy = y < 0 ? y + h : y, x = m.x + Math.sin(t * 0.8 + m.p) * w * 0.01;
        const a = 0.4 + 0.6 * Math.max(0, Math.sin(t * 1.5 + m.p));
        glow(c, x, yy, m.r * 6, `rgba(230,255,150,${0.35 * a})`);
        c.fillStyle = `rgba(250,255,200,${a})`; c.beginPath(); c.arc(x, yy, m.r * 0.6, 0, TAU); c.fill();
      }
      c.restore();
    }
  };

  // Courage : feu, braises qui montent
  S.feu = {
    init: (w, h) => ({ e: Array.from({ length: 170 }, () => newEmber(w, h, true)) }),
    draw(c, w, h, t, st) {
      c.fillStyle = vgrad(c, h, [[0, '#0b0408'], [0.55, '#2a0b0c'], [1, '#6b1a0c']]);
      c.fillRect(0, 0, w, h);
      const f = 0.85 + 0.15 * Math.sin(t * 7) * Math.sin(t * 3.3);
      glow(c, w * 0.5, h * 1.02, h * 0.9 * f, 'rgba(255,120,40,.55)');
      glow(c, w * 0.5, h * 0.98, h * 0.35 * f, 'rgba(255,200,90,.75)');
      // flammes
      c.save(); c.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 9; i++) {
        const x = w * (0.5 + (i - 4) * 0.035), ht = h * (0.18 + 0.12 * Math.abs(Math.sin(t * (2 + i * 0.37) + i))) * (1 - Math.abs(i - 4) * 0.12);
        const g = c.createLinearGradient(0, h, 0, h - ht);
        g.addColorStop(0, 'rgba(255,170,60,.55)'); g.addColorStop(0.6, 'rgba(255,90,30,.3)'); g.addColorStop(1, 'rgba(255,60,20,0)');
        c.fillStyle = g; c.beginPath(); c.moveTo(x - w * 0.04, h);
        c.quadraticCurveTo(x - w * 0.03, h - ht * 0.5, x + Math.sin(t * 4 + i) * w * 0.015, h - ht);
        c.quadraticCurveTo(x + w * 0.03, h - ht * 0.5, x + w * 0.04, h); c.fill();
      }
      for (const e of st.e) {
        e.y -= e.v / 30; e.x += Math.sin(t * e.f + e.p) * e.wob; e.life -= 1 / 30;
        if (e.life <= 0 || e.y < -10) Object.assign(e, newEmber(w, h));
        const k = Math.max(0, e.life / e.max);
        c.fillStyle = `rgba(255,${(120 + 110 * k) | 0},${(40 + 60 * k) | 0},${k})`;
        c.beginPath(); c.arc(e.x, e.y, e.r * (0.4 + k * 0.6), 0, TAU); c.fill();
      }
      c.restore();
    }
  };
  function newEmber(w, h, any) {
    const max = R(2, 6);
    return { x: w * 0.5 + R(-0.18, 0.18) * w, y: any ? R(0.2, 1) * h : h * R(0.85, 1), v: R(0.05, 0.16) * h, r: R(0.8, 2.6) * Math.max(1, h / 400), f: R(1, 3), p: R(0, TAU), wob: R(0.2, 1), life: any ? R(0, max) : max, max };
  }

  // Résilience : pluie, mais la lumière perce
  S.pluie = {
    init: (w, h) => ({
      drops: Array.from({ length: 260 }, () => ({ x: R(-0.2, 1.1) * w, y: R(0, h), l: R(0.02, 0.05) * h, v: R(0.9, 1.4) * h, a: R(0.15, 0.45) })),
      rip: [], clouds: Array.from({ length: 8 }, () => ({ x: R(0, w), y: R(0, 0.25) * h, r: R(0.15, 0.3) * w, v: R(3, 8) / 1000 * w }))
    }),
    draw(c, w, h, t, st) {
      c.fillStyle = vgrad(c, h, [[0, '#1d2636'], [0.6, '#3d4c63'], [1, '#2a3446']]);
      c.fillRect(0, 0, w, h);
      const hope = Math.min(1, t / 30);
      glow(c, w * 0.85, h * 0.1, h * (0.6 + 0.3 * hope), `rgba(255,205,140,${0.18 + 0.3 * hope})`);
      c.save(); c.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 4; i++) {
        const g = c.createLinearGradient(w * 0.85, h * 0.1, w * (0.5 - i * 0.08), h);
        g.addColorStop(0, `rgba(255,215,160,${0.06 * hope})`); g.addColorStop(1, 'rgba(255,215,160,0)');
        c.fillStyle = g; c.beginPath(); c.moveTo(w * 0.85, h * 0.1); c.lineTo(w * (0.42 - i * 0.1), h); c.lineTo(w * (0.5 - i * 0.1), h); c.fill();
      }
      c.restore();
      for (const cl of st.clouds) glow(c, (cl.x + t * cl.v) % (w + cl.r * 2) - cl.r, cl.y, cl.r, 'rgba(20,26,38,.55)');
      ridge(c, w, h, h * 0.8, h * 0.05, 3.3, '#1f2838');
      const wy = h * 0.86;
      c.fillStyle = vgrad(c, h, [[0, '#33415a'], [1, '#141b28']], wy, h); c.fillRect(0, wy, w, h - wy);
      c.strokeStyle = 'rgba(200,215,240,.6)'; c.lineWidth = Math.max(1, h * 0.0015);
      for (const d of st.drops) {
        d.y += d.v / 30; d.x -= d.v / 30 * 0.15;
        if (d.y > wy + (h - wy) * Math.random()) {
          if (st.rip.length < 60 && Math.random() < 0.5) st.rip.push({ x: d.x, y: d.y, t0: t });
          d.y = -d.l; d.x = R(-0.1, 1.2) * w;
        }
        c.globalAlpha = d.a; c.beginPath(); c.moveTo(d.x, d.y); c.lineTo(d.x + d.l * 0.15, d.y - d.l); c.stroke();
      }
      c.globalAlpha = 1;
      st.rip = st.rip.filter((r) => t - r.t0 < 1);
      for (const r of st.rip) {
        const k = (t - r.t0);
        c.strokeStyle = `rgba(210,225,250,${0.5 * (1 - k)})`;
        c.beginPath(); c.ellipse(r.x, r.y, w * 0.02 * k + 1, h * 0.004 * k + 0.5, 0, 0, TAU); c.stroke();
      }
    }
  };

  // Avancer : la route vers l'horizon
  S.chemin = {
    init: (w, h) => ({ birds: birdsInit(4, w, h, 0.15, 0.3) }),
    draw(c, w, h, t, st) {
      const hz = h * 0.5, vx = w * 0.5;
      c.fillStyle = vgrad(c, h, [[0, '#24194a'], [0.5, '#8a4f8a'], [0.85, '#f07d5e'], [1, '#ffc57d']], 0, hz);
      c.fillRect(0, 0, w, hz + 1);
      glow(c, vx, hz, h * 0.5, 'rgba(255,190,120,.6)');
      c.fillStyle = '#ffe2b0'; c.beginPath(); c.arc(vx, hz - h * 0.01, h * 0.07, Math.PI, 0); c.fill();
      ridge(c, w, h, hz + 2, h * 0.04, 1.7, '#5e3b6b', h * 0.01);
      c.fillStyle = vgrad(c, h, [[0, '#4a3a4a'], [1, '#14231a']], hz, h); c.fillRect(0, hz, w, h - hz);
      // champs : lignes qui défilent
      c.strokeStyle = 'rgba(255,200,140,.12)'; c.lineWidth = 1;
      for (let i = 0; i < 14; i++) { const z = ((i / 14 + t * 0.04) % 1); const y = hz + (h - hz) * z * z; c.beginPath(); c.moveTo(0, y); c.lineTo(w, y); c.stroke(); }
      // la route
      const bw = w * 0.55;
      c.fillStyle = vgrad(c, h, [[0, '#6b5566'], [1, '#2a2230']], hz, h);
      c.beginPath(); c.moveTo(vx - w * 0.004, hz); c.lineTo(vx + w * 0.004, hz); c.lineTo(vx + bw, h); c.lineTo(vx - bw, h); c.closePath(); c.fill();
      // traits du milieu qui viennent vers nous
      c.fillStyle = 'rgba(255,230,180,.85)';
      for (let i = 0; i < 10; i++) {
        const z0 = ((i / 10 + t * 0.12) % 1), z1 = Math.min(1, z0 + 0.04);
        const y0 = hz + (h - hz) * z0 * z0, y1 = hz + (h - hz) * z1 * z1, w0 = w * 0.006 * z0 * z0 + 0.3, w1 = w * 0.006 * z1 * z1 + 0.3;
        c.beginPath(); c.moveTo(vx - w0, y0); c.lineTo(vx + w0, y0); c.lineTo(vx + w1, y1); c.lineTo(vx - w1, y1); c.fill();
      }
      // poteaux le long de la route
      c.fillStyle = '#120c18';
      for (let i = 0; i < 6; i++) {
        const z = ((i / 6 + t * 0.12) % 1) * 0.95 + 0.05, zz = z * z, y = hz + (h - hz) * zz;
        for (const s of [-1, 1]) { const x = vx + s * (w * 0.004 + bw * 1.25 * zz), ph = h * 0.25 * zz; c.fillRect(x - zz * w * 0.004, y - ph, Math.max(1, zz * w * 0.008), ph); }
      }
      drawBirds(c, st.birds, w, t, 'rgba(30,15,40,.7)');
    }
  };

  // Ensemble : savane au coucher du soleil
  S.savane = {
    init: (w, h) => ({
      birds: birdsInit(7, w, h, 0.15, 0.4),
      grass: Array.from({ length: 140 }, () => ({ x: R(0, w), hgt: R(0.03, 0.08) * h, p: R(0, TAU) }))
    }),
    draw(c, w, h, t, st) {
      const hz = h * 0.72;
      c.fillStyle = vgrad(c, h, [[0, '#3a1d4f'], [0.45, '#b2423f'], [0.8, '#f39a3d'], [1, '#ffd27a']], 0, hz);
      c.fillRect(0, 0, w, h);
      const sx = w * 0.42, sy = hz - h * 0.12 + Math.sin(t * 0.05) * h * 0.005;
      glow(c, sx, sy, h * 0.7, 'rgba(255,170,80,.45)');
      c.fillStyle = '#ffcb6b'; c.beginPath(); c.arc(sx, sy, h * 0.17, 0, TAU); c.fill();
      c.fillStyle = 'rgba(255,240,190,.35)'; c.beginPath(); c.arc(sx, sy, h * 0.14, 0, TAU); c.fill();
      ridge(c, w, h, hz, h * 0.015, 2.5, '#2a1018');
      const sil = '#1a0a10';
      acacia(c, w * 0.72, hz + h * 0.01, h * 0.26, w * 0.13, sil);
      acacia(c, w * 0.16, hz + h * 0.02, h * 0.17, w * 0.08, sil);
      baobab(c, w * 0.9, hz + h * 0.02, h * 0.2, sil);
      c.fillStyle = sil; c.fillRect(0, hz + h * 0.02, w, h);
      c.strokeStyle = sil; c.lineWidth = Math.max(1, w * 0.002);
      for (const g of st.grass) {
        const b = h - h * 0.02, sw = Math.sin(t * 1.2 + g.p + g.x / w * 4) * g.hgt * 0.25;
        c.beginPath(); c.moveTo(g.x, h); c.quadraticCurveTo(g.x, b - g.hgt * 0.5, g.x + sw, hz + h * 0.02 - g.hgt * 0.2); c.stroke();
      }
      drawBirds(c, st.birds, w, t, 'rgba(30,8,20,.8)');
    }
  };
  function acacia(c, x, y, ht, span, col) {
    c.fillStyle = col; c.strokeStyle = col;
    c.lineWidth = Math.max(2, span * 0.05);
    c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + span * 0.05, y - ht * 0.5, x - span * 0.02, y - ht * 0.8); c.stroke();
    c.lineWidth = Math.max(1, span * 0.025);
    c.beginPath(); c.moveTo(x + span * 0.02, y - ht * 0.5); c.quadraticCurveTo(x + span * 0.2, y - ht * 0.7, x + span * 0.32, y - ht * 0.85); c.stroke();
    c.beginPath(); c.moveTo(x, y - ht * 0.6); c.quadraticCurveTo(x - span * 0.2, y - ht * 0.75, x - span * 0.3, y - ht * 0.86); c.stroke();
    for (const [dx, dy, rx, ry] of [[0, 0.92, 0.5, 0.07], [-0.25, 0.88, 0.25, 0.05], [0.28, 0.9, 0.25, 0.05], [0.05, 0.97, 0.3, 0.04]]) {
      c.beginPath(); c.ellipse(x + span * dx, y - ht * dy, span * rx, ht * ry, 0, 0, TAU); c.fill();
    }
  }
  function baobab(c, x, y, ht, col) {
    c.fillStyle = col; c.strokeStyle = col; c.lineCap = 'round';
    c.beginPath(); c.moveTo(x - ht * 0.2, y);
    c.bezierCurveTo(x - ht * 0.24, y - ht * 0.3, x - ht * 0.1, y - ht * 0.5, x - ht * 0.1, y - ht * 0.62);
    c.lineTo(x + ht * 0.1, y - ht * 0.62);
    c.bezierCurveTo(x + ht * 0.1, y - ht * 0.5, x + ht * 0.24, y - ht * 0.3, x + ht * 0.2, y); c.fill();
    for (const [a, l] of [[-1.25, 0.42], [-0.7, 0.34], [-0.15, 0.3], [0.45, 0.36], [1.1, 0.44]]) {
      const ex = x + Math.sin(a) * ht * l, ey = y - ht * 0.6 - Math.cos(a) * ht * l * 0.55;
      c.lineWidth = Math.max(1, ht * 0.04); c.beginPath(); c.moveTo(x + Math.sin(a) * ht * 0.06, y - ht * 0.6); c.quadraticCurveTo(x + Math.sin(a) * ht * l * 0.5, y - ht * 0.66, ex, ey); c.stroke();
      c.beginPath(); c.ellipse(ex, ey - ht * 0.02, ht * 0.07, ht * 0.035, 0, 0, TAU); c.fill();
    }
  }

  // Savoir : l'espace, une planète à anneaux
  S.cosmos = {
    init: (w, h) => ({ st: Array.from({ length: 380 }, () => ({ a: R(0, TAU), d: Math.sqrt(Math.random()) * Math.hypot(w, h) * 0.6, r: R(0.3, 1.5), p: R(0, TAU), s: R(0.5, 2) })) }),
    draw(c, w, h, t, st) {
      c.fillStyle = '#03030f'; c.fillRect(0, 0, w, h);
      c.save(); c.globalCompositeOperation = 'lighter';
      glow(c, w * (0.3 + 0.03 * Math.sin(t * 0.05)), h * 0.35, h * 0.7, 'rgba(120,50,170,.35)');
      glow(c, w * 0.55, h * (0.6 + 0.03 * Math.cos(t * 0.04)), h * 0.6, 'rgba(30,100,170,.3)');
      glow(c, w * 0.15, h * 0.8, h * 0.4, 'rgba(20,160,150,.18)');
      c.restore();
      const cx = w * 0.5, cy = h * 0.5, rot = t * 0.01;
      c.fillStyle = '#fff';
      for (const s of st.st) {
        const a = s.a + rot, x = cx + Math.cos(a) * s.d, y = cy + Math.sin(a) * s.d;
        c.globalAlpha = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * s.s + s.p)); c.beginPath(); c.arc(x, y, s.r, 0, TAU); c.fill();
      }
      c.globalAlpha = 1;
      // planète
      const px = w * 0.74, py = h * 0.62, pr = h * 0.2, tilt = -0.35;
      const ring = (front) => {
        c.save(); c.translate(px, py); c.rotate(tilt);
        c.beginPath(); c.ellipse(0, 0, pr * 1.9, pr * 0.45, 0, front ? 0 : Math.PI, front ? Math.PI : TAU);
        c.strokeStyle = 'rgba(230,200,160,.55)'; c.lineWidth = pr * 0.12; c.stroke();
        c.strokeStyle = 'rgba(255,230,200,.3)'; c.lineWidth = pr * 0.04; c.beginPath(); c.ellipse(0, 0, pr * 1.6, pr * 0.37, 0, front ? 0 : Math.PI, front ? Math.PI : TAU); c.stroke();
        c.restore();
      };
      ring(false);
      const g = c.createRadialGradient(px - pr * 0.4, py - pr * 0.4, pr * 0.1, px, py, pr);
      g.addColorStop(0, '#f6c98f'); g.addColorStop(0.6, '#c8794f'); g.addColorStop(1, '#4a1f2e');
      c.fillStyle = g; c.beginPath(); c.arc(px, py, pr, 0, TAU); c.fill();
      c.save(); c.beginPath(); c.arc(px, py, pr, 0, TAU); c.clip();
      c.globalAlpha = 0.15; c.fillStyle = '#fff';
      for (let i = -3; i <= 3; i++) c.fillRect(px - pr, py + i * pr * 0.22 + Math.sin(t * 0.2 + i) * 2, pr * 2, pr * 0.05);
      c.restore(); c.globalAlpha = 1;
      ring(true);
      // lune en orbite
      const oa = t * 0.25, ox = px + Math.cos(oa) * pr * 2.6, oy = py + Math.sin(oa) * pr * 0.7;
      const behind = Math.sin(oa) < 0;
      if (!behind || Math.hypot(ox - px, oy - py) > pr) { c.fillStyle = '#d8dcef'; c.beginPath(); c.arc(ox, oy, pr * 0.12, 0, TAU); c.fill(); }
    }
  };

  function create(canvas, mood, opts = {}) {
    const scene = S[mood] || S.nuit;
    const c = canvas.getContext('2d');
    const scale = opts.scale || 1;
    let w = 0, h = 0, st = null, raf = 0, last = 0, stopped = false;
    const t0 = performance.now();
    function size() {
      const r = canvas.getBoundingClientRect();
      const nw = Math.max(40, Math.round(r.width * (window.devicePixelRatio || 1) * scale));
      const nh = Math.max(30, Math.round(r.height * (window.devicePixelRatio || 1) * scale));
      if (nw !== w || nh !== h) { w = canvas.width = nw; h = canvas.height = nh; st = scene.init(w, h); }
    }
    function frame(now) {
      if (stopped) return;
      raf = requestAnimationFrame(frame);
      if (now - last < (opts.fps ? 1000 / opts.fps : 33)) return;
      last = now;
      size();
      try { scene.draw(c, w, h, (now - t0) / 1000 + (opts.offset || 0), st); } catch (e) { console.error(e); stopped = true; }
    }
    raf = requestAnimationFrame(frame);
    return { stop() { stopped = true; cancelAnimationFrame(raf); }, mood, drawAt(sec) { size(); scene.draw(c, w, h, sec, st); } };
  }
  window.IslandScene = { create, moods: Object.keys(S) };
})();
