import {
  loadConfig, log, todayStr, readState, writeState, withinTime, isWeekday,
  todayAt, minutesOfDay, parseHM, normText,
} from '../lib/util.mjs';
import { checkOoo } from '../lib/calendar.mjs';
import { pollAck, latestAnswer, publish, ntfyUrls } from '../lib/ntfy.mjs';
import { openChefbox, getState, submitOrder } from '../lib/chefbox.mjs';
import { matchTargets, pickRandom } from '../lib/match.mjs';
import { syncOrderToSparkyFitness } from '../lib/sparkyfitness.mjs';

const cfg = loadConfig();
const tz = cfg.times.timezone;
const now = new Date();
const date = todayStr(tz, now);
const dryRun = process.argv.includes('--dry-run');
const forceWindow = dryRun && process.argv.includes('--force-window');

function ackSince() {
  const ps = readState('ping', date);
  if (ps && ps.epoch) return ps.epoch;
  return Math.floor(todayAt(now, tz, cfg.times.ping) / 1000);
}

function isLastAttempt(at = new Date()) {
  const e = parseHM(cfg.times.orderEnd);
  return minutesOfDay(at, tz) >= e.h * 60 + e.m - 1;
}

async function notifyFailure(message) {
  if (dryRun) {
    log('order', `DRY RUN: would notify failure: ${message}`);
    return;
  }
  await publish(cfg, {
    title: 'Chefbox: comanda nu a fost trimisa',
    message,
    priority: 4,
    tags: 'warning',
    icon: cfg.ntfy.icon,
  }).catch((e) => log('order', `WARN failure notify failed: ${e.message}`));
}

async function main() {
  if (!forceWindow && !isWeekday(now, tz)) {
    log('order', 'weekend, skip');
    return;
  }
  if (!forceWindow && !withinTime(now, tz, cfg.times.orderStart, cfg.times.orderEnd)) {
    log('order', `outside order window ${cfg.times.orderStart}-${cfg.times.orderEnd}, skip`);
    return;
  }

  try {
    const r = await checkOoo(cfg, now);
    log('order', `calendar ooo=${r.ooo} stale=${r.stale} hits=${JSON.stringify(r.hits)}`);
    if (r.ooo) {
      log('order', 'skipquiet: OOO, no order');
      return;
    }
  } catch (e) {
    log('order', `WARN calendar failed: ${e.message}; continuing`);
  }

  try {
    const msgs = await pollAck(cfg, ackSince());
    const ans = latestAnswer(msgs);
    if (ans) log('order', `ack latest=${ans.value} at=${ans.time}`);
    if (ans && ans.value === 'out') {
      log('order', 'not coming, skip');
      return;
    }
  } catch (e) {
    log('order', `WARN ack poll failed: ${e.message}`);
  }

  const { browser, app } = await openChefbox(cfg);
  try {
    const st = await getState(app);
    const mine = Array.isArray(st.mine) ? st.mine : [];
    const my = mine.find((o) => normText(o.name) === normText(cfg.name));
    if (my) {
      log('order', `already ordered: ${JSON.stringify(my)}`);
      return;
    }
    if (!st.menuReady) {
      log('order', 'menu not ready, retry later');
      return;
    }

    const products = Array.isArray(st.products) ? st.products : [];
    const matches = matchTargets(products, cfg.targets, cfg.stopwords);
    log('order', `matches=${JSON.stringify(matches)}`);
    if (!matches.length) {
      log('order', 'no target dish on menu, retry later');
      if (isLastAttempt()) await notifyFailure('Nu am găsit niciun fel de mâncare țintă pe meniu până la ora limită.');
      return;
    }

    const chosen = pickRandom(matches);
    const items = [{ key: chosen.key, name: chosen.name, qty: cfg.qty }];
    log('order', `chosen target="${chosen.target}" dish="${chosen.name}" key=${chosen.key}`);

    if (dryRun) {
      log('order', `DRY RUN: would submit ${JSON.stringify(items)}`);
      return;
    }

    let res = await submitOrder(app, {
      deviceId: cfg.deviceId, name: cfg.name, note: cfg.note || '', items, confirmReplace: false,
    });
    log('order', `submit1=${JSON.stringify(res)}`);

    if (res && res.conflict) {
      res = await submitOrder(app, {
        deviceId: cfg.deviceId, name: cfg.name, note: cfg.note || '', items, confirmReplace: true,
      });
      log('order', `submit2(confirmReplace)=${JSON.stringify(res)}`);
    }

    if (res && res.ok) {
      const orderState = {
        date,
        at: Math.floor(Date.now() / 1000),
        target: chosen.target,
        key: chosen.key,
        name: chosen.name,
        items,
        response: res,
      };
      writeState('order', date, orderState);
      log('order', `ORDERED ${cfg.qty} x ${chosen.name}`);
      const { ackPublish } = ntfyUrls(cfg);
      await publish(cfg, {
        title: 'Chefbox: comanda plasata',
        message: `Am comandat automat ${cfg.qty} x ${chosen.name}. Poți anula cu „Nu vin”.`,
        actions: `http, Nu vin, ${ackPublish}, method=POST, body=out, clear=true`,
        priority: 3,
        tags: 'white_check_mark',
        icon: cfg.ntfy.icon,
      }).catch((e) => log('order', `WARN success notify failed: ${e.message}`));

      const cs = readState('cancel', date);
      if (cs && Number(cs.at) > Number(orderState.at)) {
        log('order', 'sparkyfitness skipped: order canceled after submit');
      } else {
        try {
          const sr = await syncOrderToSparkyFitness(cfg, {
            date, target: chosen.target, dish: chosen.name,
          });
          log('order', `sparkyfitness=${JSON.stringify(sr)}`);
        } catch (e) {
          log('order', `WARN sparkyfitness sync failed: ${e.message}`);
        }
      }
    } else {
      log('order', `submit failed: ${JSON.stringify(res)}`);
      if ((res && res.closed) || isLastAttempt()) {
        await notifyFailure(`Comanda nu a putut fi trimisă: ${res && (res.error || JSON.stringify(res))}`);
      }
    }
  } catch (e) {
    log('order', `ERROR ${e.stack || e.message}`);
    if (isLastAttempt()) await notifyFailure(`Eroare: ${e.message}`);
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
}

try {
  await main();
} catch (e) {
  log('order', `FATAL ${e.stack || e.message}`);
  if (withinTime(new Date(), tz, cfg.times.orderStart, cfg.times.orderEnd) && isLastAttempt()) {
    await notifyFailure(`Eroare: ${e.message}`).catch(() => {});
  }
  process.exitCode = 1;
}
