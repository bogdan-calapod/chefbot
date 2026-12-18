import { dayWindow, loadEnv, normText } from './util.mjs';

export async function fetchEvents(cfg, env) {
  const { url, user, eventsPath } = cfg.calendar;
  const pass = env.NC_APP_PASSWORD;
  if (!pass) throw new Error('NC_APP_PASSWORD missing in ~/.config/chefbox/nextcloud.env');

  const base = url.replace(/\/$/, '');
  const rel = eventsPath.split('/').filter(Boolean).map(encodeURIComponent).join('/');
  const full = `${base}/remote.php/dav/files/${encodeURIComponent(user)}/${rel}`;
  const auth = 'Basic ' + Buffer.from(`${user}:${pass}`).toString('base64');

  const res = await fetch(full, {
    headers: { Authorization: auth, Accept: 'application/json' },
  });
  if (!res.ok) throw new Error(`WebDAV ${res.status} ${res.statusText}`);

  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(`invalid JSON from WebDAV (${text.slice(0, 120)})`);
  }
  return { data, url: full };
}

function epochMs(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return NaN;
  return Math.abs(n) < 1e12 ? Math.round(n * 1000) : Math.round(n);
}

export function evaluateOoo(cfg, data, now = new Date()) {
  const tz = cfg.calendar.timezone;
  const { start, end, date } = dayWindow(now, tz);
  const events = Array.isArray(data.events) ? data.events : [];
  const showAs = new Set(cfg.oooShowAs.map((s) => String(s).toLowerCase()));
  const keywords = (cfg.keywords || []).map(normText).filter(Boolean);

  const hits = [];
  for (const e of events) {
    const s = epochMs(e.start);
    const en = epochMs(e.end);
    if (!Number.isFinite(s) || !Number.isFinite(en)) continue;
    if (!(s < end && en > start)) continue;

    const sa = String(e.show_as || '').toLowerCase();
    const title = String(e.title || '');
    const hay = ` ${normText(title)} `;
    const kw = keywords.find((k) => hay.includes(` ${k} `));
    const byShowAs = showAs.has(sa);

    if (byShowAs || kw) {
      hits.push({
        title,
        show_as: sa,
        all_day: !!e.all_day,
        start: s,
        end: en,
        reason: byShowAs ? `show_as=${sa}` : `keyword=${kw}`,
      });
    }
  }

  const raw = Number(data.fetched_at) || 0;
  const fetchedAt = raw > 1e12 ? Math.round(raw / 1000) : raw;
  const ageMin = fetchedAt ? (Date.now() - fetchedAt * 1000) / 60000 : null;
  const stale = ageMin == null || ageMin > cfg.calendar.maxAgeMinutes;

  return {
    date,
    start,
    end,
    hits,
    ooo: hits.length > 0,
    fetchedAt,
    ageMin,
    stale,
    eventCount: events.length,
  };
}

export async function checkOoo(cfg, now = new Date()) {
  const env = loadEnv();
  const { data, url } = await fetchEvents(cfg, env);
  const r = evaluateOoo(cfg, data, now);
  return { ...r, url };
}
