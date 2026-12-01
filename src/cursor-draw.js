// Dessin des curseurs Island (partagé par la page Paramètres et le générateur de fichiers).
// Tout est dessiné en vectoriel sur une grille de 32 unités, puis mis à la taille voulue :
// les curseurs restent nets à toutes les tailles.
(function (global) {
  'use strict';

  // Rôles de Windows (clé du registre -> rôle Island)
  const REG = {
    Arrow: 'arrow', Help: 'help', AppStarting: 'working', Wait: 'busy', Crosshair: 'precision', IBeam: 'text',
    NWPen: 'pen', No: 'no', SizeNS: 'ns', SizeWE: 'we', SizeNWSE: 'nwse', SizeNESW: 'nesw', SizeAll: 'move',
    UpArrow: 'up', Hand: 'hand', Pin: 'pin', Person: 'person'
  };
  const ROLES = ['arrow', 'hand', 'text', 'busy', 'working', 'help', 'no', 'precision', 'move', 'ns', 'we', 'nwse', 'nesw', 'up', 'pen', 'pin', 'person'];
  const LABELS = {
    arrow: 'Normal', hand: 'Lien', text: 'Texte', busy: 'Occupé', working: 'En arrière-plan', help: 'Aide', no: 'Non disponible',
    precision: 'Précision', move: 'Déplacer', ns: 'Vertical', we: 'Horizontal', nwse: 'Diagonale 1', nesw: 'Diagonale 2',
    up: 'Autre', pen: 'Écriture', pin: 'Lieu', person: 'Personne'
  };
  const THEMES = {
    blob: { name: 'Bulle', color: '#5ad41e', mascot: true },
    ghost: { name: 'Fantôme', color: '#a78bfa', mascot: true },
    cat: { name: 'Chaton', color: '#ffa646', mascot: true },
    neon: { name: 'Néon', color: '#64d2ff' },
    candy: { name: 'Bonbon', color: '#ff6fae' },
    flame: { name: 'Flammes', color: '#d4213d', dark: true },
    shadow: { name: 'Ombre', color: '#9b5cff', dark: true },
    rolled: { name: 'Roulé', color: '#8aa64a' },
    custom: { name: 'Mon image', color: '#64d2ff' }
  };

  // ---------- Couleurs ----------
  function rgb(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex || '') || [0, '64d2ff'];
    const n = parseInt(m[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  // amt > 0 : plus clair, < 0 : plus foncé
  function shade(hex, amt) {
    const c = rgb(hex).map((v) => Math.round(amt >= 0 ? v + (255 - v) * amt : v * (1 + amt)));
    return `rgb(${c[0]},${c[1]},${c[2]})`;
  }
  const pal = (color) => ({ main: color, light: shade(color, 0.45), dark: shade(color, -0.55), mid: shade(color, -0.2) });

  // ---------- Formes de base ----------
  function rr(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  function poly(ctx, pts) { ctx.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]); ctx.closePath(); }

  // Style « autocollant » : bord sombre, liseré blanc, puis remplissage (qui recouvre les traits intérieurs)
  function sticker(ctx, shape, fill, edge, opt = {}) {
    const w = opt.w || 1;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath(); shape(ctx);
    ctx.strokeStyle = edge; ctx.lineWidth = 3.4 * w; ctx.stroke();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.2 * w; ctx.stroke();
    ctx.fillStyle = fill; ctx.fill();
  }
  function grad(ctx, x0, y0, x1, y1, a, b) { const g = ctx.createLinearGradient(x0, y0, x1, y1); g.addColorStop(0, a); g.addColorStop(1, b); return g; }

  const ARROW = [[2, 2], [2, 25], [7.6, 19.6], [11.6, 28.6], [15.6, 26.8], [11.8, 18.2], [19.4, 18.2]];

  // ---------- Pointeurs principaux par thème ----------
  // f : avancement de l'animation (0 à 1), blink : 0 ouvert, 0.5 mi-clos, 1 fermé
  function eyes(ctx, list, color, blink, look) {
    for (const [x, y, r] of list) {
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = '#fff'; ctx.fill();
      ctx.lineWidth = 0.7; ctx.strokeStyle = 'rgba(0,0,0,.55)'; ctx.stroke();
      if (blink < 1) {
        ctx.beginPath(); ctx.arc(x + look[0] * r * 0.35, y + look[1] * r * 0.35, r * 0.5, 0, Math.PI * 2);
        ctx.fillStyle = '#1b1b22'; ctx.fill();
        ctx.beginPath(); ctx.arc(x + look[0] * r * 0.35 - r * 0.18, y + look[1] * r * 0.35 - r * 0.2, r * 0.17, 0, Math.PI * 2);
        ctx.fillStyle = '#fff'; ctx.fill();
      }
      if (blink > 0) {
        // Paupière qui descend
        ctx.save();
        ctx.beginPath(); ctx.arc(x, y, r + 0.05, 0, Math.PI * 2); ctx.clip();
        ctx.fillStyle = color;
        ctx.fillRect(x - r - 1, y - r - 1, 2 * r + 2, (2 * r + 2) * Math.min(1, blink));
        ctx.restore();
        if (blink >= 1) {
          ctx.beginPath(); ctx.moveTo(x - r * 0.75, y + 0.2); ctx.quadraticCurveTo(x, y + r * 0.55, x + r * 0.75, y + 0.2);
          ctx.strokeStyle = 'rgba(0,0,0,.6)'; ctx.lineWidth = 0.8; ctx.stroke();
        }
      }
    }
  }

  function blobShape(ctx) {
    ctx.moveTo(2, 2);
    ctx.quadraticCurveTo(9.5, 2.6, 14.5, 4.6);
    ctx.bezierCurveTo(20, 2.4, 26.5, 5, 25.2, 10.6);
    ctx.bezierCurveTo(29.6, 12.8, 29.4, 19, 24.6, 19.4);
    ctx.bezierCurveTo(25.6, 24.6, 19.6, 27, 16.8, 23.2);
    ctx.bezierCurveTo(13.6, 27.6, 6.6, 26.2, 7.8, 20.8);
    ctx.bezierCurveTo(3.6, 19.6, 3, 14.6, 5.2, 11.6);
    ctx.quadraticCurveTo(3, 7.4, 2, 2);
    ctx.closePath();
  }
  function drawBlob(ctx, color, blink) {
    const p = pal(color);
    const g = ctx.createRadialGradient(12, 9, 1, 15, 14, 15);
    g.addColorStop(0, p.light); g.addColorStop(0.55, color); g.addColorStop(1, p.mid);
    sticker(ctx, blobShape, g, p.dark);
    // reflet
    ctx.beginPath(); ctx.ellipse(8.6, 7.4, 2.2, 1.1, -0.6, 0, Math.PI * 2); ctx.fillStyle = 'rgba(255,255,255,.55)'; ctx.fill();
    eyes(ctx, [[12.6, 11, 3.5], [19.4, 12.6, 3.5]], color, blink, [-0.8, -0.7]);
    // petit sourire
    ctx.beginPath(); ctx.moveTo(14.6, 18.6); ctx.quadraticCurveTo(16.4, 20.4, 18.4, 18.8);
    ctx.strokeStyle = p.dark; ctx.lineWidth = 0.9; ctx.lineCap = 'round'; ctx.stroke();
  }

  function ghostShape(phase) {
    return (ctx) => {
      ctx.moveTo(2, 2);
      ctx.quadraticCurveTo(8, 2.6, 13, 4.2);
      ctx.bezierCurveTo(22, 2.6, 27, 9.6, 26.2, 16.6);
      ctx.lineTo(26.2, 24.6);
      // bas ondulé (bouge avec l'animation)
      const xs = [26.2, 22.6, 19, 15.4, 11.8, 8.4];
      for (let i = 1; i < xs.length; i++) {
        const up = (i + phase) % 2 === 0;
        ctx.quadraticCurveTo((xs[i - 1] + xs[i]) / 2, up ? 23 : 28.4, xs[i], 25.4);
      }
      ctx.bezierCurveTo(7, 20, 6.4, 14, 7, 10.4);
      ctx.quadraticCurveTo(4.2, 6.6, 2, 2);
      ctx.closePath();
    };
  }
  function drawGhost(ctx, color, blink, phase) {
    const p = pal(color);
    sticker(ctx, ghostShape(phase), grad(ctx, 8, 4, 22, 28, '#ffffff', shade(color, 0.72)), p.dark);
    ctx.beginPath(); ctx.ellipse(10.4, 8, 2, 1, -0.6, 0, Math.PI * 2); ctx.fillStyle = 'rgba(255,255,255,.9)'; ctx.fill();
    // yeux ovales
    for (const x of [13.4, 19.6]) {
      ctx.beginPath();
      if (blink >= 1) { ctx.moveTo(x - 1.5, 13.4); ctx.quadraticCurveTo(x, 14.6, x + 1.5, 13.4); ctx.strokeStyle = '#22202c'; ctx.lineWidth = 0.9; ctx.stroke(); }
      else { ctx.ellipse(x, 13.2, 1.5, 2.2 * (1 - blink * 0.7), 0, 0, Math.PI * 2); ctx.fillStyle = '#22202c'; ctx.fill(); }
    }
    // joues + bouche
    ctx.fillStyle = 'rgba(255,120,170,.55)';
    ctx.beginPath(); ctx.ellipse(11.2, 17, 1.6, 0.9, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(21.8, 17, 1.6, 0.9, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(16.5, 17.8, 1, 1.3, 0, 0, Math.PI * 2); ctx.fillStyle = '#22202c'; ctx.fill();
  }

  function catShape(ctx) {
    ctx.moveTo(2, 2);
    ctx.lineTo(10.2, 7.4);
    ctx.quadraticCurveTo(15.4, 6, 20.4, 7.6);
    ctx.lineTo(26.6, 3.4);
    ctx.lineTo(26.2, 12.4);
    ctx.bezierCurveTo(29.4, 18.4, 25.4, 26.6, 16.4, 26.6);
    ctx.bezierCurveTo(7.6, 26.6, 3.2, 20.4, 5.2, 13.4);
    ctx.closePath();
  }
  function drawCat(ctx, color, blink) {
    const p = pal(color);
    sticker(ctx, catShape, grad(ctx, 8, 4, 22, 27, p.light, color), p.dark);
    // intérieur des oreilles
    ctx.fillStyle = 'rgba(255,150,180,.85)';
    ctx.beginPath(); poly(ctx, [[5, 5], [9.4, 8.2], [6.4, 10.6]]); ctx.fill();
    ctx.beginPath(); poly(ctx, [[24.6, 6.2], [21.4, 8.6], [24.4, 10.8]]); ctx.fill();
    // rayures
    ctx.strokeStyle = p.mid; ctx.lineWidth = 1; ctx.lineCap = 'round';
    for (const [x0, y0, x1, y1] of [[14.2, 8.4, 14.8, 11], [16.6, 8, 16.6, 10.8], [19, 8.4, 18.4, 11]]) { ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); }
    eyes(ctx, [[12.2, 15, 2.9], [20.8, 15, 2.9]], color, blink, [-0.5, -0.4]);
    // nez, bouche, moustaches
    ctx.beginPath(); poly(ctx, [[15.4, 18.6], [17.6, 18.6], [16.5, 19.8]]); ctx.fillStyle = '#ff7aa2'; ctx.fill();
    ctx.beginPath(); ctx.moveTo(16.5, 19.8); ctx.quadraticCurveTo(15.6, 21.4, 14.4, 20.8); ctx.moveTo(16.5, 19.8); ctx.quadraticCurveTo(17.4, 21.4, 18.6, 20.8);
    ctx.strokeStyle = p.dark; ctx.lineWidth = 0.7; ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 0.55;
    for (const [x0, y0, x1, y1] of [[10.4, 19.4, 6.4, 18.8], [10.4, 20.6, 6.6, 21.4], [22.6, 19.4, 26.6, 18.8], [22.6, 20.6, 26.4, 21.4]]) { ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); }
  }

  function drawNeon(ctx, color, pulse) {
    const p = pal(color);
    ctx.save();
    ctx.shadowColor = color; ctx.shadowBlur = 2.2 + 2.6 * pulse;
    ctx.beginPath(); poly(ctx, ARROW);
    ctx.lineJoin = 'round';
    ctx.strokeStyle = color; ctx.lineWidth = 2.6; ctx.stroke();
    ctx.restore();
    ctx.beginPath(); poly(ctx, ARROW);
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.fillStyle = grad(ctx, 2, 2, 14, 26, 'rgba(20,24,36,.92)', 'rgba(20,24,36,.75)'); ctx.fill();
    ctx.beginPath(); ctx.moveTo(4.2, 6.8); ctx.lineTo(4.2, 19.6);
    ctx.strokeStyle = p.light; ctx.globalAlpha = 0.5 + 0.5 * pulse; ctx.lineWidth = 1; ctx.stroke(); ctx.globalAlpha = 1;
  }

  function drawCandy(ctx, color, pulse) {
    const p = pal(color);
    sticker(ctx, (c) => poly(c, ARROW), grad(ctx, 2, 2, 14, 27, p.light, color), p.dark, { w: 1.1 });
    ctx.save();
    ctx.beginPath(); poly(ctx, ARROW); ctx.clip();
    // rayures de sucre d'orge qui défilent
    ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 1.6;
    for (let i = -6; i < 8; i++) { const o = i * 5 + pulse * 5; ctx.beginPath(); ctx.moveTo(o, 0); ctx.lineTo(o + 26, 32); ctx.stroke(); }
    ctx.restore();
    ctx.beginPath(); ctx.moveTo(4, 7); ctx.lineTo(4, 17); ctx.strokeStyle = 'rgba(255,255,255,.8)'; ctx.lineWidth = 1; ctx.lineCap = 'round'; ctx.stroke();
  }

  function drawImage(ctx, img) {
    if (!img) { drawNeon(ctx, '#64d2ff', 0); return; }
    const k = Math.min(32 / img.width, 32 / img.height);
    const w = img.width * k, h = img.height * k;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, (32 - w) / 2, (32 - h) / 2, w, h);
  }

  // Pointeur du thème (frame f sur n)
  function pointer(ctx, o, f, n) {
    const t = n > 1 ? f / n : 0;
    const blink = o.anim ? [0, 0.55, 1, 0.55][f] || 0 : 0;
    switch (o.theme) {
      case 'blob': drawBlob(ctx, o.color, n === 4 ? blink : 0); break;
      case 'ghost': drawGhost(ctx, o.color, n === 8 && f === 5 ? 1 : 0, n === 8 ? f % 2 : 0); break;
      case 'cat': drawCat(ctx, o.color, n === 4 ? blink : 0); break;
      case 'candy': drawCandy(ctx, o.color, t); break;
      case 'flame': drawFlame(ctx, o, f, n); break;
      case 'shadow': drawShadow(ctx, o, f, n); break;
      case 'rolled': drawRolled(ctx, o); break;
      case 'custom': drawImage(ctx, o.img); break;
      default: drawNeon(ctx, o.color, n > 1 ? 0.5 - 0.5 * Math.cos(t * Math.PI * 2) : 0.4);
    }
  }

  // ---------- Autres rôles (style autocollant aux couleurs du thème) ----------
  function glyph(ctx, o, shape, opt) {
    if (THEMES[o.theme] && THEMES[o.theme].dark) { darkGlyph(ctx, o, shape); return; }
    if (o.theme === 'rolled') { herbGlyph(ctx, o, shape); return; }
    const p = pal(o.color);
    sticker(ctx, shape, grad(ctx, 4, 2, 26, 30, p.light, o.color), p.dark, opt);
  }
  function dbl(L, hl, h, s) {
    return [[0, -L], [h, -L + hl], [s, -L + hl], [s, L - hl], [h, L - hl], [0, L], [-h, L - hl], [-s, L - hl], [-s, -L + hl], [-h, -L + hl]];
  }
  function rotPts(pts, a, cx, cy) {
    const c = Math.cos(a), s = Math.sin(a);
    return pts.map(([x, y]) => [cx + x * c - y * s, cy + x * s + y * c]);
  }
  function spinner(ctx, o, cx, cy, r, t, lw) {
    const p = pal(o.color);
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.strokeStyle = p.dark; ctx.lineWidth = lw + 1.4; ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = lw; ctx.stroke();
    const a = t * Math.PI * 2 - Math.PI / 2;
    ctx.beginPath(); ctx.arc(cx, cy, r, a, a + Math.PI * 0.75);
    ctx.strokeStyle = o.color; ctx.lineWidth = lw; ctx.stroke();
  }
  function miniFace(ctx, o, cx, cy, r) {
    const p = pal(o.color);
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = o.theme === 'ghost' ? '#fff' : o.color; ctx.fill();
    ctx.strokeStyle = p.dark; ctx.lineWidth = 0.8; ctx.stroke();
    eyes(ctx, [[cx - r * 0.38, cy - r * 0.1, r * 0.36], [cx + r * 0.38, cy - r * 0.1, r * 0.36]], o.color, 0, [0, -0.3]);
  }
  function small(ctx, o, f, n) {
    ctx.save(); ctx.scale(0.78, 0.78); pointer(ctx, o, f, n); ctx.restore();
  }
  function badge(ctx, o, cx, cy, r, inner) {
    const p = pal(o.color);
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = '#fff'; ctx.fill();
    ctx.strokeStyle = p.dark; ctx.lineWidth = 0.9; ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, cy, r - 1.3, 0, Math.PI * 2); ctx.fillStyle = o.color; ctx.fill();
    inner(ctx);
  }

  // =====================================================================
  //  Thèmes à effets : Flammes, Ombre, Roulé
  // =====================================================================
  function rng(seed) {
    let a = seed >>> 0;
    return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  // Points le long d'un contour (pour y faire pousser flammes, piques, fumée)
  function along(pts, step) {
    const out = [];
    for (let i = 0; i < pts.length; i++) {
      const [x0, y0] = pts[i], [x1, y1] = pts[(i + 1) % pts.length];
      const L = Math.hypot(x1 - x0, y1 - y0), n = Math.max(1, Math.round(L / step));
      const nx = -(y1 - y0) / L, ny = (x1 - x0) / L;   // normale vers l'extérieur
      for (let k = 0; k < n; k++) out.push({ x: x0 + (x1 - x0) * k / n, y: y0 + (y1 - y0) * k / n, nx, ny });
    }
    return out;
  }

  // Style sombre : lueur colorée + intérieur presque noir
  function darkGlyph(ctx, o, shape) {
    ctx.save();
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.shadowColor = o.color; ctx.shadowBlur = 2.4;
    ctx.beginPath(); shape(ctx); ctx.strokeStyle = o.color; ctx.lineWidth = 2.4; ctx.stroke();
    ctx.restore();
    ctx.beginPath(); shape(ctx);
    ctx.strokeStyle = shade(o.color, 0.35); ctx.lineWidth = 1.2; ctx.lineJoin = 'round'; ctx.stroke();
    ctx.fillStyle = grad(ctx, 4, 2, 26, 30, shade(o.color, -0.62), shade(o.color, -0.88)); ctx.fill();
  }

  // ---------- Flammes ----------
  function tongue(ctx, x, y, size, ang, outer, inner, bend = 0.4) {
    ctx.save();
    ctx.translate(x, y); ctx.rotate(ang);
    const r = size * 0.3;
    const b = bend * size * 0.35;   // pointe recourbée
    const shape = (k) => {
      ctx.beginPath();
      ctx.moveTo(-r * k, 0);
      ctx.bezierCurveTo(-r * k, -size * 0.5 * k, -r * 0.2 - b * 0.5, -size * 0.6 * k, b, -size * k);
      ctx.bezierCurveTo(r * 0.3 * k - b * 0.3, -size * 0.55 * k, r * k, -size * 0.4 * k, r * k, 0);
      ctx.arc(0, 0, r * k, 0, Math.PI);
      ctx.closePath();
    };
    shape(1); ctx.fillStyle = outer; ctx.fill();
    shape(0.45); ctx.fillStyle = inner; ctx.fill();
    ctx.restore();
  }
  // Flammes autour d'une forme (sauf près du point de clic)
  function flamesAround(ctx, o, pts, t, avoid, seed) {
    const R = rng(seed);
    const outer = o.color, inner = shade(o.color, -0.55);
    for (const q of along(pts, 2.2)) {
      const base = 5 + R() * 5.5;
      const ph = R() * Math.PI * 2;
      if (avoid && Math.hypot(q.x - avoid[0], q.y - avoid[1]) < avoid[2]) continue;
      const size = base * (0.8 + 0.25 * Math.sin(t * Math.PI * 2 + ph));
      // flamme orientée vers l'extérieur, un peu vers le haut
      const ang = Math.atan2(q.ny - 0.6, q.nx) + Math.PI / 2 + (R() - 0.5) * 0.5;
      tongue(ctx, q.x - q.nx * 1.2, q.y - q.ny * 1.2, size, ang, outer, inner, Math.sin(t * Math.PI * 2 + ph) * 0.8);
    }
  }
  function swirl(ctx, cx, cy, r, color, rot) {
    ctx.save(); ctx.translate(cx, cy); ctx.rotate(rot);
    ctx.strokeStyle = color; ctx.lineWidth = 0.7; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke();
    for (let k = 0; k < 3; k++) {
      ctx.rotate(Math.PI * 2 / 3);
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(r * 0.9, -r * 0.2, r * 0.55, -r * 0.85); ctx.stroke();
    }
    ctx.beginPath(); ctx.arc(0, 0, r * 0.22, 0, Math.PI * 2); ctx.fillStyle = color; ctx.fill();
    ctx.restore();
  }
  // Flèche plus petite et décalée : place pour les flammes tout autour (point de clic en 7, 6)
  const FLAME_ARROW = ARROW.map(([x, y]) => [7 + (x - 2) * 0.78, 6 + (y - 2) * 0.78]);
  function drawFlame(ctx, o, f, n) {
    const t = n > 1 ? f / n : 0.2;
    flamesAround(ctx, o, FLAME_ARROW, t, [7, 6, 3.5], 7);
    darkGlyph(ctx, o, (c) => poly(c, FLAME_ARROW));
    // arête claire + emblème
    ctx.beginPath(); ctx.moveTo(8.3, 9.4); ctx.lineTo(8.3, 20); ctx.strokeStyle = shade(o.color, -0.2); ctx.lineWidth = 0.7; ctx.stroke();
    swirl(ctx, 12, 16, 2.3, shade(o.color, 0.1), t * Math.PI * 2 / 3);
  }
  function handParts(c) {
    rr(c, 10.2, 2, 4.8, 15.6, 2.4);
    rr(c, 14.6, 10, 4.4, 9.4, 2.2);
    rr(c, 18.6, 11.2, 4.4, 9, 2.2);
    rr(c, 22.4, 12.8, 4, 8, 2);
    c.moveTo(11.2, 17.2); c.ellipse(8.6, 19.2, 2.3, 4.6, -0.6, 0, Math.PI * 2);
    rr(c, 9.4, 15.2, 17, 13.4, 5);
  }
  function flameHand(ctx, o, f, n) {
    const t = n > 1 ? f / n : 0.2;
    ctx.save(); ctx.translate(2.5, 5); ctx.scale(0.86, 0.86);   // place pour les flammes au-dessus
    // flammes au bout de l'index
    const R = rng(3);
    for (let k = 0; k < 7; k++) {
      const a = -Math.PI / 2 + (k - 3) * 0.45;
      const ph = R() * 6.28;
      tongue(ctx, 12.6 + Math.cos(a) * 1.4, 5 + Math.sin(a) * 1.4, (7 + R() * 4.5) * (0.85 + 0.2 * Math.sin(t * 6.28 + ph)),
        a + Math.PI / 2 + (k - 3) * 0.1, o.color, shade(o.color, -0.55), Math.sin(t * 6.28 + ph) * 0.9);
    }
    // main pâle, contour sombre
    ctx.lineJoin = 'round';
    ctx.beginPath(); handParts(ctx);
    ctx.strokeStyle = '#1d0609'; ctx.lineWidth = 2.2; ctx.stroke();
    ctx.fillStyle = grad(ctx, 8, 4, 24, 28, '#f6e2d2', '#d8b49c'); ctx.fill();
    // griffes
    ctx.fillStyle = '#2a0a10';
    for (const [x, y, w] of [[12.6, 2, 2.2], [16.8, 10, 2], [20.8, 11.2, 2], [24.4, 12.8, 1.8]]) {
      ctx.beginPath(); ctx.moveTo(x - w / 2, y + 1.2); ctx.lineTo(x, y - 1.6); ctx.lineTo(x + w / 2, y + 1.2); ctx.closePath(); ctx.fill();
    }
    // bagues, bracelet, marque
    ctx.strokeStyle = '#1d0609'; ctx.lineWidth = 0.9;
    ctx.beginPath(); ctx.moveTo(10.4, 12.4); ctx.lineTo(14.8, 12.4); ctx.moveTo(10.4, 13.6); ctx.lineTo(14.8, 13.6); ctx.stroke();
    ctx.lineWidth = 1.1;
    ctx.beginPath(); ctx.moveTo(11, 26.4); ctx.lineTo(25.6, 26.4); ctx.moveTo(11.4, 27.8); ctx.lineTo(25.2, 27.8); ctx.stroke();
    ctx.lineWidth = 0.7;
    // marque en éclair sur le dos de la main
    ctx.beginPath(); ctx.moveTo(23.6, 18.6); ctx.lineTo(20.6, 21); ctx.lineTo(22, 21.6); ctx.lineTo(18.4, 24.4); ctx.stroke();
    ctx.restore();
  }
  function flameBusy(ctx, o, f, n) {
    const t = f / n;
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2;
      const lit = (k / 10 - t + 1) % 1;               // la flamme la plus haute tourne
      tongue(ctx, 16 + Math.cos(a) * 7.4, 16 + Math.sin(a) * 7.4, 3 + 4 * Math.pow(1 - lit, 2), a + Math.PI / 2, o.color, shade(o.color, -0.55));
    }
    ctx.beginPath(); ctx.arc(16, 16, 6.4, 0, Math.PI * 2);
    ctx.fillStyle = shade(o.color, -0.85); ctx.fill(); ctx.strokeStyle = o.color; ctx.lineWidth = 1; ctx.stroke();
    swirl(ctx, 16, 16, 3.6, o.color, t * Math.PI * 2);
  }

  // ---------- Ombre ----------
  function jagged(pts, seed) {
    const R = rng(seed);
    const out = [];
    for (let i = 0; i < pts.length; i++) {
      const [x0, y0] = pts[i], [x1, y1] = pts[(i + 1) % pts.length];
      out.push([x0, y0]);
      const L = Math.hypot(x1 - x0, y1 - y0), n = Math.floor(L / 2.6);
      const nx = -(y1 - y0) / L, ny = (x1 - x0) / L;
      for (let k = 1; k < n; k++) {
        const u = k / n, d = (k % 2 ? 0.5 + R() * 1.6 : -0.2 - R() * 0.5);
        if (i === 0 && u < 0.2 || i === pts.length - 1 && u > 0.8) continue;   // pointe nette
        out.push([x0 + (x1 - x0) * u + nx * d, y0 + (y1 - y0) * u + ny * d]);
      }
    }
    return out;
  }
  const SHADOW_ARROW = jagged(ARROW, 11);
  function runes(ctx, o, list, t) {
    ctx.save();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = 0.55;
    ctx.shadowColor = o.color; ctx.shadowBlur = 1.5;
    list.forEach(([x, y, kind], i) => {
      ctx.globalAlpha = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * Math.PI * 2 + i * 1.7));
      ctx.strokeStyle = shade(o.color, 0.35);
      ctx.beginPath();
      if (kind === 0) { ctx.moveTo(x, y + 1.6); ctx.lineTo(x, y - 1.6); ctx.moveTo(x, y - 1.6); ctx.lineTo(x + 1.2, y - 0.6); ctx.moveTo(x, y - 0.2); ctx.lineTo(x + 1.1, y + 0.6); }
      else if (kind === 1) { ctx.moveTo(x - 0.9, y + 1.5); ctx.lineTo(x, y - 1.5); ctx.lineTo(x + 0.9, y + 1.5); ctx.moveTo(x - 0.5, y + 0.4); ctx.lineTo(x + 0.5, y + 0.4); }
      else { ctx.moveTo(x - 0.8, y - 1.4); ctx.lineTo(x + 0.8, y); ctx.lineTo(x - 0.8, y + 1.4); }
      ctx.stroke();
    });
    ctx.restore();
  }
  function wisps(ctx, o, list, t) {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.shadowColor = o.color; ctx.shadowBlur = 2;
    list.forEach(([x, y, len, ang], i) => {
      const w = Math.sin(t * Math.PI * 2 + i) * 1.6;
      ctx.globalAlpha = 0.55 + 0.35 * Math.sin(t * Math.PI * 2 + i * 2);
      ctx.strokeStyle = o.color; ctx.lineWidth = 0.9;
      ctx.beginPath(); ctx.moveTo(x, y);
      const ex = x + Math.cos(ang) * len, ey = y + Math.sin(ang) * len;
      ctx.bezierCurveTo(x + Math.cos(ang + 0.8) * len * 0.4 + w, y + Math.sin(ang + 0.8) * len * 0.4,
        ex + Math.cos(ang - 1.2) * len * 0.4 - w, ey + Math.sin(ang - 1.2) * len * 0.4, ex, ey);
      ctx.stroke();
    });
    ctx.restore();
  }
  function drawShadow(ctx, o, f, n) {
    const t = n > 1 ? f / n : 0.25;
    wisps(ctx, o, [[17.8, 18.6, 5, -0.3], [13.4, 27.6, 4, 1.6], [2.4, 22, 4, 2.6]], t);
    ctx.save();
    ctx.shadowColor = o.color; ctx.shadowBlur = 2 + 1.5 * Math.sin(t * Math.PI * 2);
    ctx.beginPath(); poly(ctx, SHADOW_ARROW); ctx.strokeStyle = o.color; ctx.lineWidth = 1.2; ctx.lineJoin = 'miter'; ctx.stroke();
    ctx.restore();
    ctx.beginPath(); poly(ctx, SHADOW_ARROW);
    const g = ctx.createRadialGradient(9, 14, 1, 9, 14, 16);
    g.addColorStop(0, shade(o.color, -0.6)); g.addColorStop(1, shade(o.color, -0.9));
    ctx.fillStyle = g; ctx.fill();
    runes(ctx, o, [[5.2, 10, 0], [8.6, 14.6, 1], [5.4, 18.4, 2], [11.6, 18.4, 0], [12.6, 23.6, 2]], t);
  }
  function shadowHand(ctx, o, f, n) {
    const t = n > 1 ? f / n : 0.25;
    ctx.lineJoin = 'round';
    ctx.save();
    ctx.shadowColor = o.color; ctx.shadowBlur = 1.6;
    ctx.beginPath(); handParts(ctx); ctx.strokeStyle = shade(o.color, -0.4); ctx.lineWidth = 1.8; ctx.stroke();
    ctx.restore();
    ctx.beginPath(); handParts(ctx);
    ctx.fillStyle = grad(ctx, 8, 2, 24, 28, '#3a3542', '#141218'); ctx.fill();
    // plis du gant
    ctx.strokeStyle = 'rgba(255,255,255,.14)'; ctx.lineWidth = 0.6;
    for (const x of [14.8, 18.8, 22.6]) { ctx.beginPath(); ctx.moveTo(x, 15); ctx.lineTo(x, 18); ctx.stroke(); }
    ctx.beginPath(); ctx.moveTo(11.4, 6); ctx.lineTo(11.4, 13); ctx.stroke();
    // poignet
    ctx.beginPath(); rr(ctx, 10, 26, 16, 3.6, 1.2); ctx.fillStyle = '#0e0d12'; ctx.fill();
    wisps(ctx, o, [[12.6, 4, 6, -2.2], [15, 9, 6, -0.6], [10, 18, 7, 2.8], [24, 22, 6, 0.2], [18, 25, 6, 1.2]], t);
  }
  function shadowBusy(ctx, o, f, n) {
    const t = f / n;
    for (let k = 0; k < 3; k++) {
      const a = t * Math.PI * 2 + k * Math.PI * 2 / 3;
      ctx.save();
      ctx.shadowColor = o.color; ctx.shadowBlur = 2.5;
      ctx.beginPath(); ctx.arc(16, 16, 10, a, a + 1.4);
      ctx.strokeStyle = o.color; ctx.lineWidth = 2.4; ctx.lineCap = 'round'; ctx.stroke();
      ctx.restore();
    }
    ctx.beginPath(); ctx.arc(16, 16, 6.4, 0, Math.PI * 2); ctx.fillStyle = shade(o.color, -0.88); ctx.fill();
    runes(ctx, o, [[16, 16, (f >> 2) % 3]], t);
  }

  // ---------- Roulé (papier, herbes, filtre en carton) ----------
  const PAPER = '#f1e9d6', EDGE = 'rgba(92,78,52,.75)', FILTER = '#d8b680', FILTER_D = '#a9834a';
  function herbFill(ctx, o, shape, seed, box) {
    ctx.save();
    ctx.beginPath(); shape(ctx); ctx.clip();
    ctx.fillStyle = shade(o.color, -0.25); ctx.fillRect(box[0], box[1], box[2], box[3]);
    const R = rng(seed);
    const tones = [shade(o.color, -0.5), shade(o.color, 0.2), shade(o.color, -0.05), '#6b5a35', shade(o.color, 0.45)];
    const count = Math.round(box[2] * box[3] / 2.2);
    for (let i = 0; i < count; i++) {
      ctx.fillStyle = tones[(R() * tones.length) | 0];
      ctx.beginPath(); ctx.ellipse(box[0] + R() * box[2], box[1] + R() * box[3], 0.25 + R() * 0.7, 0.15 + R() * 0.35, R() * 3.14, 0, Math.PI * 2); ctx.fill();
    }
    // papier fin par-dessus
    ctx.fillStyle = 'rgba(250,246,236,.28)'; ctx.fillRect(box[0], box[1], box[2], box[3]);
    ctx.restore();
  }
  function herbGlyph(ctx, o, shape) {
    ctx.lineJoin = 'round';
    ctx.beginPath(); shape(ctx); ctx.strokeStyle = EDGE; ctx.lineWidth = 2; ctx.stroke();
    ctx.strokeStyle = PAPER; ctx.lineWidth = 1.2; ctx.stroke();
    herbFill(ctx, o, shape, 5, [0, 0, 32, 32]);
  }
  // Un rouleau : herbes dans du papier, bout tortillé, filtre en carton
  function stick(ctx, o, x0, y0, x1, y1, w, opt = {}) {
    const L = Math.hypot(x1 - x0, y1 - y0);
    ctx.save();
    ctx.translate(x0, y0); ctx.rotate(Math.atan2(y1 - y0, x1 - x0));
    const fl = opt.filter ? Math.min(L * 0.35, w * 2.2) : 0;
    const body = (c) => { rr(c, 0, -w / 2, L, w, w / 2); };
    ctx.beginPath(); body(ctx); ctx.strokeStyle = EDGE; ctx.lineWidth = 0.9; ctx.stroke();
    herbFill(ctx, o, body, Math.round(L * 7 + w * 13), [0, -w / 2, L, w]);
    // filtre (au bout « end » ou « start »)
    if (fl) {
      const fx = opt.filter === 'start' ? 0 : L - fl;
      ctx.beginPath(); rr(ctx, fx, -w / 2, fl, w, Math.min(w / 2, 0.6)); ctx.fillStyle = FILTER; ctx.fill();
      ctx.strokeStyle = FILTER_D; ctx.lineWidth = 0.35;
      for (let k = 1; k < 4; k++) { ctx.beginPath(); ctx.moveTo(fx + fl * k / 4, -w / 2); ctx.lineTo(fx + fl * k / 4 - w * 0.4, w / 2); ctx.stroke(); }
    }
    // bouts tortillés
    const twist = (x, dir) => {
      ctx.beginPath(); ctx.moveTo(x, -w * 0.3); ctx.lineTo(x + dir * w * 0.9, 0); ctx.lineTo(x, w * 0.3); ctx.closePath();
      ctx.fillStyle = PAPER; ctx.fill(); ctx.strokeStyle = EDGE; ctx.lineWidth = 0.4; ctx.stroke();
    };
    if (opt.twist === 'start' || opt.twist === 'both') twist(0, -1);
    if (opt.twist === 'end' || opt.twist === 'both') twist(L, 1);
    ctx.restore();
  }
  function drawRolled(ctx, o) {
    // filtre (queue de la flèche)
    stick(ctx, o, 11.2, 18.6, 16.2, 28.6, 4.8, { filter: 'end' });
    // cône
    const cone = (c) => { c.moveTo(3, 3); c.quadraticCurveTo(2.2, 14, 3.4, 24.4); c.quadraticCurveTo(12, 21, 20, 17.6); c.quadraticCurveTo(11, 9, 3, 3); c.closePath(); };
    ctx.beginPath(); cone(ctx); ctx.strokeStyle = EDGE; ctx.lineWidth = 1.2; ctx.lineJoin = 'round'; ctx.stroke();
    herbFill(ctx, o, cone, 21, [0, 0, 22, 26]);
    // plis du papier
    ctx.strokeStyle = 'rgba(255,255,255,.45)'; ctx.lineWidth = 0.45;
    ctx.beginPath(); ctx.moveTo(4.4, 7); ctx.quadraticCurveTo(6, 14, 5, 21); ctx.moveTo(7, 9); ctx.lineTo(15, 16.6); ctx.stroke();
    // bout tortillé = pointe de la flèche
    ctx.beginPath(); ctx.moveTo(2, 2); ctx.quadraticCurveTo(3.6, 2.4, 4.6, 5.2); ctx.lineTo(3.2, 5.4); ctx.quadraticCurveTo(2.8, 3.6, 2, 2);
    ctx.fillStyle = PAPER; ctx.fill(); ctx.strokeStyle = EDGE; ctx.lineWidth = 0.4; ctx.stroke();
  }
  function rolledHand(ctx) {
    // main en carton de filtre
    ctx.lineJoin = 'round';
    ctx.beginPath(); handParts(ctx); ctx.strokeStyle = FILTER_D; ctx.lineWidth = 2.6; ctx.stroke();
    ctx.strokeStyle = FILTER; ctx.lineWidth = 1.6; ctx.stroke();
    ctx.fillStyle = PAPER; ctx.fill();
    ctx.strokeStyle = 'rgba(169,131,74,.6)'; ctx.lineWidth = 0.5;
    for (const x of [14.8, 18.8, 22.6]) { ctx.beginPath(); ctx.moveTo(x, 14.8); ctx.lineTo(x, 18); ctx.stroke(); }
    for (const y of [6, 9, 12]) { ctx.beginPath(); ctx.moveTo(10.6, y); ctx.lineTo(14.6, y - 0.6); ctx.stroke(); }
  }
  function rolledBusy(ctx, o, f, n) {
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      ctx.globalAlpha = 0.3 + 0.7 * (((k / 8) - f / n + 1) % 1);
      stick(ctx, o, 16 + Math.cos(a) * 5, 16 + Math.sin(a) * 5, 16 + Math.cos(a) * 11, 16 + Math.sin(a) * 11, 3, { filter: 'end' });
    }
    ctx.globalAlpha = 1;
  }
  function headsAt(ctx, o, x, y, ang) {
    // pointe de flèche en papier roulé
    ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
    const head = (c) => { c.moveTo(0, -1); c.lineTo(-4.4, 4.6); c.quadraticCurveTo(0, 3.2, 4.4, 4.6); c.closePath(); };
    ctx.beginPath(); head(ctx); ctx.strokeStyle = EDGE; ctx.lineWidth = 0.8; ctx.stroke();
    herbFill(ctx, o, head, 9, [-5, -1, 10, 6]);
    ctx.restore();
  }
  function rolledDouble(ang) {
    return (ctx, o) => {
      const c = Math.cos(ang), s = Math.sin(ang);
      stick(ctx, o, 16 - s * 9, 16 + c * 9, 16 + s * 9, 16 - c * 9, 2.8, {});
      ctx.save(); ctx.translate(16, 16); ctx.rotate(ang);
      ctx.beginPath(); rr(ctx, -1.6, -1.6, 3.2, 3.2, 0.6); ctx.fillStyle = FILTER; ctx.fill();
      ctx.restore();
      headsAt(ctx, o, 16 + s * 13, 16 - c * 13, ang);
      headsAt(ctx, o, 16 - s * 13, 16 + c * 13, ang + Math.PI);
    };
  }

  const FX = {
    flame: { arrow: drawFlame, hand: flameHand, busy: flameBusy },
    shadow: { arrow: drawShadow, hand: shadowHand, busy: shadowBusy },
    rolled: {
      arrow: drawRolled,
      hand: rolledHand,
      busy: rolledBusy,
      text(ctx, o) {
        stick(ctx, o, 16, 5.4, 16, 26.6, 2.8, { filter: 'end' });
        stick(ctx, o, 10.6, 4, 21.4, 4, 2.4, { filter: 'start' });
        stick(ctx, o, 10.6, 28, 21.4, 28, 2.4, { filter: 'end' });
      },
      no(ctx, o) {
        stick(ctx, o, 6, 6, 26, 26, 3.4, { filter: 'end', twist: 'start' });
        stick(ctx, o, 26, 6, 6, 26, 3.4, { filter: 'end', twist: 'start' });
      },
      precision(ctx, o) {
        stick(ctx, o, 16, 3, 16, 29, 2.6, { twist: 'both' });
        stick(ctx, o, 3, 16, 29, 16, 2.6, { twist: 'both' });
        ctx.beginPath(); rr(ctx, 14.4, 14.4, 3.2, 3.2, 0.8); ctx.fillStyle = FILTER; ctx.fill(); ctx.strokeStyle = FILTER_D; ctx.lineWidth = 0.4; ctx.stroke();
      },
      move(ctx, o) { rolledDouble(0)(ctx, o); rolledDouble(Math.PI / 2)(ctx, o); },
      ns: rolledDouble(0), we: rolledDouble(Math.PI / 2), nwse: rolledDouble(-Math.PI / 4), nesw: rolledDouble(Math.PI / 4),
      up(ctx, o) { stick(ctx, o, 16, 6, 16, 29, 3, { filter: 'end' }); headsAt(ctx, o, 16, 3, 0); },
      pen(ctx, o) { stick(ctx, o, 3, 29, 26, 6, 3.4, { filter: 'end', twist: 'start' }); }
    }
  };

  const DRAW = {
    arrow: (ctx, o, f, n) => pointer(ctx, o, f, n),
    hand(ctx, o) {
      glyph(ctx, o, (c) => {
        rr(c, 10.2, 2, 4.8, 15.6, 2.4);
        rr(c, 14.6, 10, 4.4, 9.4, 2.2);
        rr(c, 18.6, 11.2, 4.4, 9, 2.2);
        rr(c, 22.4, 12.8, 4, 8, 2);
        c.moveTo(11.2, 17.2); c.ellipse(8.6, 19.2, 2.3, 4.6, -0.6, 0, Math.PI * 2);
        rr(c, 9.4, 15.2, 17, 13.4, 5);
      });
      const p = pal(o.color);
      ctx.strokeStyle = p.dark; ctx.lineWidth = 0.6; ctx.lineCap = 'round';
      for (const x of [14.8, 18.8, 22.6]) { ctx.beginPath(); ctx.moveTo(x, 14.6); ctx.lineTo(x, 17.6); ctx.stroke(); }
      if (THEMES[o.theme] && THEMES[o.theme].mascot) eyes(ctx, [[15.4, 22.4, 2.1], [20.4, 22.4, 2.1]], o.color, 0, [-0.2, -0.8]);
    },
    text(ctx, o) {
      glyph(ctx, o, (c) => { rr(c, 11, 3.6, 10, 2.8, 1.4); rr(c, 14.6, 3.6, 2.8, 24.8, 1.4); rr(c, 11, 25.6, 10, 2.8, 1.4); }, { w: 0.85 });
    },
    busy(ctx, o, f, n) {
      spinner(ctx, o, 16, 16, 11, f / n, 3.4);
      if (THEMES[o.theme] && THEMES[o.theme].mascot) {
        // la petite tête sautille au milieu
        const dy = -1.6 * Math.abs(Math.sin((f / n) * Math.PI * 2));
        miniFace(ctx, o, 16, 16.4 + dy, 5.6);
      } else if (o.theme === 'custom' && o.img) {
        ctx.save(); ctx.translate(9, 9); ctx.scale(14 / 32, 14 / 32); drawImage(ctx, o.img); ctx.restore();
      } else { ctx.beginPath(); ctx.arc(16, 16, 2.6, 0, Math.PI * 2); ctx.fillStyle = o.color; ctx.fill(); }
    },
    working(ctx, o, f, n) { small(ctx, o, 0, 1); spinner(ctx, o, 24, 24, 5.4, f / n, 2.4); },
    help(ctx, o) {
      small(ctx, o, 0, 1);
      badge(ctx, o, 24, 23, 6.6, (c) => {
        c.fillStyle = '#fff'; c.font = 'bold 9px "Segoe UI", Arial, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
        c.fillText('?', 24, 23.6);
      });
    },
    no(ctx) {
      ctx.lineCap = 'round';
      const ring = (c) => { c.arc(16, 16, 10.6, 0, Math.PI * 2); c.moveTo(8.6, 8.6); c.lineTo(23.4, 23.4); };
      ctx.beginPath(); ring(ctx); ctx.strokeStyle = 'rgba(0,0,0,.55)'; ctx.lineWidth = 6.2; ctx.stroke();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 5; ctx.stroke();
      ctx.strokeStyle = '#ff453a'; ctx.lineWidth = 3; ctx.stroke();
    },
    precision(ctx, o) {
      const p = pal(o.color);
      const lines = (c) => { c.moveTo(16, 3); c.lineTo(16, 12); c.moveTo(16, 20); c.lineTo(16, 29); c.moveTo(3, 16); c.lineTo(12, 16); c.moveTo(20, 16); c.lineTo(29, 16); };
      ctx.lineCap = 'round';
      ctx.beginPath(); lines(ctx); ctx.strokeStyle = p.dark; ctx.lineWidth = 3.2; ctx.stroke();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.8; ctx.stroke();
      ctx.beginPath(); ctx.arc(16, 16, 2, 0, Math.PI * 2); ctx.fillStyle = o.color; ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 0.8; ctx.stroke();
    },
    move(ctx, o) {
      const d = dbl(13, 5.6, 5, 1.5);
      glyph(ctx, o, (c) => { poly(c, rotPts(d, 0, 16, 16)); poly(c, rotPts(d, Math.PI / 2, 16, 16)); });
    },
    ns: (ctx, o) => glyph(ctx, o, (c) => poly(c, rotPts(dbl(13, 6, 5.6, 1.8), 0, 16, 16))),
    we: (ctx, o) => glyph(ctx, o, (c) => poly(c, rotPts(dbl(13, 6, 5.6, 1.8), Math.PI / 2, 16, 16))),
    nwse: (ctx, o) => glyph(ctx, o, (c) => poly(c, rotPts(dbl(13, 6, 5.6, 1.8), -Math.PI / 4, 16, 16))),
    nesw: (ctx, o) => glyph(ctx, o, (c) => poly(c, rotPts(dbl(13, 6, 5.6, 1.8), Math.PI / 4, 16, 16))),
    up: (ctx, o) => glyph(ctx, o, (c) => poly(c, [[16, 3], [23.6, 11.4], [18.2, 11.4], [18.2, 29], [13.8, 29], [13.8, 11.4], [8.4, 11.4]])),
    pen(ctx, o) {
      ctx.save();
      ctx.translate(3, 29); ctx.rotate(-Math.PI / 4);
      glyph(ctx, o, (c) => { poly(c, [[0, 0], [7, -3.4], [7, 3.4]]); rr(c, 6.4, -3.4, 22, 6.8, 1.4); });
      ctx.beginPath(); poly(ctx, [[0, 0], [2.6, -1.3], [2.6, 1.3]]); ctx.fillStyle = '#2c2c2e'; ctx.fill();
      ctx.beginPath(); rr(ctx, 25, -3.4, 4, 6.8, 1.4); ctx.fillStyle = '#ff9fb8'; ctx.fill();
      ctx.restore();
    },
    pin(ctx, o) {
      small(ctx, o, 0, 1);
      const p = pal(o.color);
      ctx.beginPath(); ctx.moveTo(24, 30); ctx.bezierCurveTo(19, 24, 18, 22, 18, 20); ctx.arc(24, 20, 6, Math.PI, 0); ctx.bezierCurveTo(30, 22, 29, 24, 24, 30); ctx.closePath();
      ctx.fillStyle = o.color; ctx.fill(); ctx.strokeStyle = p.dark; ctx.lineWidth = 0.9; ctx.stroke();
      ctx.beginPath(); ctx.arc(24, 20, 2.2, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill();
    },
    person(ctx, o) {
      small(ctx, o, 0, 1);
      badge(ctx, o, 24, 23, 6.6, (c) => {
        c.fillStyle = '#fff';
        c.beginPath(); c.arc(24, 21.2, 1.9, 0, Math.PI * 2); c.fill();
        c.beginPath(); c.ellipse(24, 26.4, 3.4, 2.2, 0, Math.PI, 0); c.fill();
      });
    }
  };

  // ---------- Points de clic (en unités de 32) ----------
  function hotspot(role, o) {
    if (o.theme === 'custom' && role === 'arrow') return [o.hot.x * 32, o.hot.y * 32];
    if (o.theme === 'custom' && ['working', 'help', 'pin', 'person'].includes(role)) return [o.hot.x * 32 * 0.78, o.hot.y * 32 * 0.78];
    const tip = o.theme === 'flame' ? [7, 6] : [2, 2];
    switch (role) {
      case 'arrow': return tip;
      case 'working': case 'help': case 'pin': case 'person': return [tip[0] * 0.78, tip[1] * 0.78];
      case 'hand': return o.theme === 'flame' ? [2.5 + 12.6 * 0.86, 5 + 0.6 * 0.86] : [12.6, 2];
      case 'up': return [16, 3];
      case 'pen': return [3, 29];
      default: return [16, 16];
    }
  }

  // Images de l'animation : nombre et durée de chacune (en 1/60 s)
  function frames(role, o) {
    if (role === 'busy' || role === 'working') return { n: 12, rates: Array(12).fill(4) };
    if (role === 'arrow' && o.anim) {
      if (o.theme === 'blob' || o.theme === 'cat') return { n: 4, rates: [170, 4, 5, 4] };
      if (o.theme === 'ghost') return { n: 8, rates: [14, 14, 14, 14, 14, 8, 14, 14] };
      if (o.theme === 'neon') return { n: 12, rates: Array(12).fill(6) };
      if (o.theme === 'candy') return { n: 10, rates: Array(10).fill(5) };
      if (o.theme === 'flame') return { n: 8, rates: Array(8).fill(5) };
      if (o.theme === 'shadow') return { n: 8, rates: Array(8).fill(7) };
    }
    if (role === 'hand' && o.anim && (o.theme === 'flame' || o.theme === 'shadow')) return { n: 8, rates: Array(8).fill(o.theme === 'flame' ? 5 : 7) };
    return { n: 1, rates: [0] };
  }

  // Dessine un rôle sur un canvas de taille S
  function draw(canvas, role, o, f = 0, n = 1) {
    const S = canvas.width;
    const ctx = canvas.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, S, S);
    ctx.scale(S / 32, S / 32);
    const fn = (FX[o.theme] && FX[o.theme][role]) || DRAW[role] || DRAW.arrow;
    fn(ctx, o, f, n);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }

  function loadImage(src) {
    return new Promise((res) => {
      if (!src) { res(null); return; }
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = () => res(null);
      i.src = src;
    });
  }

  global.CursorDraw = { REG, ROLES, LABELS, THEMES, draw, hotspot, frames, loadImage };
})(typeof window !== 'undefined' ? window : globalThis);
