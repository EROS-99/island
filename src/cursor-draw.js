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
      case 'custom': drawImage(ctx, o.img); break;
      default: drawNeon(ctx, o.color, n > 1 ? 0.5 - 0.5 * Math.cos(t * Math.PI * 2) : 0.4);
    }
  }

  // ---------- Autres rôles (style autocollant aux couleurs du thème) ----------
  function glyph(ctx, o, shape, opt) {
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
    switch (role) {
      case 'arrow': return [2, 2];
      case 'working': case 'help': case 'pin': case 'person': return [1.6, 1.6];
      case 'hand': return [12.6, 2];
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
    }
    return { n: 1, rates: [0] };
  }

  // Dessine un rôle sur un canvas de taille S
  function draw(canvas, role, o, f = 0, n = 1) {
    const S = canvas.width;
    const ctx = canvas.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, S, S);
    ctx.scale(S / 32, S / 32);
    (DRAW[role] || DRAW.arrow)(ctx, o, f, n);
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
