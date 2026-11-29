// Paroles synchronisées via LRCLIB (gratuit, sans clé) : https://lrclib.net
const API = 'https://lrclib.net/api/search';
const HEADERS = { 'User-Agent': 'Island/0.2 (Dynamic Island pour Windows)' };
const cache = new Map();

// Enlève "(Official Video)", "[Lyrics]", "ft. X"… pour mieux trouver le morceau
function clean(s) {
  return (s || '')
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/\b(ft|feat)\.?\s.*$/i, ' ')
    .replace(/\s*-\s*topic$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// "[01:23.45] texte" -> [{ t: 83.45, text: "texte" }]
function parseLRC(lrc) {
  const lines = [];
  for (const raw of lrc.split(/\r?\n/)) {
    const stamps = [...raw.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)];
    if (!stamps.length) continue;
    const text = raw.replace(/\[[^\]]*\]/g, '').trim();
    for (const m of stamps) lines.push({ t: Number(m[1]) * 60 + Number(m[2]), text });
  }
  return lines.sort((a, b) => a.t - b.t);
}

async function search(params) {
  const url = API + '?' + new URLSearchParams(params).toString();
  const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(8000) });
  if (!res.ok) return [];
  return res.json();
}

// Choisit le meilleur résultat : synchronisé et durée proche si possible
function pick(results, duration) {
  if (!Array.isArray(results) || !results.length) return null;
  const close = (r) => !duration || Math.abs((r.duration || 0) - duration) < 4;
  return results.find((r) => r.syncedLyrics && close(r))
      || results.find((r) => r.syncedLyrics)
      || results.find((r) => r.plainLyrics)
      || null;
}

async function getLyrics({ title, artist, duration }) {
  const key = `${title}|${artist}`;
  if (cache.has(key)) return cache.get(key);

  // Mix, playlist, live de plusieurs heures… : pas de paroles possibles
  if (duration > 900 || /\b(playlist|mix|compilation|full album|non[- ]?stop)\b/i.test(title || '')) {
    const none = { synced: null, plain: null, duration: 0, skipped: true };
    cache.set(key, none);
    return none;
  }

  const tries = [];
  if (artist) tries.push({ track_name: clean(title), artist_name: clean(artist) });
  // YouTube : titre souvent du genre "Artiste - Titre (Clip officiel)"
  if (title && title.includes(' - ')) {
    const [a, ...rest] = title.split(' - ');
    tries.push({ track_name: clean(rest.join(' - ')), artist_name: clean(a) });
  }
  tries.push({ q: clean(title) });

  let result = { synced: null, plain: null, duration: 0 };
  for (const params of tries) {
    try {
      const best = pick(await search(params), duration);
      if (best) {
        result = {
          synced: best.syncedLyrics ? parseLRC(best.syncedLyrics) : null,
          plain: best.plainLyrics || null,
          duration: best.duration || 0
        };
        break;
      }
    } catch (e) {
      console.error('[paroles]', e.message);
    }
  }
  cache.set(key, result);
  return result;
}

module.exports = { getLyrics, parseLRC, clean };
