// Infos système (CPU, RAM, disque) et météo (Open-Meteo, gratuit, sans clé)
const os = require('os');
const fs = require('fs');
const path = require('path');

// ---------- CPU : on compare deux mesures successives ----------
let lastCpu = null;
function cpuPercent() {
  const now = os.cpus().reduce((acc, c) => {
    const t = c.times;
    acc.idle += t.idle;
    acc.total += t.user + t.nice + t.sys + t.idle + t.irq;
    return acc;
  }, { idle: 0, total: 0 });
  let pct = 0;
  if (lastCpu) {
    const dIdle = now.idle - lastCpu.idle;
    const dTotal = now.total - lastCpu.total;
    pct = dTotal > 0 ? Math.round((1 - dIdle / dTotal) * 100) : 0;
  }
  lastCpu = now;
  return Math.max(0, Math.min(100, pct));
}

function disk() {
  try {
    const root = path.parse(os.homedir()).root;   // C:\ en général
    const s = fs.statfsSync(root);
    const total = s.blocks * s.bsize;
    const free = s.bavail * s.bsize;
    return { root, total, used: total - free };
  } catch { return null; }
}

function stats() {
  const total = os.totalmem();
  return {
    cpu: cpuPercent(),
    ram: { total, used: total - os.freemem() },
    disk: disk(),
    uptime: os.uptime()
  };
}

// ---------- Météo ----------
let PLACE = { name: 'Lomé', lat: 6.1375, lon: 1.2123 };
let weatherCache = { at: 0, data: null };

function setPlace(p) {
  if (!p || !Number.isFinite(p.lat) || !Number.isFinite(p.lon)) return;
  PLACE = p;
  weatherCache = { at: 0, data: null };   // on recharge pour la nouvelle ville
}

// Recherche d'une ville (pour les paramètres)
async function searchPlace(q) {
  if (!q || q.trim().length < 2) return [];
  const url = 'https://geocoding-api.open-meteo.com/v1/search?' + new URLSearchParams({
    name: q.trim(), count: 6, language: 'fr'
  });
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    const j = await res.json();
    return (j.results || []).map((r) => ({
      name: r.name, region: r.admin1 || '', country: r.country || '', lat: r.latitude, lon: r.longitude
    }));
  } catch { return []; }
}

async function weather() {
  if (weatherCache.data && Date.now() - weatherCache.at < 30 * 60 * 1000) return weatherCache.data;
  const url = 'https://api.open-meteo.com/v1/forecast?' + new URLSearchParams({
    latitude: PLACE.lat,
    longitude: PLACE.lon,
    current: 'temperature_2m,apparent_temperature,weather_code,relative_humidity_2m,wind_speed_10m,is_day',
    daily: 'temperature_2m_max,temperature_2m_min,weather_code',
    timezone: 'auto',
    forecast_days: 4
  });
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const j = await res.json();
    const data = {
      place: PLACE.name,
      temp: j.current.temperature_2m,
      feels: j.current.apparent_temperature,
      code: j.current.weather_code,
      day: j.current.is_day === 1,
      humidity: j.current.relative_humidity_2m,
      wind: j.current.wind_speed_10m,
      days: j.daily.time.map((d, i) => ({
        date: d,
        max: j.daily.temperature_2m_max[i],
        min: j.daily.temperature_2m_min[i],
        code: j.daily.weather_code[i]
      }))
    };
    weatherCache = { at: Date.now(), data };
    return data;
  } catch (e) {
    return weatherCache.data || { error: e.message };
  }
}

module.exports = { stats, weather, setPlace, searchPlace };
