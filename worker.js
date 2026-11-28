import { handleCrisisApi } from './crisis-room.js';
import { crisisPage } from './crisis-page.js';

export { CrisisRoom } from './crisis-room.js';

const REDIRECT_URI = "https://stream-sheild-pro.mirza-prolic.workers.dev/auth/callback/";
const SCOPES = "user.info.basic,user.info.profile,user.info.stats,video.list";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/krizni-stab" || url.pathname === "/krizni-stab/") {
      return htmlPageResponse(crisisPage, "text/html; charset=UTF-8");
    }
    if (url.pathname === "/api/krizni-stab" || url.pathname.startsWith("/api/krizni-stab/")) {
      return handleCrisisApi(request, env);
    }

    if (url.pathname === "/live-defense" || url.pathname === "/live-defense/" ||
        url.pathname === "/live-defense-pro" || url.pathname === "/live-defense-pro/") {
      return htmlPageResponse(url.pathname.startsWith("/live-defense-pro") ? LIVE_PANEL_PRO : LIVE_PANEL, "text/html; charset=UTF-8");
    }
    if (url.pathname === "/manifest.webmanifest") {
      return htmlPageResponse(MANIFEST, "application/manifest+json");
    }
    if (url.pathname === "/icon.png") {
      return htmlPageResponse(Uint8Array.from(atob(ICON), character => character.charCodeAt(0)), "image/png");
    }

    if (url.pathname === "/tiktokUGYJVO3wy6QekjQp6heZadyulatNI2dh.txt") {
      return new Response("tiktok-developers-site-verification=UGYJVO3wy6QekjQp6heZadyulatNI2dh", {
        headers: { "Content-Type": "text/plain; charset=UTF-8" }
      });
    }

    if (url.pathname === "/auth/login") {
      if (!env.TIKTOK_CLIENT_KEY) {
        return htmlPage("STREAM SHIELD PRO", `
          <div class="card error">
            <h2>Nedostaje konfiguracija</h2>
            <p>Cloudflare varijabla <b>TIKTOK_CLIENT_KEY</b> nije postavljena.</p>
          </div>`, 500);
      }

      const state = crypto.randomUUID().replaceAll("-", "");
      const auth = new URL("https://www.tiktok.com/v2/auth/authorize/");
      auth.searchParams.set("client_key", env.TIKTOK_CLIENT_KEY);
      auth.searchParams.set("response_type", "code");
      auth.searchParams.set("scope", SCOPES);
      auth.searchParams.set("redirect_uri", REDIRECT_URI);
      auth.searchParams.set("state", state);
      auth.searchParams.set("disable_auto_auth", "1");

      return new Response(null, {
        status: 302,
        headers: {
          "Location": auth.toString(),
          "Set-Cookie": `ssp_state=${state}; Path=/; Max-Age=600; HttpOnly; Secure; SameSite=Lax`,
          "Cache-Control": "no-store"
        }
      });
    }

    if (url.pathname === "/auth/callback/") {
      const error = url.searchParams.get("error");
      if (error) {
        return htmlPage("TikTok prijava", `
          <div class="card error">
            <h2>Prijava nije završena</h2>
            <p>${esc(url.searchParams.get("error_description") || error)}</p>
            <a class="btn" href="/">Nazad</a>
          </div>`, 400);
      }

      const code = url.searchParams.get("code");
      const returnedState = url.searchParams.get("state");
      const savedState = getCookie(request.headers.get("Cookie") || "", "ssp_state");

      if (!code || !returnedState || !savedState || returnedState !== savedState) {
        return htmlPage("Sigurnosna provjera", `
          <div class="card error">
            <h2>Sigurnosna provjera nije prošla</h2>
            <p>Ponovi TikTok prijavu iz STREAM SHIELD PRO.</p>
            <a class="btn" href="/">Nazad</a>
          </div>`, 400);
      }

      if (!env.TIKTOK_CLIENT_KEY || !env.TIKTOK_CLIENT_SECRET) {
        return htmlPage("STREAM SHIELD PRO", `
          <div class="card error">
            <h2>Nedostaje server konfiguracija</h2>
            <p>Postavi <b>TIKTOK_CLIENT_KEY</b> i <b>TIKTOK_CLIENT_SECRET</b> u Cloudflare Workeru.</p>
          </div>`, 500);
      }

      const tokenBody = new URLSearchParams({
        client_key: env.TIKTOK_CLIENT_KEY,
        client_secret: env.TIKTOK_CLIENT_SECRET,
        code,
        grant_type: "authorization_code",
        redirect_uri: REDIRECT_URI
      });

      const tokenResp = await fetch("https://open.tiktokapis.com/v2/oauth/token/", {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          "Cache-Control": "no-cache"
        },
        body: tokenBody
      });

      const token = await safeJson(tokenResp);

      if (!tokenResp.ok || !token.access_token) {
        return htmlPage("TikTok token greška", `
          <div class="card error">
            <h2>TikTok nije izdao access token</h2>
            <p>${esc(token.error_description || token.error || "Nepoznata greška")}</p>
            <p class="muted">Provjeri da su Client Key/Secret iz istog Sandbox/Production okruženja kao Login Kit konfiguracija.</p>
            <a class="btn" href="/">Nazad</a>
          </div>`, 400);
      }

      const fields = [
        "open_id","avatar_url","display_name","username",
        "bio_description","profile_deep_link","is_verified",
        "follower_count","following_count","likes_count","video_count"
      ].join(",");

      const userResp = await fetch(
        `https://open.tiktokapis.com/v2/user/info/?fields=${encodeURIComponent(fields)}`,
        {
          headers: {
            "Authorization": `Bearer ${token.access_token}`,
            "Cache-Control": "no-cache"
          }
        }
      );

      const userJson = await safeJson(userResp);
      const user = userJson?.data?.user || null;

      const videoResp = await fetch(
        "https://open.tiktokapis.com/v2/video/list/?fields=id,title,video_description,duration,cover_image_url,share_url,create_time",
        {
          method: "POST",
          headers: {
            "Authorization": `Bearer ${token.access_token}`,
            "Content-Type": "application/json",
            "Cache-Control": "no-cache"
          },
          body: JSON.stringify({ max_count: 5 })
        }
      );

      const videoJson = await safeJson(videoResp);
      const videos = Array.isArray(videoJson?.data?.videos) ? videoJson.data.videos : [];

      const granted = String(token.scope || url.searchParams.get("scopes") || "")
        .split(",")
        .map(s => s.trim())
        .filter(Boolean);

      let profileHtml = "";
      if (user) {
        profileHtml = `
          <div class="profile">
            ${user.avatar_url ? `<img class="avatar" src="${attr(user.avatar_url)}" alt="TikTok avatar">` : ""}
            <div>
              <h2>${esc(user.display_name || "TikTok korisnik")}${user.is_verified ? " ✓" : ""}</h2>
              <p class="handle">${user.username ? "@" + esc(user.username) : ""}</p>
              ${user.bio_description ? `<p>${esc(user.bio_description)}</p>` : ""}
              ${user.profile_deep_link ? `<p><a href="${attr(user.profile_deep_link)}" target="_blank" rel="noopener">Otvori TikTok profil</a></p>` : ""}
            </div>
          </div>
          <div class="stats">
            ${stat("Pratioci", user.follower_count)}
            ${stat("Prati", user.following_count)}
            ${stat("Lajkovi", user.likes_count)}
            ${stat("Videi", user.video_count)}
          </div>`;
      } else {
        profileHtml = `
          <div class="card error">
            <h3>Profilni podaci nisu vraćeni</h3>
            <p>${esc(userJson?.error?.message || userJson?.error?.code || "TikTok nije vratio tražena polja.")}</p>
          </div>`;
      }

      const videoHtml = videos.length
        ? videos.map(v => `
            <div class="video">
              ${v.cover_image_url ? `<img src="${attr(v.cover_image_url)}" alt="">` : ""}
              <div>
                <b>${esc(v.title || v.video_description || "TikTok video")}</b>
                ${v.duration != null ? `<p class="muted">${esc(v.duration)} s</p>` : ""}
                ${v.share_url ? `<a href="${attr(v.share_url)}" target="_blank" rel="noopener">Otvori video</a>` : ""}
              </div>
            </div>`).join("")
        : `<p class="muted">Nema dostupnih videa ili scope <code>video.list</code> još nije odobren/autorizovan.</p>`;

      return htmlPage("STREAM SHIELD PRO V4", `
        <div class="hero">
          <div class="badge">PROFILE API</div>
          <h1>🛡 STREAM SHIELD PRO V4</h1>
          <p>Autorizovani TikTok profil — stvarni podaci iz TikTok API-ja.</p>
        </div>

        <section class="card">
          ${profileHtml}
        </section>

        <section class="card">
          <h2>Dozvole</h2>
          <p class="scopes">${granted.length ? granted.map(esc).join(" · ") : "TikTok nije vratio listu scopeova."}</p>
        </section>

        <section class="card">
          <h2>Posljednji javni videi</h2>
          ${videoHtml}
        </section>

        <section class="card">
          <h2>Napomena moderatoru</h2>
          <p>Ovi podaci pripadaju isključivo TikTok korisniku koji je autorizovao STREAM SHIELD PRO.</p>
        </section>

        <a class="btn" href="/live-defense">LIVE Defense · pregled komentara</a>
        <a class="btn" href="/live-defense-pro">LIVE Defense Pro · procjena profila</a>
        ${moderatorPanel()}
        <a class="btn" href="/">Nazad na početnu</a>
      `, 200, {
        "Set-Cookie": "ssp_state=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax"
      });
    }

    if (url.pathname === "/terms" || url.pathname === "/terms/") {
      return htmlPage("Terms of Service", `
        <section class="card">
          <h2>Terms of Service</h2>
          <p>STREAM SHIELD PRO koristi TikTok API isključivo nakon autorizacije korisnika.</p>
          <p>Kontakt: <a href="mailto:mirza.prolic@gmail.com">mirza.prolic@gmail.com</a></p>
        </section>
        <a class="btn" href="/">Nazad</a>
      `);
    }

    if (url.pathname === "/privacy" || url.pathname === "/privacy/") {
      return htmlPage("Privacy Policy", `
        <section class="card">
          <h2>Privacy Policy</h2>
          <p>STREAM SHIELD PRO pristupa TikTok podacima koje korisnik odobri putem službene autorizacije.</p>
          <p>LIVE paneli obrađuju unesene zapise u pregledniku. Osnovni LIVE panel lokalno čuva komentare i postavke. Evidenciju možeš obrisati u panelu.</p>
          <p>Krizni štab dijeli unesene poruke unutar privatne sobe. Podaci sobe brišu se nakon osam sati.</p>
          <p>Za pitanja o privatnosti: <a href="mailto:mirza.prolic@gmail.com">mirza.prolic@gmail.com</a></p>
        </section>
        <a class="btn" href="/">Nazad</a>
      `);
    }

    if (url.pathname === "/") {
      return htmlPage("STREAM SHIELD PRO", `
        <div class="hero">
          <div class="badge">V4</div>
          <h1>🛡 STREAM SHIELD PRO</h1>
          <p>Moderator Toolkit & TikTok Profile Dashboard</p>
        </div>

        <section class="card">
          <h2>🔐 Poveži TikTok</h2>
          <p>Prijavi se svojim TikTok računom i odobri pristup podacima.</p>
          <a class="btn" href="/auth/login">CONTINUE WITH TIKTOK</a>
        </section>

        <a class="btn" href="/live-defense">LIVE Defense · pregled komentara</a>
        <a class="btn" href="/live-defense-pro">LIVE Defense Pro · procjena profila</a>
        ${moderatorPanel()}
        <a class="btn" href="/krizni-stab">Otvori Krizni štab</a>
        <p class="muted"><a href="/terms">Terms of Service</a> · <a href="/privacy">Privacy Policy</a></p>
      `);
    }

    return new Response("Not found", { status: 404 });

  }
};

