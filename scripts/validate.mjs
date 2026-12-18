import { loadConfig, todayStr, readState, normText, localParts } from '../lib/util.mjs';
import { openChefbox, getState } from '../lib/chefbox.mjs';

const cfg = loadConfig();
const tz = cfg.times.timezone;
const now = new Date();
const date = todayStr(tz, now);
const p = localParts(now, tz);
const os = readState('order', date);

function fmt(items) {
  return items.map((i) => `${i.qty} x ${i.name}`).join(', ');
}

async function main() {
  if (!os) {
    console.log(`Chefbox order validation ${date} ${p.hour}:${p.minute}:${p.second} ${tz}`);
    console.log('result:   NO RECORDED ORDER FOR TODAY');
    return;
  }

  const { browser, app } = await openChefbox(cfg);
  try {
    const st = await getState(app);
    const mine = (st.mine || []).find((o) => normText(o.name) === normText(cfg.name));
    const expected = Array.isArray(os.items) ? os.items : [];
    const actual = (mine && Array.isArray(mine.items)) ? mine.items : [];
    const match = !!mine && expected.length === actual.length &&
      expected.every((e) => actual.some((a) => a.name === e.name && a.qty === e.qty));

    console.log(`Chefbox order validation ${date} ${p.hour}:${p.minute}:${p.second} ${tz}`);
    console.log(`app:      ${mine ? `${mine.name} at ${mine.time}: ${fmt(actual)}` : 'order not present in app'}`);
    console.log(`recorded: ${os.target} at ${(os.response && os.response.order && os.response.order.time) || '?'}: ${fmt(expected)}`);
    console.log(`menu:     ready=${st.menuReady} deadline=${st.deadline} secondsLeft=${st.secondsLeft}`);
    console.log(`result:   ${match ? 'MATCH' : 'MISMATCH'}`);
    if (!match) process.exitCode = 1;
  } finally {
    await browser.close();
  }
}

try {
  await main();
} catch (e) {
  console.error(`validation error: ${e.stack || e.message}`);
  process.exitCode = 1;
}
