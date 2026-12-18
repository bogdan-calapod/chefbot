import assert from 'node:assert/strict';
import { loadConfig, dayWindow } from '../lib/util.mjs';
import { evaluateOoo } from '../lib/calendar.mjs';

const cfg = loadConfig();
const now = new Date('2026-12-11T09:00:00+02:00');
const { start, end } = dayWindow(now, cfg.calendar.timezone);
const base = { fetched_at: Math.floor(Date.now() / 1000) };
const ev = (over) => ({ start, end, all_day: true, show_as: 'busy', title: 'x', ...over });

const cases = [
  ['oof', [ev({ show_as: 'oof' })], true],
  ['workingElsewhere', [ev({ show_as: 'workingElsewhere' })], true],
  ['busy', [ev({ show_as: 'busy' })], false],
  ['keyword concediu', [ev({ title: 'Concediu' })], true],
  ['keyword wfh', [ev({ title: 'WFH azi' })], true],
  ['holiday false positive', [ev({ title: 'PowerPoint Palooza: Holidays Edition' })], false],
  ['tomorrow only', [ev({ start: end + 3600e3, end: end + 7200e3, title: 'Concediu' })], false],
  ['multi-day overlap', [ev({ start: start - 3600e3, end: end + 3600e3, title: 'Concediu' })], true],
];

for (const [name, events, expected] of cases) {
  const r = evaluateOoo(cfg, { ...base, events }, now);
  assert.equal(r.ooo, expected, `${name}: expected ${expected} got ${r.ooo} hits=${JSON.stringify(r.hits)}`);
  console.log('ok', name, r.hits.map((h) => h.reason).join(','));
}

const stale = evaluateOoo(cfg, { fetched_at: Math.floor(Date.now() / 1000) - 3 * 3600, events: [] }, now);
assert.equal(stale.stale, true);
console.log('ok stale');

console.log('ALL CALENDAR TESTS PASSED');
