export const crisisPage = `<!doctype html>
<html lang="bs">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'">
<title>Krizni štab · Shield V4</title>
<style>
  :root { color-scheme:dark; font:16px system-ui,sans-serif; background:#0b1424; color:#eff6fc; }
  * { box-sizing:border-box; }
  [hidden] { display:none !important; }
  body { margin:0 auto; max-width:760px; padding:clamp(16px,5vw,40px); }
  h1 { font-size:clamp(2rem,7vw,3.25rem); margin:12px 0; letter-spacing:-.04em; }
  h2 { margin:0 0 8px; font-size:1.3rem; overflow-wrap:anywhere; }
  p { line-height:1.5; overflow-wrap:anywhere; }
  a { color:#8aecdb; }
  section { background:#142238; border:1px solid #304359; border-radius:16px; margin:18px 0; padding:18px; }
  label { display:block; margin:12px 0; }
  input,select,textarea { width:100%; margin:5px 0 0; padding:11px; border:1px solid #67809a; border-radius:8px; background:#0b1525; color:inherit; font:inherit; }
  textarea { resize:vertical; }
  button,.button { display:inline-block; padding:11px 14px; border:1px solid transparent; border-radius:9px; background:#92efdf; color:#09221e; text-decoration:none; cursor:pointer; font:inherit; font-weight:700; }
  .secondary { background:#202f47; border-color:#607893; color:#eff6fc; }
  button:disabled { opacity:.6; cursor:wait; }
  :focus-visible { outline:2px solid #ffd786; outline-offset:3px; }
  .actions { display:flex; gap:8px; flex-wrap:wrap; }
  .muted { color:#afc1d6; }
  .urgent { padding:12px; border:1px solid #e88065; border-radius:9px; background:#3f252d; color:#ffe9e2; }
  article { border-top:1px solid #42546c; padding:12px 0; }
  article:first-of-type { margin-top:12px; }
  article p { margin:6px 0; white-space:pre-wrap; }
  [role=status] { min-height:1.4em; }
</style>
<a href="/">← Shield V4</a>
<h1>Krizni štab</h1>
<main>
  <section id="create" hidden>
    <h2>Otvori privatnu sobu</h2>
    <form id="create-form">
      <label>Naziv sobe<input id="room-name" maxlength="80" required placeholder="Npr. Večernji LIVE"></label>
      <label>TikTok LIVE link ili @nik<input id="live-link" maxlength="400" required autocapitalize="none" placeholder="@mojprofil"></label>
      <button type="submit">Otvori sobu</button>
    </form>
  </section>
  <section id="room" hidden>
    <div class="muted" id="room-role"></div>
    <h2 id="room-title"></h2>
    <p class="muted" id="room-time"></p>
    <div class="actions">
      <a class="button" id="open-live" target="_blank" rel="noopener noreferrer">Otvori TikTok LIVE</a>
      <button class="secondary" id="copy-invite" type="button" hidden>Kopiraj poziv moderatoru</button>
      <button class="secondary" id="close-room" type="button" hidden>Završi sobu</button>
    </div>
    <label id="invite-label" hidden>Privatni poziv<input id="invite-url" readonly></label>
    <p id="urgent" class="urgent" role="alert" hidden></p>
  </section>
  <section id="new-case" hidden>
    <h2>Pošalji poruku ili prijavi slučaj</h2>
    <form id="case-form">
      <label id="author-label" hidden>Ime moderatora<input id="author" maxlength="40"></label>
      <label>Kategorija<select id="category"><option>Spam</option><option>Uznemiravanje</option><option>Tehnički problem</option><option>Dogovor</option></select></label>
      <label>Poruka<textarea id="message" maxlength="360" rows="3" placeholder="Kratko opiši šta se dogodilo."></textarea></label>
      <div class="actions">
        <button type="submit" value="normal">Pošalji</button>
        <button type="submit" value="urgent" class="secondary">Treba hitna pomoć</button>
      </div>
    </form>
  </section>
  <p id="status" role="status"></p>
  <section id="cases" hidden>
    <h2>Slučajevi i poruke</h2>
    <div id="case-list"></div>
  </section>
</main>
<script>
'use strict';
const byId = id => document.getElementById(id);
const statusLine = byId('status');
const endpoint = '/api/krizni-stab';
const roomPage = '/krizni-stab';
const roomAddress = new URL(location.href);
let roomId = roomAddress.searchParams.get('soba') || '';
const keyName = () => 'shield-crisis:' + roomId;
let access = roomAddress.hash.slice(1);
let currentRoom;
let signature = '';
let pending = false;
let requestRevision = 0;
const clock = new Intl.DateTimeFormat('bs-BA', { hour: '2-digit', minute: '2-digit' });
const labels = { open: 'Otvoren', claimed: 'Preuzet', resolved: 'Riješen' };

function rememberAccess() {
  try { sessionStorage.setItem(keyName(), access); } catch {}
}

if (/^[a-f0-9]{64}$/.test(access)) {
  rememberAccess();
  history.replaceState(null, '', roomAddress.pathname + roomAddress.search);
} else if (roomId) {
  try { access = sessionStorage.getItem(keyName()) || ''; } catch {}
}

async function api(path, method = 'GET', data) {
  const headers = new Headers();
  if (access) headers.set('Authorization', 'Bearer ' + access);
  if (data) headers.set('Content-Type', 'application/json');
  const response = await fetch(endpoint + path, {
    method, headers, body: data ? JSON.stringify(data) : undefined
  });
  const result = await response.json();
  if (!response.ok) {
    const error = new Error(result.error || 'Zahtjev nije uspio.');
    error.code = response.status;
    throw error;
  }
  return result;
}

function node(tag, content, className) {
  const element = document.createElement(tag);
  element.textContent = content;
  if (className) element.className = className;
  return element;
}

function show(snapshot) {
  const nextSignature = JSON.stringify(snapshot);
  if (signature === nextSignature) return;
  signature = nextSignature;
  currentRoom = snapshot;
  const isStreamer = snapshot.role === 'streamer';
  const open = !snapshot.closed;
  byId('room').hidden = false;
  byId('cases').hidden = false;
  byId('create').hidden = true;
  byId('new-case').hidden = !open;
  byId('room-role').textContent = isStreamer ? 'Streamer' : 'Moderator';
  byId('room-title').textContent = snapshot.name;
  byId('room-time').textContent = (open ? 'Soba je otvorena' : 'Soba je završena') +
    ' · podaci ističu u ' + clock.format(snapshot.expires);
  byId('open-live').href = snapshot.live;
  byId('author-label').hidden = isStreamer;
  byId('copy-invite').hidden = !(open && isStreamer);
  byId('close-room').hidden = !(open && isStreamer);
  const urgent = open ? snapshot.cases.filter(item => item.urgent && item.status !== 'resolved') : [];
  byId('urgent').hidden = urgent.length === 0;
  byId('urgent').textContent = urgent.length
    ? 'Hitno · ' + urgent.at(-1).category + ': ' + (urgent.at(-1).message || 'Treba pomoć.') : '';
  document.title = urgent.length ? 'Hitno · Krizni štab' : 'Krizni štab · Shield V4';

  const cards = [...snapshot.cases].reverse().map(item => {
    const card = node('article', '');
    const caption = (item.urgent ? 'Hitno · ' : '') + item.category + ' · ' + labels[item.status];
    card.append(node('strong', caption),
      node('p', item.author + ' · ' + clock.format(item.created) +
        (item.updatedBy ? ' · Ažurirao: ' + item.updatedBy : ''), 'muted'),
      node('p', item.message || 'Treba pomoć.'));
    if (open) {
      const actions = node('div', '', 'actions');
      const button = (label, next) => {
        const control = node('button', label, 'secondary');
        control.type = 'button';
        control.addEventListener('click', () => mutate('/cases', 'PATCH', {
          id: item.id, status: next, expected: item.status, author: byId('author').value
        }, control));
        actions.append(control);
      };
      if (item.status === 'open') button('Preuzmi', 'claimed');
      if (item.status === 'resolved') button('Ponovo otvori', 'open');
      else button('Riješeno', 'resolved');
      card.append(actions);
    }
    return card;
  });
  byId('case-list').replaceChildren(...(cards.length ? cards : [node('p', 'Još nema slučajeva.', 'muted')]));
}

async function refresh() {
  if (pending || !roomId || !access || document.hidden) return;
  const revision = ++requestRevision;
  try {
    const snapshot = await api('/' + roomId);
    if (revision !== requestRevision) return;
    show(snapshot);
    statusLine.textContent = '';
  } catch (error) {
    if (revision !== requestRevision) return;
    statusLine.textContent = error.message;
    if ([401, 403, 404].includes(error.code)) {
      access = '';
      byId('new-case').hidden = true;
      byId('room').hidden = true;
      byId('cases').hidden = true;
    }
  }
}

async function mutate(path, method, data, button) {
  if (pending) return false;
  pending = true;
  requestRevision++;
  button.disabled = true;
  try {
    show(await api('/' + roomId + path, method, data));
    statusLine.textContent = '';
    return true;
  } catch (error) {
    statusLine.textContent = error.message;
    return false;
  } finally {
    button.disabled = false;
    pending = false;
  }
}

byId('create-form').addEventListener('submit', async event => {
  event.preventDefault();
  if (pending) return;
  pending = true;
  event.submitter.disabled = true;
  try {
    const created = await api('', 'POST', { name: byId('room-name').value, live: byId('live-link').value });
    roomId = created.room;
    access = created.streamerKey;
    rememberAccess();
    history.replaceState(null, '', roomPage + '?soba=' + roomId);
    byId('create').hidden = true;
  } catch (error) {
    statusLine.textContent = error.message;
  } finally {
    pending = false;
    event.submitter.disabled = false;
  }
  if (roomId) refresh();
});

byId('case-form').addEventListener('submit', async event => {
  event.preventDefault();
  const editedMessage = byId('message').value;
  if (await mutate('/cases', 'POST', {
    author: byId('author').value,
    category: byId('category').value,
    message: editedMessage,
    urgent: event.submitter.value === 'urgent'
  }, event.submitter) && byId('message').value === editedMessage) {
    byId('message').value = '';
  }
});

byId('copy-invite').addEventListener('click', async () => {
  const invite = location.origin + roomPage + '?soba=' + roomId + '#' + currentRoom.moderatorInvite;
  try {
    await navigator.clipboard.writeText(invite);
    statusLine.textContent = 'Poziv je kopiran. Pošalji ga moderatoru privatno.';
  } catch {
    byId('invite-label').hidden = false;
    byId('invite-url').value = invite;
    byId('invite-url').select();
  }
});

byId('close-room').addEventListener('click', event => {
  if (confirm('Završiti sobu? Slučajevi će ostati dostupni do isteka sobe.')) {
    mutate('/close', 'POST', null, event.currentTarget);
    byId('invite-label').hidden = true;
  }
});

if (!roomId) byId('create').hidden = false;
else if (!access) statusLine.textContent = 'Otvori originalni privatni poziv za ovu sobu.';
else refresh();
setInterval(refresh, 4000);
document.addEventListener('visibilitychange', refresh);
</script>
</html>`;
