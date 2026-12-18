import fs from 'node:fs';
import path from 'node:path';
import { ROOT, loadConfig, todayStr, readState, localParts, withinTime } from '../lib/util.mjs';
import { pollAck, latestAnswer } from '../lib/ntfy.mjs';

const cfg = loadConfig();
const tz = cfg.times.timezone;
const now = new Date();
const date = todayStr(tz, now);
const p = localParts(now, tz);
const ping = readState('ping', date);
const order = readState('order', date);
const cancel = readState('cancel', date);

function clock(epoch) {
  const q = localParts(new Date(Number(epoch) * 1000), tz);
  return `${q.hour}:${q.minute}:${q.second}`;
}

console.log(`Chefbox ${date} ${p.hour}:${p.minute}:${p.second} ${tz}`);
console.log(`window: order ${cfg.times.orderStart}-${cfg.times.orderEnd}, watch ${cfg.times.orderStart}-${cfg.times.watchEnd}`);
console.log(`ping:   ${ping ? `${clock(ping.epoch)} id=${ping.id || '?'}` : 'not sent'}`);

if (ping) {
  try {
    const ans = latestAnswer(await pollAck(cfg, ping.epoch));
    console.log(`ack:    ${ans ? `${ans.value} at=${clock(ans.time)}` : 'no answer'}`);
  } catch (e) {
    console.log(`ack:    unavailable (${e.message})`);
  }
}

const items = order && Array.isArray(order.items) ? order.items : [];
console.log(`order:  ${order ? `${items.map((i) => `${i.qty} x ${i.name}`).join(', ')} at=${clock(order.at)} target=${order.target}` : 'none'}`);
console.log(`cancel: ${cancel ? `${cancel.reason} at=${clock(cancel.at)} name=${cancel.name}` : 'none'}`);
console.log(`watch:  ${withinTime(now, tz, cfg.times.orderStart, cfg.times.watchEnd) ? 'inside window; check pgrep -af watch.mjs' : 'outside window'}`);

const logPath = path.join(ROOT, 'logs', `${date}.log`);
console.log(`log:    ${logPath}`);
console.log(`state:  ${path.join(ROOT, 'state')}`);

if (fs.existsSync(logPath)) {
  const lines = fs.readFileSync(logPath, 'utf8').trimEnd().split('\n');
  console.log('recent:');
  for (const line of lines.slice(-20)) console.log(`  ${line}`);
}
