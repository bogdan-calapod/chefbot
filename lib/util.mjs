import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const CONFIG_PATH = path.join(ROOT, 'config.json');
export const ENV_PATH = path.join(process.env.HOME || '/home/paseo', '.config/chefbox/nextcloud.env');

export function loadConfig() {
  return JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
}

export function loadEnv() {
  const out = {};
  if (!fs.existsSync(ENV_PATH)) return out;
  for (const line of fs.readFileSync(ENV_PATH, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    let v = m[2];
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    out[m[1]] = v;
  }
  return out;
}

export function localParts(now, tz) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hour12: false,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
    weekday: 'short',
  }).formatToParts(now);
  const m = {};
  for (const p of parts) if (p.type !== 'literal') m[p.type] = p.value;
  if (m.hour === '24') m.hour = '00';
  return m;
}

export function todayStr(tz, now = new Date()) {
  const p = localParts(now, tz);
  return `${p.year}-${p.month}-${p.day}`;
}

// UTC epoch for a wall-clock time in tz (handles DST).
export function zonedTimeToUtc(y, month, day, h = 0, mi = 0, s = 0, tz) {
  const guess = Date.UTC(y, month - 1, day, h, mi, s);
  let utc = guess;
  for (let i = 0; i < 4; i++) {
    const p = localParts(new Date(utc), tz);
    const asUTC = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
    const offset = asUTC - utc;
    const next = guess - offset;
    if (next === utc) break;
    utc = next;
  }
  return utc;
}

export function zonedMidnight(y, month, day, tz) {
  return zonedTimeToUtc(y, month, day, 0, 0, 0, tz);
}

export function dayWindow(now, tz) {
  const p = localParts(now, tz);
  const y = +p.year, mo = +p.month, d = +p.day;
  const start = zonedMidnight(y, mo, d, tz);
  const next = new Date(Date.UTC(y, mo - 1, d + 1));
  const end = zonedMidnight(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), tz);
  return { start, end, date: `${p.year}-${p.month}-${p.day}`, weekday: p.weekday };
}

export function parseHM(s) {
  const [h, m] = String(s).split(':').map(Number);
  return { h: h || 0, m: m || 0 };
}

export function minutesOfDay(now, tz) {
  const p = localParts(now, tz);
  return +p.hour * 60 + +p.minute;
}

export function withinTime(now, tz, startHM, endHM) {
  const m = minutesOfDay(now, tz);
  const s = parseHM(startHM), e = parseHM(endHM);
  return m >= s.h * 60 + s.m && m <= e.h * 60 + e.m;
}

export function todayAt(now, tz, hm) {
  const p = localParts(now, tz);
  const { h, m } = parseHM(hm);
  return zonedTimeToUtc(+p.year, +p.month, +p.day, h, m, 0, tz);
}

export function isWeekday(now, tz) {
  const p = localParts(now, tz);
  return !['Sat', 'Sun'].includes(p.weekday);
}

export function normText(s) {
  return String(s || '').normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function log(tag, msg) {
  const tz = 'Europe/Bucharest';
  const now = new Date();
  const p = localParts(now, tz);
  const stamp = `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second}`;
  const line = `[${stamp}] ${msg}`;
  const dir = path.join(ROOT, 'logs');
  fs.mkdirSync(dir, { recursive: true });
  fs.appendFileSync(path.join(dir, `${p.year}-${p.month}-${p.day}.log`), line + '\n');
  console.log(`${tag}: ${msg}`);
}

export function statePath(name, date) {
  return path.join(ROOT, 'state', `${name}-${date}.json`);
}

export function readState(name, date) {
  try { return JSON.parse(fs.readFileSync(statePath(name, date), 'utf8')); } catch { return null; }
}

export function writeState(name, date, obj) {
  const dir = path.join(ROOT, 'state');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(statePath(name, date), JSON.stringify(obj, null, 2) + '\n');
}

export function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}