function getCookie(cookieHeader, name) {
const items = cookieHeader.split(";").map(v => v.trim());
for (const item of items) {
const i = item.indexOf("=");
if (i > 0 && item.slice(0, i) === name) return item.slice(i + 1);
}
return "";
}

async function safeJson(resp) {
try { return await resp.json(); }
catch { return {}; }
}

function esc(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function attr(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? esc(url.href) : "";
  } catch {
    return "";
  }
}

function stat(label, value) {
return `<div class="stat"><strong>${value == null ? "—" : esc(Number(value).toLocaleString("bs-BA"))}</strong><span>${esc(label)}</span></div>`;
}

function htmlPage(title, body, status = 200, extraHeaders = {}) {
const html = `<!doctype html>

<html lang="bs">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${esc(title)}</title>
<link rel="manifest" href="/manifest.webmanifest">
<link rel="apple-touch-icon" href="/icon.png">
<style>
*{box-sizing:border-box}
body{margin:0;background:#07101d;color:#f4f7fb;font-family:system-ui,-apple-system,Segoe UI,Arial,sans-serif}
main{max-width:720px;margin:auto;padding:24px 18px 60px}
.hero{text-align:center;padding:28px 4px}
.hero h1{font-size:34px;margin:10px 0;color:#63e0c2}
.hero p{color:#9faec0}
.badge{display:inline-block;padding:6px 11px;border-radius:99px;background:#14283a;color:#63e0c2;font-weight:800;font-size:12px}
.card{background:#142033;border:1px solid #26364b;border-radius:20px;padding:20px;margin:16px 0}
.error{border-color:#7a3440}
.muted{color:#9faec0;font-size:14px}
.btn{display:block;text-align:center;text-decoration:none;background:#63e0c2;color:#061812;padding:15px 18px;border-radius:13px;font-weight:900;margin:14px 0}
.profile{display:flex;gap:16px;align-items:center}
.avatar{width:86px;height:86px;border-radius:50%;object-fit:cover}
.handle{color:#9faec0}
.stats{display:grid;grid-template-columns:repeat(2,1fr);gap:10px;margin-top:18px}
.stat{background:#0b1625;border-radius:14px;padding:15px;text-align:center}
.stat strong{display:block;font-size:24px}
.stat span{color:#9faec0;font-size:13px}
.video{display:flex;gap:12px;padding:12px 0;border-bottom:1px solid #27364a}
.video img{width:90px;height:120px;border-radius:10px;object-fit:cover}
.video a,.profile a{color:#63e0c2}
.scopes{overflow-wrap:anywhere;color:#b9c5d3}
code{background:#0b1625;padding:2px 5px;border-radius:5px}
</style>
</head>
<body><main>${body}</main></body>
</html>`;

return new Response(html, {
status,
headers: {
"Content-Type": "text/html; charset=UTF-8",
"Cache-Control": "no-store",
"X-Content-Type-Options": "nosniff",
...extraHeaders
}
});
}
function moderatorPanel() {
return `<section class="card"><h2>Moderator V4</h2><p class="muted">Lokalna analiza unesenih podataka. Nema automatskog pristupa LIVE komentarima ili tuđim profilima.</p>

 <h3>Bot Scanner</h3><label>Korisničko ime<input id="handle" maxlength="100"></label><label>Pratioci (opcionalno)<input id="followers" type="number" min="0"></label><label>Prati (opcionalno)<input id="following" type="number" min="0"></label><button class="btn" id="scan">Analiziraj profil</button><p id="risk" role="status"></p>
 <h3>Anti-Spam</h3><label>Komentari (jedan po redu)<textarea id="comments" rows="7" maxlength="30000"></textarea></label><button class="btn" id="filter">Analiziraj komentare</button><pre id="results" style="white-space:pre-wrap;overflow-wrap:anywhere" role="status"></pre><p class="muted">Rezultati su indikatori za ručnu provjeru, ne dokaz da je profil bot. Ništa se ne briše na TikToku.</p></section>
 <style>label{display:block;margin:12px 0}input,textarea{display:block;width:100%;background:#0b1625;color:#fff;border:1px solid #52647b;border-radius:9px;padding:12px;font:inherit;margin-top:6px}button.btn{width:100%;border:0;cursor:pointer}</style>
 <script>
 const el=id=>document.getElementById(id);
 el('scan').onclick=()=>{const h=el('handle').value.trim(),f=el('followers').value,g=el('following').value;let flags=[];if(!h){el('risk').textContent='Unesi korisničko ime.';return;}if(/[0-9]{5,}/.test(h))flags.push('Dugačak niz cifara u imenu');if(f!==''&&g!==''&&Number(f)>=0&&Number(g)>100&&Number(g)>10*Math.max(1,Number(f)))flags.push('Veliki odnos praćenja i pratilaca');el('risk').textContent=flags.length?'Za ručnu provjeru: '+flags.join('; '):'Nema prepoznatih indikatora. Identitet nije potvrđen.';};
 el('filter').onclick=()=>{const lines=el('comments').value.split(String.fromCharCode(10)).map(x=>x.trim()).filter(Boolean);const seen=new Map();const out=lines.map(x=>{const k=x.toLowerCase();seen.set(k,(seen.get(k)||0)+1);return x;});el('results').textContent=out.map(x=>{let flags=[];if(seen.get(x.toLowerCase())>1)flags.push('ponavljanje');if(/https?:|www[.]/i.test(x))flags.push('link');if(/(.)\\1{6,}/u.test(x))flags.push('ponovljeni znakovi');return (flags.length?'PROVJERI ('+flags.join(', ')+'): ':'BEZ OZNAKE: ')+x;}).join(String.fromCharCode(10))||'Nema komentara.';};
 </script>`;
}

