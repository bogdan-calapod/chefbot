import { chromium } from 'playwright';

export async function openChefbox(cfg, { headless = true, waitMs = 60000 } = {}) {
  const browser = await chromium.launch({
    headless,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });

  try {
    const context = await browser.newContext({
      locale: 'ro-RO',
      timezoneId: cfg.times.timezone,
    });

    await context.addInitScript(({ id }) => {
      try { localStorage.setItem('cmd_device', id); } catch { /* ignore */ }
    }, { id: cfg.deviceId });

    const page = await context.newPage();
    await page.goto(cfg.chefboxUrl, { waitUntil: 'domcontentloaded', timeout: 60000 });

    let app = null;
    const deadline = Date.now() + waitMs;
    while (Date.now() < deadline && !app) {
      for (const f of page.frames()) {
        try {
          const ready = await f.evaluate(() => typeof S !== 'undefined' && !!S.state);
          if (ready) { app = f; break; }
        } catch {
          // frame not ready / navigating
        }
      }
      if (!app) await page.waitForTimeout(250);
    }

    if (!app) throw new Error('Chefbox app frame with state not found');
    return { browser, context, page, app };
  } catch (e) {
    await browser.close().catch(() => {});
    throw e;
  }
}

export async function getState(app) {
  return app.evaluate(async () => {
    const st = await call('api_state', deviceId());
    return {
      ...(st || {}),
      deviceId: deviceId(),
      now: Date.now(),
      t0: S.t0,
      secondsLeft: S.secondsLeft,
    };
  });
}

export async function submitOrder(app, { deviceId, name, note, items, confirmReplace }) {
  return app.evaluate(async (payload) => {
    return call('api_submit', payload);
  }, {
    deviceId,
    name,
    note: note || '',
    items,
    confirmReplace: !!confirmReplace,
    pin: '',
  });
}

export async function cancelOrder(app, { deviceId, name }) {
  return app.evaluate(async (payload) => {
    return call('api_cancel', { ...payload, pin: '' });
  }, { deviceId, name });
}
