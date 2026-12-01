// Fenêtre cachée : dessine chaque curseur à chaque taille et renvoie les images à Island
// (petites tailles : pixels bruts en base64 ; grandes tailles : PNG en base64)
(function () {
  const D = window.CursorDraw;

  function b64(bytes) {
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
  }

  async function run(req) {
    const o = { theme: req.theme, color: req.color, anim: !!req.anim, hot: req.hot || { x: 0, y: 0 } };
    if (req.theme === 'custom') o.img = await D.loadImage(req.custom);
    const canvas = document.createElement('canvas');
    const out = {};
    for (const role of D.ROLES) {
      const fr = D.frames(role, o);
      const hot = D.hotspot(role, o);
      const frames = [];
      for (let f = 0; f < fr.n; f++) {
        const imgs = [];
        for (const S of req.sizes) {
          canvas.width = canvas.height = S;
          D.draw(canvas, role, o, f, fr.n);
          if (S <= 64) {
            const data = canvas.getContext('2d').getImageData(0, 0, S, S).data;
            imgs.push({ size: S, rgba: b64(new Uint8Array(data.buffer)) });
          } else {
            imgs.push({ size: S, png: canvas.toDataURL('image/png').split(',')[1] });
          }
        }
        frames.push(imgs);
      }
      out[role] = { hot, rates: fr.rates, frames };
    }
    return out;
  }

  window.CursorGen = { run };
})();
