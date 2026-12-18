import { loadConfig, log, todayStr, isWeekday, writeState } from '../lib/util.mjs';
import { checkOoo } from '../lib/calendar.mjs';
import { publish, ntfyUrls } from '../lib/ntfy.mjs';

const cfg = loadConfig();
const tz = cfg.times.timezone;
const now = new Date();
const date = todayStr(tz, now);

async function main() {
  if (!isWeekday(now, tz)) {
    log('ping', 'weekend, skip');
    return;
  }

  let ooo = false;
  try {
    const r = await checkOoo(cfg, now);
    ooo = r.ooo;
    log('ping', `calendar ooo=${r.ooo} stale=${r.stale} ageMin=${r.ageMin == null ? 'n/a' : Math.round(r.ageMin)} hits=${JSON.stringify(r.hits)}`);
    if (r.stale) {
      await publish(cfg, {
        title: 'Chefbox: calendarul e vechi',
        message: 'Calendarul PdQ nu e proaspăt; verifică outlook-sync. Comand oricum dacă nu răspunzi.',
        priority: 3,
        tags: 'warning',
        icon: cfg.ntfy.icon,
      }).catch((e) => log('ping', `WARN stale notify failed: ${e.message}`));
    }
  } catch (e) {
    log('ping', `WARN calendar failed: ${e.message}`);
    await publish(cfg, {
      title: 'Chefbox: calendar indisponibil',
      message: 'Nu am putut citi calendarul PdQ; mă bazez pe răspunsul tău.',
      priority: 3,
      tags: 'warning',
      icon: cfg.ntfy.icon,
    }).catch((err) => log('ping', `WARN error notify failed: ${err.message}`));
  }

  if (ooo) {
    log('ping', 'skipquiet: OOO, no ping');
    return;
  }

  const { ackPublish } = ntfyUrls(cfg);
  const actions = [
    `http, Vin in birou, ${ackPublish}, method=POST, body=in, clear=true`,
    `http, Nu vin, ${ackPublish}, method=POST, body=out, clear=true`,
  ].join('; ');

  const res = await publish(cfg, {
    title: 'Chefbox - comanzi pranz azi?',
    message: 'Comand prânzul azi? Dacă nu răspunzi, comand o porție.',
    actions,
    priority: 4,
    tags: 'knife_fork_plate',
    icon: cfg.ntfy.icon,
  });

  writeState('ping', date, {
    date,
    epoch: Math.floor(now.getTime() / 1000),
    ackTopic: cfg.ntfy.ackTopic,
    id: res.id || null,
  });
  log('ping', `published ping id=${res.id || '?'} ack=${cfg.ntfy.ackTopic}`);
}

try {
  await main();
} catch (e) {
  log('ping', `FATAL ${e.stack || e.message}`);
  process.exitCode = 1;
}
