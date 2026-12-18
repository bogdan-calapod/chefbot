export function ntfyUrls(cfg) {
  const server = cfg.ntfy.server.replace(/\/$/, '');
  const local = cfg.ntfy.localPollBase.replace(/\/$/, '');
  return {
    publish: `${server}/${cfg.ntfy.publishTopic}`,
    ackPublish: `${server}/${cfg.ntfy.ackTopic}`,
    ackPoll: `${local}/${cfg.ntfy.ackTopic}/json`,
  };
}

export async function publish(cfg, { title, message, actions, priority, tags, icon }) {
  const { publish: url } = ntfyUrls(cfg);
  const headers = { 'Content-Type': 'text/plain; charset=utf-8' };
  if (title) headers.Title = asciiHeader(title);
  if (actions) headers.Actions = asciiHeader(actions);
  if (priority != null) headers.Priority = String(priority);
  if (tags) headers.Tags = asciiHeader(tags);
  if (icon) headers.Icon = String(icon).trim();

  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: message || '',
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`ntfy publish ${res.status} ${body.slice(0, 160)}`);
  }
  return res.json().catch(() => ({}));
}

export async function pollAck(cfg, sinceEpoch) {
  const { ackPoll } = ntfyUrls(cfg);
  const u = new URL(ackPoll);
  u.searchParams.set('poll', '1');
  u.searchParams.set('since', String(Math.max(0, Math.floor(sinceEpoch))));

  const res = await fetch(u, { headers: { Accept: 'application/x-ndjson' } });
  if (!res.ok) throw new Error(`ntfy poll ${res.status} ${res.statusText}`);

  const text = await res.text();
  const msgs = [];
  for (const line of text.split('\n')) {
    const t = line.trim();
    if (!t) continue;
    try {
      const j = JSON.parse(t);
      if (j.event === 'message') msgs.push(j);
    } catch {
      // ignore partial/non-JSON lines
    }
  }
  return msgs;
}

export function latestAnswer(msgs) {
  let best = null;
  for (const m of msgs) {
    const v = String(m.message || '').trim().toLowerCase();
    if (v !== 'in' && v !== 'out') continue;
    if (!best || Number(m.time || 0) >= Number(best.time || 0)) {
      best = { value: v, time: Number(m.time || 0), id: m.id };
    }
  }
  return best;
}

// HTTP header values must be ASCII; Romanian diacritics are transliterated.
function asciiHeader(s) {
  return String(s)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7E]/g, '')
    .trim();
}