function htmlPageResponse(body, contentType) {
  return new Response(body, {
    headers: {
      "Content-Type": contentType,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer"
    }
  });
}


// Keep browser scripts as source text so Worker bundling cannot inject server-side helpers.
const LIVE_MODERATOR_SCRIPT = `function startLivePanel() {
  const element = id => document.getElementById(id);
  const limit = 1000;
  const storageKey = "stream-shield-v4";
  const ruleInputs = ["words", "allow", "deny"];
  let rows = [];
  let showHidden = false;

  function save() {
    try {
      localStorage.setItem(storageKey, JSON.stringify({
        rows,
        rules: ruleInputs.map(id => element(id).value),
        autoHide: element("auto").checked
      }));
      element("storage").textContent = "Evidencija i postavke čuvaju se u ovom pregledniku.";
    } catch {
      element("storage").textContent = "Lokalno čuvanje nije dostupno. Izvezi evidenciju prije zatvaranja kartice.";
    }
  }

  function restore() {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey));
      if (!saved) return;
      if (Array.isArray(saved.rows)) {
        rows = saved.rows.filter(row =>
          row && typeof row.user === "string" && typeof row.text === "string" &&
          typeof row.score === "number" && Array.isArray(row.reasons)
        ).slice(0, limit);
      }
      ruleInputs.forEach((id, index) => {
        if (typeof saved.rules?.[index] === "string") element(id).value = saved.rules[index];
      });
      if (typeof saved.autoHide === "boolean") element("auto").checked = saved.autoHide;
    } catch {
      element("storage").textContent = "Lokalnu evidenciju nije moguće učitati.";
    }
  }

  function normalize(value) {
    return value.normalize("NFKC").toLowerCase().trim().replace(/\\s+/g, " ");
  }

  function username(value) {
    const input = normalize(value);
    const match = input.match(/^https:\\/\\/(?:www\\.|m\\.)?tiktok\\.com\\/@([a-z0-9_.]{1,24})\\/?(?:[?#].*)?$/);
    const result = match?.[1] ?? input.replace(/^@/, "");
    if (!/^[a-z0-9_.]{1,24}$/.test(result)) {
      throw new Error("Unesi ispravan TikTok @username ili link profila.");
    }
    return result;
  }

  function list(id) {
    return element(id).value.split(",").map(normalize).filter(Boolean);
  }

  function makeComment(user, text, time = null) {
    if (typeof user !== "string" || typeof text !== "string" || !text.trim() || text.length > 2000) {
      throw new Error("Svaki komentar mora imati korisnika i tekst od 1 do 2000 znakova.");
    }
    return { user: username(user), text, time, score: 0, reasons: [], hidden: false };
  }

  function review(comments, earlier = []) {
    const blocked = list("words");
    const trusted = list("allow").map(value => value.replace(/^@/, ""));
    const watched = list("deny").map(value => value.replace(/^@/, ""));
    const autoHide = element("auto").checked;
    const history = new Map();

    if (earlier.length) {
      history.set(earlier[0].user, earlier.map(row => ({ time: row.time, text: normalize(row.text) })));
    }

    for (const comment of comments) {
      const text = normalize(comment.text);
      const previous = history.get(comment.user) ?? [];
      const recent = comment.time === null ? previous : previous.filter(item =>
        item.time !== null && comment.time - item.time >= 0 && comment.time - item.time < 30000
      );
      const signals = [];
      if (watched.includes(comment.user)) signals.push(["Lista za nadzor", 35]);
      if (blocked.some(phrase => text.includes(phrase))) signals.push(["Blokirana fraza", 85]);
      if (/https?:\\/\\/|www\\./i.test(comment.text)) signals.push(["Link", 25]);
      if (recent.filter(item => item.text === text).length >= 2) {
        signals.push([comment.time === null ? "Ponavljanje u uvozu" : "Ponavljanje", 65]);
      }
      if (comment.time !== null && recent.length >= 5) signals.push(["Učestali unosi u panel", 40]);
      comment.score = Math.min(100, signals.reduce((score, [, points]) => score + points, 0));
      comment.reasons = signals.map(([label]) => label);
      comment.hidden = autoHide && comment.score >= 80 && !trusted.includes(comment.user);
      previous.push({ time: comment.time, text });
      history.set(comment.user, previous);
    }

    rows = comments.slice().reverse().concat(rows).slice(0, limit);
    save();
    render();
  }

  function render() {
    const hiddenCount = rows.filter(row => row.hidden).length;
    const reviewCount = rows.filter(row => !row.hidden && row.score >= 40).length;
    element("stats").textContent =
      \`U evidenciji: \${rows.length}/\${limit} · Skriveno u panelu: \${hiddenCount} · Za pregled: \${reviewCount}\`;
    element("toggle").textContent = showHidden ? "Sakrij filtrirane" : "Prikaži filtrirane";
    element("toggle").setAttribute("aria-pressed", String(showHidden));
    element("export").disabled = rows.length === 0;
    element("clear").disabled = rows.length === 0;

    const content = document.createDocumentFragment();
    for (const row of rows) {
      if (row.hidden && !showHidden) continue;
      const item = document.createElement("article");
      const label = document.createElement("strong");
      label.textContent = \`@\${row.user} · Rizik \${row.score}/100 · \${row.reasons.join(", ") || "Bez signala"}\`;
      const message = document.createElement("p");
      message.textContent = row.text;
      const button = document.createElement("button");
      button.textContent = row.hidden ? "Vrati komentar" : "Sakrij lokalno";
      button.onclick = () => {
        row.hidden = !row.hidden;
        save();
        render();
      };
      item.append(label, message, button);
      content.append(item);
    }
    element("log").replaceChildren(content);
  }

  element("add").onclick = () => {
    try {
      const user = element("user").value;
      const text = element("comment").value;
      const comment = makeComment(user, text, Date.now());
      const previous = rows.filter(row => row.user === comment.user && row.time !== null);
      // Include previous manual entries in the time window without changing their review.
      review([comment], previous);
      element("comment").value = "";
      element("status").textContent = "Komentar je analiziran.";
    } catch (error) {
      element("status").textContent = error.message;
    }
  };

  element("open").onclick = () => {
    try {
      const user = username(element("user").value);
      element("profile").textContent = "";
      window.open("https://www.tiktok.com/@" + encodeURIComponent(user), "_blank", "noopener,noreferrer");
    } catch (error) {
      element("profile").textContent = error.message;
    }
  };

  element("scan").onclick = () => {
    try {
      const user = username(element("user").value);
      const matches = rows.filter(row => row.user === user);
      const flagged = matches.filter(row => row.score >= 40).length;
      element("profile").textContent = matches.length
        ? \`@\${user} · Komentara u evidenciji: \${matches.length} · Označeno za pregled: \${flagged}.\`
        : \`Nema lokalnih komentara za @\${user}.\`;
    } catch (error) {
      element("profile").textContent = error.message;
    }
  };

  element("paste").onclick = () => {
    const input = element("batch");
    try {
      const source = input.value;
      if (source.length > 1000000) throw new Error("Zalijepi do milion znakova odjednom.");
      const lines = source.split(/\\r?\\n/).map(line => line.trim()).filter(Boolean);
      if (lines.length === 0 || lines.length > limit) {
        throw new Error(\`Unesi između 1 i \${limit} komentara.\`);
      }
      const comments = lines.map((line, index) => {
        const separator = line.search(/[|\\t]/);
        if (separator < 0) throw new Error(\`Red \${index + 1} treba biti u formatu @korisnik | komentar.\`);
        try {
          return makeComment(line.slice(0, separator), line.slice(separator + 1).trim());
        } catch (error) {
          throw new Error(\`Red \${index + 1} · \${error.message}\`);
        }
      });
      review(comments);
      input.value = "";
      element("status").textContent = \`Analizirano komentara: \${comments.length}.\`;
    } catch (error) {
      element("status").textContent = error.message;
    }
  };

  element("file").onchange = async event => {
    const input = event.currentTarget;
    try {
      const file = input.files[0];
      if (!file) return;
      if (file.size > 16000000) throw new Error("JSON datoteka smije imati do 16 MB.");
      const data = JSON.parse(await file.text());
      if (!Array.isArray(data) || data.length === 0 || data.length > limit) {
        throw new Error(\`JSON mora sadržavati između 1 i \${limit} komentara.\`);
      }
      const comments = data.map(row => makeComment(row?.user, row?.text));
      review(comments);
      element("status").textContent = \`Uvezeno \${comments.length} komentara. Uvoz procjenjuje sadržaj i ponavljanje.\`;
    } catch (error) {
      element("status").textContent = error instanceof SyntaxError ? "Datoteka nema ispravan JSON format." : error.message;
    } finally {
      input.value = "";
    }
  };

  element("toggle").onclick = () => {
    showHidden = !showHidden;
    render();
  };

  element("clear").onclick = () => {
    if (confirm("Obrisati lokalnu evidenciju?")) {
      rows = [];
      element("profile").textContent = "";
      element("status").textContent = "Evidencija je obrisana.";
      save();
      render();
    }
  };

  element("export").onclick = () => {
    const link = document.createElement("a");
    const chronological = rows.slice().reverse();
    const url = URL.createObjectURL(new Blob([JSON.stringify(chronological, null, 2)], { type: "application/json" }));
    link.href = url;
    link.download = "shield-v4-log.json";
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  for (const id of ruleInputs) element(id).addEventListener("input", save);
  element("auto").addEventListener("change", save);
  restore();
  render();
}`;

