import { loadConfig, log, todayStr, readState } from '../lib/util.mjs';
import { syncOrderToSparkyFitness, removeSparkyFitnessOrder } from '../lib/sparkyfitness.mjs';

const cfg = loadConfig();

function argValue(name) {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : null;
}

const date = argValue('--date') || todayStr(cfg.times.timezone);
const dryRun = process.argv.includes('--dry-run');
const remove = process.argv.includes('--remove');
const order = readState('order', date);
const target = argValue('--target') || (order && order.target) || '';
const dish = argValue('--dish') || (order && order.name) || '';

try {
  if (remove) {
    const r = await removeSparkyFitnessOrder(cfg, date);
    log('sparkyfitness', `remove ${JSON.stringify(r)}`);
    console.log(JSON.stringify(r, null, 2));
  } else {
    if (!target && !dish) {
      throw new Error(`no target/dish for ${date}; pass --target/--dish or record an order`);
    }
    const r = await syncOrderToSparkyFitness(cfg, { date, target, dish, dryRun });
    log('sparkyfitness', `sync ${JSON.stringify(r)}`);
    console.log(JSON.stringify(r, null, 2));
  }
} catch (e) {
  log('sparkyfitness', `ERROR ${e.message}`);
  console.error(e.message);
  process.exitCode = 1;
}
