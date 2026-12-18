import { loadConfig } from '../lib/util.mjs';
import { checkOoo } from '../lib/calendar.mjs';

const cfg = loadConfig();

try {
  const r = await checkOoo(cfg);
  console.log(JSON.stringify({
    date: r.date,
    ooo: r.ooo,
    stale: r.stale,
    ageMin: r.ageMin == null ? null : Math.round(r.ageMin),
    eventCount: r.eventCount,
    hits: r.hits,
    url: r.url,
  }, null, 2));
  if (r.stale) console.error('WARNING: calendar JSON is stale');
} catch (e) {
  console.error('CALENDAR ERROR:', e.message);
  process.exitCode = 1;
}