const VIEWER_MINUTES = [0, 10, 20, 30, 40, 50, 60];

const VIEWER_TRACKING_SCRIPT = `function setupViewerTracking(minutes) {
  const section = document.getElementById('live-viewers');
  const inputs = Array.from(section.querySelectorAll('input'));
  const status = document.getElementById('live-viewer-status');
  const storageKey = 'shield-v4:first-hour-viewers';

  function readings() {
    return inputs.flatMap((input, index) => {
      const viewers = input.valueAsNumber;
      return input.validity.valid && Number.isSafeInteger(viewers) && viewers >= 0
        ? [{ minute: minutes[index], viewers }]
        : [];
    });
  }

  function render() {
    const samples = readings();
    if (inputs.some(input => !input.validity.valid ||
        (input.value !== '' && !Number.isSafeInteger(input.valueAsNumber)))) {
      status.textContent = 'Unesi cijeli broj gledalaca, od nule naviše.';
      return;
    }
    const current = samples.at(-1);
    const previous = samples.at(-2);
    status.textContent = 'Uneseno ' + samples.length + ' od ' + minutes.length + ' očitanja.';
    if (previous && current.minute - previous.minute === 10) {
      const change = current.viewers - previous.viewers;
      const signed = change > 0 ? '+' + change : String(change);
      status.textContent += ' Promjena od ' + previous.minute + '. do ' +
        current.minute + '. minute: ' + signed + '.';
    }
  }

  function save() {
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(readings()));
    } catch {
      // The inputs still work when browser storage is unavailable.
    }
    render();
  }

  function clear() {
    for (const input of inputs) input.value = '';
    save();
  }

  try {
    const saved = JSON.parse(sessionStorage.getItem(storageKey) || '[]');
    if (Array.isArray(saved)) {
      for (const sample of saved) {
        const index = minutes.indexOf(sample?.minute);
        if (index !== -1 && Number.isSafeInteger(sample.viewers) && sample.viewers >= 0) {
          inputs[index].value = sample.viewers;
        }
      }
    }
  } catch {
    // A new set of readings can still be entered.
  }

  section.addEventListener('input', save);
  document.getElementById('live-viewer-clear').addEventListener('click', () => {
    if (confirm('Obrisati uneseni broj gledalaca za ovaj LIVE?')) clear();
  });
  render();
  return { readings, clear };
}`;

const VIEWER_TRACKING_PANEL = `<section id="live-viewers" aria-labelledby="live-viewer-heading">
  <h2 id="live-viewer-heading">Broj gledalaca · prvi sat LIVE-a</h2>
  <p>Upiši broj sa LIVE brojača na startu i svakih 10 minuta. Preskočeno očitanje ostavi prazno.</p>
  <style>
    #live-viewers .viewer-fields { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 8px 14px; }
    #live-viewers .viewer-fields label { display: block; min-width: 0; }
    #live-viewers .viewer-fields input { display: block; box-sizing: border-box; width: 100%; }
  </style>
  <div class="viewer-fields">
    ${VIEWER_MINUTES.map(minute => `<label>${minute === 0 ? 'Start (0 min)' : minute + ' min'}
      <input type="number" inputmode="numeric" min="0" step="1">
    </label>`).join('')}
  </div>
  <p id="live-viewer-status" role="status"></p>
  <button id="live-viewer-clear" class="secondary" type="button">Obriši očitanja</button>
</section>
<script>const viewerTracking = (${VIEWER_TRACKING_SCRIPT})(${JSON.stringify(VIEWER_MINUTES)});</script>`;

const LIVE_PANEL = `<!doctype html>
<html lang="bs">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="manifest" href="/manifest.webmanifest">
<link rel="apple-touch-icon" href="/icon.png">
<meta name="apple-mobile-web-app-capable" content="yes">
<title>SHIELD V4 LIVE DEFENSE</title>
<style>body{background:#0b1424;color:#e2e8f0;font:16px system-ui;max-width:850px;margin:auto;padding:20px}section{background:#152238;border:1px solid #334155;border-radius:14px;padding:18px;margin:16px 0}input,textarea,button{box-sizing:border-box;font:inherit;border-radius:8px;padding:12px;margin:5px 0}input,textarea{width:100%;background:#0b1424;color:white;border:1px solid #64748b}button{background:#38bdf8;color:#071422;border:0;cursor:pointer}small{color:#94a3b8}label{display:block}input[type=checkbox]{width:auto}article{border-top:1px solid #334155;padding:12px;overflow-wrap:anywhere}h1{color:#38bdf8}</style>
<a href="/" style="color:#63e0c2">Nazad na TikTok dashboard</a>
<h1>🛡 STREAM SHIELD PRO V4</h1>
<p>LIVE DEFENSE · Pregled komentara</p>
<small>Unesi ili uvezi komentare za lokalni pregled. Za utišavanje i blokiranje koristi moderatorske kontrole u TikToku.</small>
${VIEWER_TRACKING_PANEL}
<section>
<h2>Postavke zaštite</h2>
<label>
<input id="auto" type="checkbox" checked> Automatski sakrij visokorizične komentare u ovom panelu</label>
<label>Blokirane fraze (odvojene zarezom)<input id="words" value="free coins,send password,besplatni coinsi">
</label>
<label>Pouzdani korisnici<input id="allow" placeholder="korisnik1, korisnik2">
</label>
<label>Lista za nadzor<input id="deny" placeholder="korisnik3">
</label>
</section>
<section>
<h2>Javni TikTok profil</h2>
<input id="user" aria-label="TikTok korisničko ime ili link profila" placeholder="@username ili TikTok link" autocapitalize="none" autocorrect="off" spellcheck="false">
<button id="open">Otvori javni profil</button>
<button id="scan">Analiziraj lokalno ponašanje</button>
<p id="profile" role="status">
</p>
</section>
<section>
<h2>Analiza komentara</h2>
<label>Komentar za upisanog korisnika
<textarea id="comment" placeholder="Unesi komentar" maxlength="2000">
</textarea>
</label>
<button id="add">Analiziraj</button>
<label>Grupni unos · jedan komentar po redu
<textarea id="batch" rows="4" placeholder="@korisnik | komentar"></textarea>
</label>
<button id="paste">Analiziraj grupu</button>
<p>Uvoz JSON niza: [{"user":"example","text":"comment"}]</p>
<input type="file" id="file" accept=".json">
<p id="status" role="status">
</p>
</section>
<section>
<h2>Moderatorska evidencija</h2>
<p id="stats">
</p>
<button id="export">Izvezi JSON</button> <button id="clear">Obriši evidenciju</button> <button id="toggle">Prikaži / sakrij filtrirane</button>
<p><small id="storage">Izvezi JSON ako želiš kopiju evidencije.</small></p><div id="log">
</div>
</section><script>(${LIVE_MODERATOR_SCRIPT})();</script>
</html>
`;
const MANIFEST = "{\"name\": \"STREAM SHIELD PRO V4\", \"short_name\": \"SHIELD PRO\", \"start_url\": \"/\", \"display\": \"standalone\", \"background_color\": \"#07101d\", \"theme_color\": \"#07101d\", \"icons\": [{\"src\": \"/icon.png\", \"sizes\": \"512x512\", \"type\": \"image/png\"}]}";
const ICON = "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";

