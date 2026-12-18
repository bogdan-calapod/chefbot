import {
  loadConfig, log, todayStr, readState, writeState, withinTime, todayAt, sleep, normText, isWeekday,
} from '../lib/util.mjs';
import { checkOoo } from '../lib/calendar.mjs';
import { pollAck, latestAnswer, publish } from '../lib/ntfy.mjs';
import { openChefbox, getState, cancelOrder } from '../lib/chefbox.mjs';
import { removeSparkyFitnessOrder } from '../lib/sparkyfitness.mjs';

const cfg = loadConfig();
const tz = cfg.times.timezone;
const date = todayStr(tz);
const dryRun = process.argv.includes('--dry-run');
const once = process.argv.includes('--once');
const forceWindow = dryRun && process.argv.includes('--force-window');

function ackSince() {
  const ps = readState('ping', date);
  return (ps && ps.epoch) || Math.floor(todayAt(new Date(), tz, cfg.times.ping) / 1000);
}

async function main() {
  if (!forceWindow && !isWeekday(new Date(), tz)) {
    log('watch', 'weekend, skip');
    return;
  }
  if (!forceWindow && !withinTime(new Date(), tz, cfg.times.orderStart, cfg.times.watchEnd)) {
    log('watch', `outside watch window ${cfg.times.orderStart}-${cfg.times.watchEnd}, skip`);
    return;
  }

  let browser = null;
  let app = null;
  let cancelled = false;
  let cancelTries = 0;
  let lastOoo = 0;
  let lastOrderRefresh = 0;
  let lastAckTime = 0;
  let hasOrder = false;
  let outSeen = false;
  let oooSeen = false;
  let orderName = cfg.name;

  const dropBrowser = async () => {
    app = null;
    if (browser) {
      await browser.close().catch(() => {});
      browser = null;
    }
  };

  const ensure = async () => {
    if (app) return;
    const r = await openChefbox(cfg);
    browser = r.browser;
    app = r.app;
  };

  const refresh = async () => {
    try {
      await ensure();
      const st = await getState(app);
      const mine = Array.isArray(st.mine) ? st.mine : [];
      const my = mine.find((o) => normText(o.name) === normText(cfg.name));
      const os = readState('order', date);
      if (my) orderName = my.name;
      else if (os && os.name) orderName = os.name;
      hasOrder = !!my || !!(os && os.key);
      return { st, my, os };
    } catch (e) {
      log('watch', `WARN state failed: ${e.message}`);
      await dropBrowser();
      return null;
    }
  };

  const cancel = async (reason, human) => {
    if (cancelled) return;
    if (dryRun) {
      log('watch', `DRY RUN: would cancel (${reason}: ${human})`);
      cancelled = true;
      return;
    }
    try {
      await ensure();
      const res = await cancelOrder(app, { deviceId: cfg.deviceId, name: orderName });
      log('watch', `cancel reason=${reason} name=${orderName} res=${JSON.stringify(res)}`);
      if (res && res.ok) {
        writeState('cancel', date, { date, at: Math.floor(Date.now() / 1000), reason, name: orderName, response: res });
        cancelled = true;
        await publish(cfg, {
          title: 'Chefbox: comanda anulata',
          message: `Comanda a fost anulată (${human}).`,
          priority: 4,
          tags: 'warning',
          icon: cfg.ntfy.icon,
        }).catch((e) => log('watch', `WARN cancel notify failed: ${e.message}`));

        try {
          const sr = await removeSparkyFitnessOrder(cfg, date);
          log('watch', `sparkyfitness remove=${JSON.stringify(sr)}`);
        } catch (e) {
          log('watch', `WARN sparkyfitness remove failed: ${e.message}`);
        }
      } else if (res && res.closed) {
        cancelled = true;
        await publish(cfg, {
          title: 'Chefbox: comanda nu a putut fi anulata',
          message: 'Comenzile s-au închis; nu am putut anula comanda.',
          priority: 4,
          tags: 'warning',
          icon: cfg.ntfy.icon,
        }).catch((e) => log('watch', `WARN closed notify failed: ${e.message}`));
      } else {
        cancelTries++;
        log('watch', `cancel failed (try ${cancelTries}); will retry`);
        if (cancelTries >= 5) {
          cancelled = true;
          log('watch', 'giving up on cancel after 5 attempts');
        }
      }
    } catch (e) {
      log('watch', `WARN cancel error: ${e.message}`);
      await dropBrowser();
    }
  };

  log('watch', `start ackSince=${ackSince()} until=${cfg.times.watchEnd}`);

  try {
    while (withinTime(new Date(), tz, cfg.times.orderStart, cfg.times.watchEnd)) {
      try {
        const msgs = await pollAck(cfg, ackSince());
        const ans = latestAnswer(msgs);
        if (ans && ans.time !== lastAckTime) {
          lastAckTime = ans.time;
          log('watch', `ack latest=${ans.value} at=${ans.time}`);
          if (ans.value === 'in') {
            outSeen = false;
          } else if (ans.value === 'out') {
            outSeen = true;
            const r = await refresh();
            if (r && (r.my || r.os)) {
              await cancel('ack out', 'ai spus că nu vii');
              break;
            }
            log('watch', 'not coming but no order yet; order job will skip');
          }
        }
      } catch (e) {
        log('watch', `WARN ack failed: ${e.message}`);
      }

      if (Date.now() - lastOoo > 10 * 60 * 1000) {
        lastOoo = Date.now();
        try {
          const o = await checkOoo(cfg);
          if (o.ooo) {
            oooSeen = true;
            log('watch', `OOO ${JSON.stringify(o.hits)}`);
            const r = await refresh();
            if (r && (r.my || r.os)) {
              await cancel('OOO', 'ești out of office');
              break;
            }
            log('watch', 'OOO but no order yet; order job will skip');
          }
        } catch (e) {
          log('watch', `WARN ooo failed: ${e.message}`);
        }
      }

      if (Date.now() - lastOrderRefresh > 2 * 60 * 1000) {
        lastOrderRefresh = Date.now();
        await refresh();
        if (hasOrder && !cancelled) {
          if (outSeen) {
            await cancel('ack out', 'ai spus că nu vii');
            break;
          }
          if (oooSeen) {
            await cancel('OOO', 'ești out of office');
            break;
          }
        }
      }

      if (cancelled) break;
      if (once) break;
      await sleep(30000);
    }
  } finally {
    await dropBrowser();
  }

  log('watch', `end cancelled=${cancelled} hasOrder=${hasOrder}`);
}

try {
  await main();
} catch (e) {
  log('watch', `FATAL ${e.stack || e.message}`);
  process.exitCode = 1;
}
