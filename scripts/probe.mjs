import { loadConfig } from '../lib/util.mjs';
import { openChefbox, getState } from '../lib/chefbox.mjs';
import { matchTargets } from '../lib/match.mjs';

const cfg = loadConfig();
const showAll = process.argv.includes('--all');

const { browser, app } = await openChefbox(cfg);
try {
  const st = await getState(app);
  const products = Array.isArray(st.products) ? st.products : [];
  console.log(JSON.stringify({
    menuReady: st.menuReady,
    deadline: st.deadline,
    secondsLeft: st.secondsLeft,
    client: st.client,
    dateLong: st.dateLong,
    maxQty: st.maxQty,
    deviceId: st.deviceId,
    mine: st.mine,
    productCount: products.length,
  }, null, 2));

  if (showAll) {
    for (const p of products) console.log(`${p.cat} | ${p.name} | ${p.key}`);
  }

  console.log('TARGET MATCHES:', JSON.stringify(matchTargets(products, cfg.targets, cfg.stopwords), null, 2));
} finally {
  await browser.close();
}