const LIVE_PANEL_PRO = "<!doctype html>\n<html lang=\"bs\">\n<head>\n<meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'\">\n<title>SHIELD V4 LIVE DEFENSE</title>\n<style>\n  :root { color-scheme:dark; font: 16px system-ui,sans-serif; background:#0b1424; color:#e2e8f0; }\n  * { box-sizing:border-box; }\n  body { max-width:1100px; margin:auto; padding:24px; }\n  header { margin-bottom:24px; }\n  h1 { color:#5dd5ff; margin-bottom:8px; }\n  h2 { font-size:1.23rem; margin:0 0 12px; }\n  h3 { font-size:1.04rem; }\n  p { line-height:1.5; }\n  small,.muted,summary { color:#aebfd4; }\n  section { background:#152238; border:1px solid #334155; border-radius:14px; padding:18px; margin-bottom:16px; min-width:0; }\n  .grid { display:grid; grid-template-columns:1fr 1fr; gap:16px; }\n  .actions { display:flex; flex-wrap:wrap; align-items:center; gap:8px; margin:8px 0; }\n  label { display:block; margin-top:10px; }\n  input,textarea,button { font:inherit; border-radius:8px; padding:10px; }\n  input:not([type=checkbox]),textarea { display:block; width:100%; background:#0b1424; border:1px solid #667995; margin-top:5px; }\n  textarea { resize:vertical; }\n  button { background:#5dd5ff; color:#071422; border:1px solid transparent; cursor:pointer; }\n  button.secondary { background:#202f47; color:#e2e8f0; border-color:#667995; }\n  button:disabled,input:disabled { opacity:.55; cursor:default; }\n  article { border-top:1px solid #41506a; padding:12px 0; }\n  article p { margin:4px 0 10px; }\n  .result { margin-top:14px; background:#0e1a2d; border-radius:10px; padding:12px; }\n  .result:empty { display:none; }\n  .result p,.result h3 { margin:6px 0; }\n  .status { min-height:1.5em; margin:8px 0; }\n  code,article,.result { overflow-wrap:anywhere; }\n  details { margin-top:10px; }\n  summary { cursor:pointer; }\n  :focus-visible { outline:2px solid #f5cf82; outline-offset:3px; }\n  @media (max-width:720px) { body { padding:14px; } .grid { grid-template-columns:1fr; gap:0; } }\n</style>\n</head>\n<body>\n<header>\n  <a href=\"/\" style=\"color:#5dd5ff\">← Početna stranica SHIELD-a</a>\n  <h1>🛡 STREAM SHIELD PRO V4</h1>\n  <p>Lokalni moderatorski panel za TikTok LIVE. Radi s ručnim unosom i JSON zapisima. Sakrivanje se primjenjuje u ovom panelu.</p>\n</header>\n<main>\n<!-- LIVE_VIEWER_TRACKING -->\n  <section>\n    <h2>Postavke zaštite</h2>\n    <label>Kanal ili naziv LIVE sesije <input id=\"channel\" maxlength=\"120\" placeholder=\"Naziv za moderatorski izvještaj\"></label>\n    <small>Za svakog streamera koristi zasebnu karticu i samo zapise njegove sesije.</small>\n    <label><input id=\"auto\" type=\"checkbox\" checked> Automatski sakrij visokorizične komentare u panelu</label>\n    <label>Blokirane fraze, odvojene zarezom <input id=\"words\" value=\"free coins,send password,besplatni coinsi\"></label>\n    <div class=\"grid\">\n      <label>Pouzdani korisnici, odvojeni zarezom <input id=\"allow\" placeholder=\"korisnik1, korisnik2\"></label>\n      <label>Lista za nadzor, odvojena zarezom <input id=\"deny\" placeholder=\"korisnik3\"></label>\n    </div>\n  </section>\n  <div class=\"grid\">\n    <section>\n      <h2>Procjena profila</h2>\n      <label>Korisničko ime <input id=\"user\" placeholder=\"TikTok @username\" autocomplete=\"off\" spellcheck=\"false\"></label>\n      <div class=\"actions\">\n        <button id=\"scan\">Procijeni profil</button>\n        <button id=\"open\" class=\"secondary\">Otvori javni profil</button>\n      </div>\n      <small>Ocjena se zasniva na komentarima u ovoj sesiji. Status identiteta ostaje nepotvrđen.</small>\n      <div id=\"profile\" class=\"result\" aria-live=\"polite\"></div>\n    </section>\n    <section>\n      <h2>Analiza komentara</h2>\n      <label>Komentar korisnika iz polja iznad <textarea id=\"comment\" rows=\"3\" maxlength=\"2000\"></textarea></label>\n      <button id=\"add\">Analiziraj komentar</button>\n      <label>Uvezi komentare <input type=\"file\" id=\"file\" accept=\".json,application/json\"></label>\n      <details>\n        <summary>Format uvoza</summary>\n        <p><code>[{\"user\":\"example\",\"text\":\"Komentar\",\"time\":\"2026-11-28T14:12:22+01:00\"}]</code></p>\n        <small>Do 1.000 komentara po datoteci, do 1 MB. Vrijeme je opcionalno. Bez vremena SHIELD preskače vremenske signale. Prihvata i milisekunde od Unix epohe.</small>\n      </details>\n      <p id=\"status\" class=\"status\" role=\"status\"></p>\n    </section>\n  </div>\n  <section aria-labelledby=\"compare-heading\">\n    <h2 id=\"compare-heading\">Usporedba profila</h2>\n    <p>Dodaj slike ili komentare oba profila. Podaci se obrađuju u ovom pregledniku.</p>\n    <form id=\"compare-profiles\">\n      <div class=\"grid\">\n        <div>\n          <h3>Prvi profil</h3>\n          <label>Prvi @nik <input id=\"compare-user-a\" maxlength=\"25\" autocomplete=\"off\" autocapitalize=\"none\" spellcheck=\"false\" required></label>\n          <label>Slika prvog profila <input id=\"compare-image-a\" type=\"file\" accept=\"image/png,image/jpeg,image/webp\"></label>\n          <label>Komentari prvog profila (jedan po redu) <textarea id=\"compare-text-a\" rows=\"4\" maxlength=\"12000\"></textarea></label>\n        </div>\n        <div>\n          <h3>Drugi profil</h3>\n          <label>Drugi @nik <input id=\"compare-user-b\" maxlength=\"25\" autocomplete=\"off\" autocapitalize=\"none\" spellcheck=\"false\" required></label>\n          <label>Slika drugog profila <input id=\"compare-image-b\" type=\"file\" accept=\"image/png,image/jpeg,image/webp\"></label>\n          <label>Komentari drugog profila (jedan po redu) <textarea id=\"compare-text-b\" rows=\"4\" maxlength=\"12000\"></textarea></label>\n        </div>\n      </div>\n      <div class=\"actions\">\n        <button type=\"submit\">Usporedi dva profila</button>\n        <button class=\"secondary\" type=\"reset\">Očisti usporedbu</button>\n      </div>\n    </form>\n    <div id=\"comparison-result\" class=\"result\" role=\"status\"></div>\n    <small>Podudaranja su tragovi za pregled. Identitet, uređaj i IP adresa ne mogu se utvrditi iz slika i komentara.</small>\n  </section>\n  <section>\n    <h2>Podudaranja IP adresa</h2>\n    <p>Uvezi zapise sa svog servisa na kojem imaš ovlašten pristup IP adresama prijavljenih korisnika. TikTok Display API ne daje IP adrese gledalaca. Ista adresa može pripadati različitim osobama koje dijele Wi-Fi, mobilnu mrežu ili VPN.</p>\n    <label><input id=\"network-consent\" type=\"checkbox\"> Imam ovlašten pristup ovim zapisima za ovu sesiju.</label>\n    <label>Uvezi IP zapise <input type=\"file\" id=\"network-file\" accept=\".json,application/json\" disabled></label>\n    <details>\n      <summary>Format uvoza</summary>\n      <p><code>[{\"user\":\"example\",\"ip\":\"192.0.2.10\"},{\"user\":\"example2\",\"ip\":\"192.0.2.10\"}]</code></p>\n      <small>Do 2.000 zapisa po datoteci, do 1 MB. Novi uvoz zamjenjuje prethodne mrežne rezultate. Obrada je lokalna i izvještaj sadrži samo grupe naloga koji dijele adresu.</small>\n    </details>\n    <div id=\"network-status\" class=\"status\" role=\"status\"></div>\n    <div id=\"network-results\"></div>\n    <div class=\"actions\">\n      <button id=\"network-clear\" class=\"secondary\" disabled>Obriši mrežne rezultate</button>\n    </div>\n  </section>\n  <section>\n    <h2>Moderatorska evidencija</h2>\n    <p id=\"stats\" role=\"status\"></p>\n    <div class=\"actions\">\n      <button id=\"export\" class=\"secondary\">Izvezi JSON evidenciju</button>\n      <button id=\"export-report\" class=\"secondary\">Izvezi moderatorski izvještaj</button>\n      <button id=\"toggle\" class=\"secondary\" aria-pressed=\"false\">Prikaži filtrirane</button>\n      <button id=\"clear\" class=\"secondary\">Obriši podatke sesije</button>\n    </div>\n    <div id=\"log\"></div>\n  </section>\n</main>\n<script>\n'use strict';\n\nconst $ = id => document.getElementById(id);\nconst normalize = value => value.normalize('NFKC').toLowerCase().trim().replace(/\\s+/g, ' ');\nconst username = value => normalize(value).replace(/^@/, '');\nconst validUser = value => /^[a-z0-9_.]{1,24}$/.test(value);\nconst settingsList = id => $(id).value.split(',').map(normalize).filter(Boolean);\nconst userList = id => settingsList(id).map(username).filter(validUser);\nconst maxComments = 5000;\nconst alertThreshold = 40;\nconst hideThreshold = 80;\nconst hasLink = text => /https?:\\/\\/|www\\./i.test(text);\n\nconst comparisonForm = $('compare-profiles');\nconst comparisonResult = $('comparison-result');\nlet comparisonRun = 0;\n\nfunction commonItems(first, second) {\n  return [...first].filter(item => second.has(item));\n}\n\nfunction phrases(comments) {\n  const result = new Set();\n  for (const comment of comments) {\n    const words = comment.match(/[\\p{L}\\p{N}]+/gu) || [];\n    for (let index = 0; index + 3 < words.length; index++) {\n      result.add(words.slice(index, index + 4).join(' '));\n    }\n  }\n  return result;\n}\n\nasync function imageSample(file) {\n  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 8000000) {\n    throw new Error('Za usporedbu odaberi PNG, JPEG ili WebP sliku do 8 MB.');\n  }\n  const bitmap = await createImageBitmap(file);\n  try {\n    const canvas = document.createElement('canvas');\n    canvas.width = canvas.height = 32;\n    const context = canvas.getContext('2d');\n    context.fillStyle = '#fff';\n    context.fillRect(0, 0, 32, 32);\n    context.drawImage(bitmap, 0, 0, 32, 32);\n    return {\n      pixels: context.getImageData(0, 0, 32, 32).data,\n      digest: new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer()))\n    };\n  } finally {\n    bitmap.close();\n  }\n}\n\ncomparisonForm.addEventListener('reset', () => {\n  comparisonRun++;\n  comparisonResult.replaceChildren();\n});\n\ncomparisonForm.addEventListener('submit', async event => {\n  event.preventDefault();\n  const run = ++comparisonRun;\n  const names = ['a', 'b'].map(side => username($('compare-user-' + side).value));\n  if (!names.every(validUser) || names[0] === names[1]) {\n    comparisonResult.textContent = 'Unesi dva različita, ispravna TikTok @nika.';\n    return;\n  }\n\n  const comments = ['a', 'b'].map(side =>\n    new Set($('compare-text-' + side).value.split(/\\r?\\n/).map(normalize).filter(Boolean))\n  );\n  const images = ['a', 'b'].map(side => $('compare-image-' + side).files[0]);\n  const hasComments = comments.every(group => group.size > 0);\n  if (!hasComments && !images.every(Boolean)) {\n    comparisonResult.textContent = 'Dodaj po jednu sliku ili barem jedan komentar za oba profila.';\n    return;\n  }\n\n  comparisonResult.textContent = 'Uspoređujem profile…';\n  const findings = [];\n  if (hasComments) {\n    const matchingComments = commonItems(...comments);\n    const matchingPhrases = commonItems(...comments.map(phrases));\n    findings.push(matchingComments.length\n      ? 'Isti komentari nakon normalizacije (' + matchingComments.length + '): ' + matchingComments.slice(0, 3).join(' · ')\n      : 'Nema istih komentara u unesenim uzorcima.');\n    if (matchingPhrases.length) {\n      findings.push('Isti nizovi od četiri riječi: ' + matchingPhrases.slice(0, 5).join(' · '));\n    }\n  }\n\n  if (images.every(Boolean)) {\n    try {\n      const [first, second] = await Promise.all(images.map(imageSample));\n      const sameFile = first.digest.every((value, index) => value === second.digest[index]);\n      const distance = first.pixels.reduce((total, value, index) =>\n        total + Math.abs(value - second.pixels[index]), 0) / (32 * 32 * 3);\n      findings.push(sameFile || distance === 0\n        ? 'Slike se podudaraju.'\n        : distance <= 12\n          ? 'Slike izgledaju slično u umanjenom prikazu.'\n          : 'Slike se razlikuju u umanjenom prikazu.');\n    } catch (error) {\n      findings.push(error instanceof DOMException\n        ? 'Slike nije moguće pročitati za usporedbu.'\n        : error.message || 'Usporedba slika nije uspjela.');\n    }\n  }\n  if (run !== comparisonRun) return;\n  comparisonResult.replaceChildren(\n    element('h3', '@' + names[0] + ' i @' + names[1]),\n    ...findings.map(finding => element('p', finding))\n  );\n});\n\nlet rows = [];\nlet networkAccounts = new Set();\nlet networkGroups = [];\nlet networkImport = 0;\nlet networkLoaded = false;\nlet sessionRevision = 0;\nlet showFiltered = false;\nlet requestedProfile = '';\n\nfunction element(tag, content) {\n  const node = document.createElement(tag);\n  node.textContent = content;\n  return node;\n}\n\nfunction parseCommentTime(value) {\n  if (value == null) return null;\n  if (Number.isSafeInteger(value) && value >= 0 && value <= 8640000000000000) return value;\n  if (typeof value === 'string' && /^\\d{4}-\\d\\d-\\d\\dT\\d\\d:\\d\\d:\\d\\d(?:\\.\\d{1,3})?(?:Z|[+-]\\d\\d:\\d\\d)$/.test(value)) {\n    const time = Date.parse(value);\n    if (Number.isFinite(time)) return time;\n  }\n  throw new Error('Vrijeme komentara mora biti ISO zapis s vremenskom zonom ili Unix vrijeme u milisekundama.');\n}\n\nfunction commentFromInput(row) {\n  if (!row || typeof row.user !== 'string' || typeof row.text !== 'string') {\n    throw new Error('Svaki komentar mora imati korisničko ime i tekst.');\n  }\n  const user = username(row.user);\n  const text = row.text.slice(0, 2000);\n  if (!validUser(user) || !text.trim()) throw new Error('Neispravno korisničko ime ili prazan komentar.');\n  return { user, text, normalized: normalize(text), time: parseCommentTime(row.time), manualHidden: null };\n}\n\nasync function readArray(file, maxItems) {\n  if (!file || file.size > 1000000) throw new Error('Najveća dozvoljena veličina datoteke je 1 MB.');\n  let items;\n  try {\n    items = JSON.parse(await file.text());\n  } catch {\n    throw new Error('Datoteka mora sadržavati ispravan JSON.');\n  }\n  if (!Array.isArray(items) || !items.length || items.length > maxItems) {\n    throw new Error('Očekujem JSON niz s 1 do ' + maxItems + ' zapisa.');\n  }\n  return items;\n}\n\nlet profiles = new Map();\n\nfunction analyzeComments() {\n  const watch = new Set(userList('deny'));\n  const trusted = new Set(userList('allow'));\n  const blocked = settingsList('words');\n  const auto = $('auto').checked;\n  const sharedMessages = new Map();\n  profiles = new Map();\n\n  for (const row of rows) {\n    if (!profiles.has(row.user)) profiles.set(row.user, []);\n    profiles.get(row.user).push(row);\n    if (row.normalized.length < 18) continue;\n    if (!sharedMessages.has(row.normalized)) sharedMessages.set(row.normalized, new Set());\n    sharedMessages.get(row.normalized).add(row.user);\n  }\n\n  for (const userRows of profiles.values()) {\n    const identical = new Map();\n    const timed = userRows.filter(row => row.time !== null).sort((a, b) => a.time - b.time);\n    const recentMessages = new Map();\n    let start = 0;\n    for (const row of userRows) {\n      row.timedRepeat = false;\n      row.burst = false;\n      identical.set(row.normalized, (identical.get(row.normalized) || 0) + 1);\n    }\n    for (let i = 0; i < timed.length; i++) {\n      const row = timed[i];\n      while (row.time - timed[start].time >= 30000) {\n        const key = timed[start++].normalized;\n        recentMessages.set(key, recentMessages.get(key) - 1);\n      }\n      const repeats = (recentMessages.get(row.normalized) || 0) + 1;\n      recentMessages.set(row.normalized, repeats);\n      row.timedRepeat = repeats >= 3;\n      row.burst = i - start >= 5;\n    }\n\n    for (const row of userRows) {\n      row.blocked = blocked.some(phrase => row.normalized.includes(phrase));\n      row.link = hasLink(row.text);\n      row.repeat = identical.get(row.normalized) >= 3;\n      row.shared = (sharedMessages.get(row.normalized)?.size || 0) >= 3;\n      const signals = [\n        [watch.has(row.user), 'Lista za nadzor', 35],\n        [row.blocked, 'Blokirana fraza', 85],\n        [row.link, 'Link', 25],\n        [row.timedRepeat, 'Ista poruka najmanje 3 puta u 30 s', 65],\n        [row.burst, 'Najmanje 6 poruka u 30 s', 40]\n      ];\n      row.score = Math.min(100, signals.reduce((sum, [matched, , points]) => sum + (matched ? points : 0), 0));\n      row.reasons = signals.filter(([matched]) => matched).map(([, label]) => label);\n      if (row.repeat && !row.timedRepeat) row.reasons.push('Ista poruka najmanje 3 puta u sesiji');\n      if (row.shared) row.reasons.push('Isti tekst na najmanje 3 naloga');\n      row.hidden = row.manualHidden ?? (auto && row.score >= hideThreshold && !trusted.has(row.user));\n    }\n  }\n}\n\nfunction addComments(newRows) {\n  if (rows.length + newRows.length > maxComments) throw new Error('Sesija može sadržavati do 5.000 komentara.');\n  rows.push(...newRows);\n  analyzeComments();\n  render();\n}\n\nfunction normalizeIp(value) {\n  if (typeof value !== 'string' || value.length > 64) throw new Error('Neispravna IPv4 ili IPv6 adresa.');\n  const ip = value.trim();\n  if (!ip.includes(':')) {\n    const octets = ip.split('.');\n    if (octets.length !== 4 || !octets.every(part => /^(0|[1-9]\\d{0,2})$/.test(part) && Number(part) <= 255)) {\n      throw new Error('Neispravna IPv4 adresa.');\n    }\n    return new URL('http://[::ffff:' + ip + ']').hostname;\n  }\n  if (!/^[\\da-f:.]+$/i.test(ip)) throw new Error('Neispravna IPv6 adresa.');\n  try {\n    return new URL('http://[' + ip + ']').hostname;\n  } catch {\n    throw new Error('Neispravna IPv6 adresa.');\n  }\n}\n\nfunction groupNetworkRecords(records) {\n  const byAddress = new Map();\n  const accounts = new Set();\n  for (const record of records) {\n    const user = typeof record?.user === 'string' ? username(record.user) : '';\n    if (!validUser(user)) throw new Error('Mrežni zapis ima neispravno korisničko ime.');\n    const address = normalizeIp(record.ip);\n    if (!byAddress.has(address)) byAddress.set(address, new Set());\n    byAddress.get(address).add(user);\n    accounts.add(user);\n  }\n  // Source addresses are used only inside this import. Retain account groups in memory.\n  const groups = [...byAddress.values()]\n    .filter(group => group.size > 1)\n    .map(group => [...group].sort())\n    .sort((a, b) => b.length - a.length || a.join(',').localeCompare(b.join(',')))\n    .map((users, i) => ({ group: i + 1, users }));\n  return { accounts, groups };\n}\n\nfunction profileData(user, matchingGroups) {\n  const comments = profiles.get(user) || [];\n  const count = key => comments.filter(row => row[key]).length;\n  const repeatedMessages = new Set(comments.filter(row => row.repeat).map(row => row.normalized)).size;\n  const blocked = count('blocked');\n  const timedRepeat = count('timedRepeat');\n  const burst = count('burst');\n  const shared = count('shared');\n  const signals = [\n    { label: 'Komentari s blokiranom frazom', count: blocked, points: blocked ? 40 : 0 },\n    { label: 'Različite poruke ponovljene najmanje 3 puta u sesiji', count: repeatedMessages, points: repeatedMessages ? (timedRepeat ? 30 : 15) : 0 },\n    { label: 'Komentari s brzim ponavljanjem u 30 s', count: timedRepeat, points: 0 },\n    { label: 'Komentari poslani nakon najmanje 5 poruka u 30 s', count: burst, points: burst ? 20 : 0 },\n    { label: 'Komentari čiji je tekst zabilježen na najmanje 3 naloga', count: shared, points: shared ? 25 : 0 },\n    { label: 'Komentari s linkom', count: count('link'), points: 0 }\n  ];\n  const score = Math.min(100, signals.reduce((sum, signal) => sum + signal.points, 0));\n  let assessment = 'Bez uočenih signala spama';\n  if (score >= 65) assessment = 'Visok rizik spama · pregled moderatora';\n  else if (score > 0) assessment = 'Uočeni signali · pregled moderatora';\n  else if (comments.length < 3) assessment = 'Premalo komentara za procjenu';\n  return {\n    user, assessment,\n    identity: 'Nepotvrđen',\n    score: comments.length ? score : null,\n    comments: comments.length,\n    withTime: comments.length - comments.filter(row => row.time === null).length,\n    hidden: count('hidden'),\n    forReview: comments.filter(row => !row.hidden && needsReview(row)).length,\n    signals,\n    network: networkAccounts.has(user)\n      ? { observed: true, groups: matchingGroups }\n      : { observed: false, groups: [] },\n    examples: comments.filter(row => row.reasons.length)\n      .sort((a, b) => b.score - a.score)\n      .slice(0, 3)\n      .map(row => ({ text: row.text, reasons: row.reasons }))\n  };\n}\n\nfunction needsReview(row) {\n  return row.score >= alertThreshold || row.repeat || row.shared;\n}\n\nfunction renderProfile() {\n  if (!requestedProfile) return;\n  const matches = networkGroups.filter(group => group.users.includes(requestedProfile));\n  const profile = profileData(requestedProfile, matches.map(match => match.group));\n  const target = $('profile');\n  target.replaceChildren(\n    element('h3', '@' + profile.user + ' · ' + profile.assessment),\n    element('p', profile.score === null ? 'Ocjena rizika nije dostupna.' : 'Ocjena rizika ' + profile.score + '/100 · Identitet nepotvrđen'),\n    element('p', profile.comments + ' komentara, ' + profile.withTime + ' s vremenom, ' + profile.hidden + ' skrivenih, ' + profile.forReview + ' za pregled.')\n  );\n  if (profile.comments) {\n    const list = document.createElement('ul');\n    for (const { label, count, points } of profile.signals) {\n      list.append(element('li', label + ' · ' + count + (points ? ' (+' + points + ' bodova)' : '')));\n    }\n    target.append(list);\n  }\n  if (matches.length) {\n    for (const { group, users } of matches) {\n      const otherUsers = users.filter(user => user !== profile.user).map(user => '@' + user);\n      target.append(element('p', 'Zajednička IP adresa · grupa ' + group + ' · ' + otherUsers.join(', ')));\n    }\n  } else {\n    target.append(element('p', profile.network.observed ? 'U uvezenim zapisima nema drugog naloga s istom adresom.' : 'Nema mrežnog zapisa za ovaj nalog.'));\n  }\n  if (profile.examples.length) {\n    const examples = document.createElement('details');\n    examples.append(element('summary', 'Primjeri označenih komentara'));\n    for (const example of profile.examples) {\n      examples.append(element('p', example.reasons.join(', ') + ' · ' + example.text));\n    }\n    target.append(examples);\n  }\n}\n\nfunction renderNetwork() {\n  $('network-clear').disabled = !networkLoaded && $('network-file').disabled;\n  const target = $('network-results');\n  target.replaceChildren();\n  for (const { group, users } of networkGroups) {\n    const details = document.createElement('details');\n    details.append(element('summary', 'Grupa ' + group + ' · ' + users.length + ' različitih naloga'));\n    details.append(element('p', users.map(user => '@' + user).join(', ')));\n    target.append(details);\n  }\n}\n\nfunction render() {\n  const hidden = rows.filter(row => row.hidden).length;\n  const review = rows.filter(row => !row.hidden && needsReview(row)).length;\n  $('stats').textContent = rows.length + ' komentara · ' + hidden + ' lokalno skrivenih · ' + review + ' za pregled';\n  const fragment = document.createDocumentFragment();\n  for (const row of [...rows].reverse()) {\n    if (row.hidden && !showFiltered) continue;\n    const item = document.createElement('article');\n    item.append(\n      element('strong', '@' + row.user + ' · ' + row.score + '/100'),\n      element('p', row.text),\n      element('small', row.reasons.join(' · ') || 'Bez signala')\n    );\n    const actions = document.createElement('div');\n    actions.className = 'actions';\n    const hide = element('button', row.hidden ? 'Vrati komentar' : 'Sakrij lokalno');\n    hide.className = 'secondary';\n    hide.onclick = () => { row.manualHidden = row.hidden = !row.hidden; render(); };\n    const scan = element('button', 'Procijeni @' + row.user);\n    scan.className = 'secondary';\n    scan.onclick = () => {\n      $('user').value = row.user;\n      requestedProfile = row.user;\n      renderProfile();\n      $('user').focus();\n    };\n    actions.append(hide, scan);\n    item.append(actions);\n    fragment.append(item);\n  }\n  $('log').replaceChildren(fragment);\n  renderProfile();\n}\n\nfunction download(filename, data) {\n  const link = document.createElement('a');\n  const objectUrl = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));\n  link.href = objectUrl;\n  link.download = filename;\n  link.click();\n  setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);\n}\n\nfor (const id of ['auto', 'words', 'allow', 'deny']) {\n  $(id).onchange = () => { analyzeComments(); render(); };\n}\n\n$('add').onclick = () => {\n  try {\n    addComments([commentFromInput({ user: $('user').value, text: $('comment').value, time: Date.now() })]);\n    $('comment').value = '';\n    $('status').textContent = 'Komentar je analiziran.';\n  } catch (error) {\n    $('status').textContent = error.message;\n  }\n};\n\n$('file').onchange = async event => {\n  const input = event.currentTarget;\n  const currentSession = sessionRevision;\n  input.disabled = true;\n  try {\n    const items = await readArray(input.files[0], 1000);\n    if (currentSession !== sessionRevision) return;\n    addComments(items.map(commentFromInput));\n    $('status').textContent = 'Uvezeno komentara: ' + items.length + '.';\n  } catch (error) {\n    if (currentSession === sessionRevision) $('status').textContent = error.message;\n  } finally {\n    input.value = '';\n    input.disabled = false;\n  }\n};\n\n$('scan').onclick = () => {\n  const user = username($('user').value);\n  if (!validUser(user)) {\n    requestedProfile = '';\n    $('profile').textContent = 'Unesi ispravno TikTok korisničko ime.';\n    return;\n  }\n  requestedProfile = user;\n  renderProfile();\n};\n\n$('open').onclick = () => {\n  const user = username($('user').value);\n  if (validUser(user)) window.open('https://www.tiktok.com/@' + encodeURIComponent(user), '_blank', 'noopener,noreferrer');\n  else $('scan').click();\n};\n\nfunction clearNetwork() {\n  networkImport++;\n  networkAccounts = new Set();\n  networkGroups = [];\n  networkLoaded = false;\n  $('network-file').value = '';\n  $('network-file').disabled = !$('network-consent').checked;\n  $('network-status').textContent = '';\n  $('network-clear').disabled = true;\n  renderNetwork();\n  renderProfile();\n}\n\n$('network-consent').onchange = clearNetwork;\n$('network-clear').onclick = clearNetwork;\n$('network-file').onchange = async event => {\n  const input = event.currentTarget;\n  if (!$('network-consent').checked) return;\n  const revision = ++networkImport;\n  input.disabled = true;\n  $('network-clear').disabled = false;\n  try {\n    const records = await readArray(input.files[0], 2000);\n    if (revision !== networkImport) return;\n    const result = groupNetworkRecords(records);\n    networkAccounts = result.accounts;\n    networkGroups = result.groups;\n    networkLoaded = true;\n    $('network-status').textContent = networkAccounts.size + ' različitih naloga · ' + networkGroups.length + ' grupa s podudaranjem.';\n    renderNetwork();\n    renderProfile();\n  } catch (error) {\n    if (revision === networkImport) {\n      $('network-status').textContent = error.message + (networkLoaded ? ' Prikazani su prethodni rezultati.' : '');\n    }\n  } finally {\n    if (revision === networkImport) {\n      input.value = '';\n      input.disabled = false;\n      renderNetwork();\n    }\n  }\n};\n\n$('toggle').onclick = event => {\n  showFiltered = !showFiltered;\n  event.currentTarget.setAttribute('aria-pressed', String(showFiltered));\n  event.currentTarget.textContent = showFiltered ? 'Sakrij filtrirane' : 'Prikaži filtrirane';\n  render();\n};\n\n$('clear').onclick = () => {\n  if (!confirm('Obrisati komentare i mrežne rezultate ove sesije?')) return;\n  sessionRevision++;\n  viewerTracking.clear();\n  comparisonForm.reset();\n  rows = [];\n  profiles.clear();\n  requestedProfile = '';\n  $('profile').replaceChildren();\n  $('status').textContent = '';\n  $('user').value = '';\n  $('comment').value = '';\n  $('channel').value = '';\n  $('network-consent').checked = false;\n  clearNetwork();\n  render();\n};\n\n$('export').onclick = () => download('shield-v4-log.json', [...rows].reverse().map(\n  ({ user, text, time, score, reasons, hidden }) => ({ user, text, time, score, reasons, hidden })\n));\n\n$('export-report').onclick = () => {\n  const users = new Set([...profiles.keys(), ...networkAccounts]);\n  if (requestedProfile) users.add(requestedProfile);\n  const groupsByUser = new Map();\n  for (const group of networkGroups) {\n    for (const user of group.users) {\n      if (!groupsByUser.has(user)) groupsByUser.set(user, []);\n      groupsByUser.get(user).push(group.group);\n    }\n  }\n  download('shield-v4-moderatorski-izvjestaj.json', {\n    channel: $('channel').value.trim(),\n    exportedAt: new Date().toISOString(),\n    viewerReadings: viewerTracking.readings(),\n    notes: 'Ocjene su heuristika za pregled spama. Mrežna podudaranja ne ulaze u ocjenu.',\n    profiles: [...users].sort().map(user => profileData(user, groupsByUser.get(user) || [])),\n    networkGroups\n  });\n};\n\nrender();\n</script>\n</body>\n</html>".replace("<!-- LIVE_VIEWER_TRACKING -->", () => VIEWER_TRACKING_PANEL);
