const REDIRECT_URI = "https://stream-sheild-pro.mirza-prolic.workers.dev/auth/callback/";
const SCOPES = "user.info.basic,user.info.profile,user.info.stats,video.list";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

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
          <p>STREAM SHIELD PRO obrađuje samo TikTok podatke koje korisnik odobri putem službene autorizacije.</p>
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

        ${moderatorPanel()}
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
