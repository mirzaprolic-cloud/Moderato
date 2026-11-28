const apiPath = '/api/krizni-stab';
const roomLifetime = 8 * 60 * 60 * 1000;
const categories = new Set(['Spam', 'Uznemiravanje', 'Tehnički problem', 'Dogovor']);
const transitions = {
  open: new Set(['claimed', 'resolved']),
  claimed: new Set(['open', 'resolved']),
  resolved: new Set(['open'])
};

const json = (value, status = 200) => Response.json(value, {
  status,
  headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }
});

const failure = (message, status) => json({ error: message }, status);
const trim = (value, max) => typeof value === 'string' ? value.trim().slice(0, max) : '';
const token = () => Array.from(crypto.getRandomValues(new Uint8Array(32)),
  byte => byte.toString(16).padStart(2, '0')).join('');

function liveLink(value) {
  const input = trim(value, 400);
  if (/^@[a-z\d_.]{1,24}$/i.test(input)) {
    return 'https://www.tiktok.com/' + input + '/live';
  }
  try {
    const url = new URL(input);
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return '';
    const isLivePath = /^(?:\/)?@[a-z\d_.]{1,24}\/live\/?$/i.test(url.pathname);
    const isShortPath = /^\/[a-z\d]+\/?$/i.test(url.pathname);
    if ((['www.tiktok.com', 'tiktok.com'].includes(url.hostname) && isLivePath) ||
        (['vm.tiktok.com', 'vt.tiktok.com'].includes(url.hostname) && isShortPath)) {
      return url.origin + url.pathname;
    }
  } catch {
    // The field also accepts a TikTok handle.
  }
  return '';
}

async function readPayload(request) {
  const reader = request.body?.getReader();
  if (!reader) return null;
  let length = 0;
  let body = '';
  const decoder = new TextDecoder();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return JSON.parse(body + decoder.decode());
      length += value.byteLength;
      if (length > 8192) {
        await reader.cancel();
        return null;
      }
      body += decoder.decode(value, { stream: true });
    }
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

export async function handleCrisisApi(request, env) {
  const url = new URL(request.url);
  const method = request.method;
  if (!env.CRISIS_ROOMS) return failure('Krizni štab trenutno nije dostupan.', 503);
  if (method !== 'GET' && request.headers.get('Origin') !== url.origin) {
    return failure('Otvori zahtjev iz Shielda.', 403);
  }

  if (url.pathname === apiPath && method === 'POST') {
    const data = await readPayload(request);
    const name = trim(data?.name, 80);
    const live = liveLink(data?.live);
    if (!name || !live) return failure('Upiši naziv sobe i ispravan TikTok LIVE link ili @nik.', 400);
    const room = crypto.randomUUID();
    const stub = env.CRISIS_ROOMS.get(env.CRISIS_ROOMS.idFromName(room));
    const response = await stub.fetch('https://room.internal/create', {
      method: 'POST',
      body: JSON.stringify({ name, live })
    });
    if (!response.ok) return response;
    return json({ room, ...await response.json() }, 201);
  }

  const match = url.pathname.match(/^\/api\/krizni-stab\/([a-f0-9-]{36})(?:\/(cases|close))?$/);
  if (!match) return failure('Stranica nije pronađena.', 404);
  const access = request.headers.get('Authorization')?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
  if (!access) return failure('Otvori privatni poziv za sobu.', 401);
  const [, room, action = 'view'] = match;
  if ((action === 'view' && method !== 'GET') ||
      (action === 'cases' && !['POST', 'PATCH'].includes(method)) ||
      (action === 'close' && method !== 'POST')) {
    return failure('Radnja nije dostupna.', 405);
  }

  const data = action === 'cases' ? await readPayload(request) : null;
  if (action === 'cases' && (!data || typeof data !== 'object')) {
    return failure('Provjeri unos pa pokušaj ponovo.', 400);
  }
  const stub = env.CRISIS_ROOMS.get(env.CRISIS_ROOMS.idFromName(room));
  return stub.fetch('https://room.internal/' + action, {
    method,
    headers: { Authorization: access },
    body: data ? JSON.stringify(data) : undefined
  });
}

function roomView(room, role) {
  const { name, live, expires, closed, cases } = room;
  return json({
    name, live, expires, closed, cases, role,
    ...(role === 'streamer' ? { moderatorInvite: room.moderatorKey } : {})
  });
}

export class CrisisRoom {
  constructor(ctx) {
    this.storage = ctx.storage;
  }

  async fetch(request) {
    const action = new URL(request.url).pathname;
    const data = request.body ? await request.json() : null;

    if (action === '/create') {
      const room = {
        ...data,
        streamerKey: token(),
        moderatorKey: token(),
        expires: Date.now() + roomLifetime,
        closed: false,
        cases: []
      };
      await this.storage.setAlarm(room.expires);
      await this.storage.put('room', room);
      return json({ streamerKey: room.streamerKey }, 201);
    }

    const access = request.headers.get('Authorization');
    return this.storage.transaction(async storage => {
      const room = await storage.get('room');
      if (!room || room.expires <= Date.now()) return failure('Soba je istekla ili nije dostupna.', 404);
      const role = room.streamerKey === access ? 'streamer'
        : room.moderatorKey === access ? 'moderator' : null;
      if (!role) return failure('Poziv za ovu sobu nije važeći.', 403);
      if (action === '/view') return roomView(room, role);
      if (action === '/close' && role !== 'streamer') return failure('Sobu može završiti streamer.', 403);
      if (room.closed) return failure('Soba je završena.', 409);

      if (action === '/close') {
        room.closed = true;
      } else if (request.method === 'POST') {
        const message = trim(data?.message, 360);
        const author = role === 'streamer' ? 'Streamer' : trim(data?.author, 40) || 'Moderator';
        if (!categories.has(data?.category) || (!message && data?.urgent !== true)) {
          return failure('Odaberi kategoriju i napiši kratku poruku.', 400);
        }
        if (room.cases.length >= 80) return failure('Soba je dostigla 80 slučajeva.', 409);
        room.cases.push({
          id: crypto.randomUUID(), author, message, category: data.category,
          urgent: data.urgent === true, status: 'open', created: Date.now(),
          updatedBy: ''
        });
      } else {
        const item = room.cases.find(entry => entry.id === data?.id);
        if (!item) return failure('Slučaj nije pronađen.', 404);
        if (item.status !== data.expected || !transitions[item.status].has(data.status)) {
          return failure('Slučaj je u međuvremenu ažuriran. Osvježi pregled.', 409);
        }
        item.status = data.status;
        item.updatedBy = role === 'streamer' ? 'Streamer' : trim(data.author, 40) || 'Moderator';
      }

      await storage.put('room', room);
      return roomView(room, role);
    });
  }

  async alarm() {
    await this.storage.deleteAll();
  }
}
