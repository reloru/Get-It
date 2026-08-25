/** The Worker's own pages. One file, no build step, no framework. */

const SHELL_CSS = `
:root{--bg:#0b0b0c;--surface:#141416;--elev:#1c1c1f;--fg:#f3f1ec;--muted:#8e8d88;--subtle:#6a6965;
 --accent:#e8e2d6;--accent-fg:#0b0b0c;--border:#2a2a2e;--ok:#8fad90;--warn:#c4a574;--danger:#c47a72;
 --display:"Newsreader",ui-serif,Georgia,serif;--sans:"IBM Plex Sans",ui-sans-serif,system-ui,sans-serif}
*{box-sizing:border-box}
html,body{margin:0;background:var(--bg);color:var(--fg);font-family:var(--sans);-webkit-font-smoothing:antialiased}
body{min-height:100dvh}
a{color:inherit}
header{border-bottom:1px solid var(--border);position:sticky;top:0;background:rgba(11,11,12,.9);backdrop-filter:blur(12px);z-index:10}
.wrap{max-width:52rem;margin:0 auto;padding:0 1rem}
header .wrap{height:3.75rem;display:flex;align-items:center;justify-content:space-between}
.word{font-family:var(--display);font-style:italic;font-size:1.5rem;text-decoration:none}
nav{display:flex;gap:.25rem}
nav a{height:2.25rem;display:inline-flex;align-items:center;padding:0 .7rem;border-radius:11px;color:var(--muted);font-size:.85rem;text-decoration:none}
nav a.on{background:var(--elev);color:var(--fg)}
main{padding:2rem 0 5rem}
h1{font-family:var(--display);font-style:italic;font-weight:500;font-size:clamp(1.9rem,5vw,2.75rem);letter-spacing:-.03em;margin:.4rem 0 0}
h2{font-size:1rem;font-weight:600;margin:0 0 .3rem}
.kicker{font-size:.7rem;letter-spacing:.18em;text-transform:uppercase;color:var(--subtle);margin:0}
.lede{color:var(--muted);max-width:34rem;line-height:1.6;font-size:.92rem}
.card{background:var(--surface);border:1px solid var(--border);border-radius:20px;padding:1.1rem}
input,button,textarea,select{font:inherit}
input,textarea{width:100%;border-radius:14px;border:1px solid var(--border);background:var(--elev);color:var(--fg);padding:.8rem 1rem;outline:none}
input{height:3rem;padding:0 1rem}
textarea{min-height:8rem;font-family:ui-monospace,SFMono-Regular,monospace;font-size:.75rem;resize:vertical}
input:focus,textarea:focus{border-color:color-mix(in oklab,var(--accent) 50%,var(--border))}
button{cursor:pointer;border:0;border-radius:14px;height:3rem;padding:0 1.1rem;background:var(--accent);color:var(--accent-fg);font-weight:600}
button.ghost{background:var(--elev);color:var(--fg);border:1px solid var(--border);font-weight:500}
button:disabled{opacity:.4;cursor:default}
.row{display:flex;gap:.5rem;flex-wrap:wrap;margin-top:.75rem;align-items:center}
.split{display:flex;gap:.5rem;flex-wrap:wrap}.split input{flex:1;min-width:14rem}
.err{color:var(--danger);background:color-mix(in oklab,var(--danger) 12%,transparent);border:1px solid color-mix(in oklab,var(--danger) 30%,transparent);border-radius:14px;padding:.85rem 1rem;font-size:.88rem;line-height:1.5}
.warn{color:var(--warn);background:color-mix(in oklab,var(--warn) 10%,transparent);border:1px solid color-mix(in oklab,var(--warn) 26%,transparent);border-radius:14px;padding:.8rem 1rem;font-size:.83rem;line-height:1.5;margin-top:.6rem}
.hint{color:var(--muted);font-size:.82rem;margin-top:.45rem;line-height:1.5}
.muted{color:var(--muted);font-size:.82rem}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:.6rem;margin-top:1rem}
.tile{border:1px solid var(--border);border-radius:14px;overflow:hidden;background:#000;display:flex;flex-direction:column}
.tile .thumb{height:104px;width:100%;object-fit:cover;display:block;background:#000}
.tile .ph{height:104px;display:flex;align-items:center;justify-content:center;font-size:26px;color:var(--subtle);background:var(--elev)}
.tile .meta{padding:.45rem .55rem;font-size:.66rem;color:var(--muted);line-height:1.4;word-break:break-all;flex:1}
.tile .meta b{display:block;color:var(--fg);font-size:.72rem}
.tile a.save{display:block;text-align:center;padding:.5rem;background:var(--elev);border-top:1px solid var(--border);font-size:.75rem;text-decoration:none;font-weight:600}
.tile a.save:hover{background:var(--accent);color:var(--accent-fg)}
.chips{display:flex;gap:.35rem;flex-wrap:wrap;margin-top:.9rem}
.chip{background:var(--elev);border:1px solid var(--border);color:var(--muted);font-size:.72rem;padding:.35rem .7rem;border-radius:999px;cursor:pointer}
.chip.on{background:var(--accent);color:var(--accent-fg);border-color:var(--accent);font-weight:600}
.steps{display:grid;gap:.6rem;margin-top:1.25rem}
.step{background:var(--surface);border:1px solid var(--border);border-radius:18px;padding:.95rem 1.1rem}
.step .n{font-size:.68rem;letter-spacing:.14em;text-transform:uppercase;color:var(--subtle)}
code{font-family:ui-monospace,SFMono-Regular,monospace;font-size:.74rem;word-break:break-all;background:var(--elev);padding:.15rem .4rem;border-radius:6px;display:inline-block}
pre code{display:block;padding:.7rem .85rem;white-space:pre-wrap}
.bm{display:inline-block;background:var(--accent);color:var(--accent-fg);font-weight:700;padding:.7rem 1.2rem;border-radius:14px;text-decoration:none;cursor:grab}
details{margin-top:.8rem;border-top:1px solid var(--border);padding-top:.8rem}
summary{cursor:pointer;font-size:.85rem;color:var(--muted)}
.tag{display:inline-block;font-size:.66rem;padding:.16rem .45rem;border-radius:5px;background:var(--elev);color:var(--muted);margin-left:.35rem}
`;

function shell(origin: string, view: string, body: string, script: string) {
  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#0B0B0C"><meta name="referrer" content="no-referrer">
<title>Get It</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500;600&family=Newsreader:ital,opsz,wght@1,6..72,400;1,6..72,500&display=swap" rel="stylesheet">
<style>${SHELL_CSS}</style></head>
<body>
<header><div class="wrap">
  <a class="word" href="/">Get It</a>
  <nav>
    <a href="/" class="${view === "grab" ? "on" : ""}">Grab</a>
    <a href="/scan" class="${view === "scan" ? "on" : ""}">Scan</a>
    <a href="/shortcut" class="${view === "shortcut" ? "on" : ""}">Shortcut</a>
    <a href="/settings" class="${view === "settings" ? "on" : ""}">Settings</a>
  </nav>
</div></header>
<main class="wrap" data-origin="${origin}">${body}</main>
<script>
const ORIGIN = document.querySelector("main").dataset.origin;
const store = {
  get token(){ try { return localStorage.getItem("get-it-token") || ""; } catch { return ""; } },
  set token(v){ try { localStorage.setItem("get-it-token", String(v).trim()); } catch {} },
};
function esc(s){ return String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c])); }
function renderResult(target, result, warnings){
  const items = result.items || [];
  const kinds = [...new Set(items.map(i => i.kind))];
  let filter = "all";
  function paint(){
    const list = items.filter(i => filter === "all" || i.kind === filter);
    target.innerHTML =
      '<h2 style="font-family:var(--display);font-style:italic;font-weight:500;font-size:1.35rem;margin:1.4rem 0 .2rem">' + esc(result.title || "") + '</h2>' +
      '<p class="muted">' + esc(result.source || "") + (result.author ? " · " + esc(result.author) : "") + " · " + items.length + " file" + (items.length === 1 ? "" : "s") + '</p>' +
      (warnings || []).map(w => '<div class="warn">' + esc(w) + '</div>').join("") +
      '<div class="chips">' + ["all", ...kinds].map(k =>
        '<button class="chip' + (filter === k ? " on" : "") + '" data-k="' + k + '">' + k + " " +
        (k === "all" ? items.length : items.filter(i => i.kind === k).length) + '</button>').join("") + '</div>' +
      '<div class="grid">' + list.map(i => {
        const href = ORIGIN + "/api/download?src=" + encodeURIComponent(i.url) +
          "&filename=" + encodeURIComponent(i.filename) +
          (i.referer ? "&referer=" + encodeURIComponent(i.referer) : "") +
          "&access_token=" + encodeURIComponent(store.token);
        const thumb = i.kind === "image"
          ? '<img class="thumb" loading="lazy" referrerpolicy="no-referrer" src="' + esc(i.url) + '" onerror="this.outerHTML=\\'<div class=&quot;ph&quot;>▦</div>\\'">'
          : '<div class="ph">' + (i.kind === "video" ? "▶" : "♪") + '</div>';
        const dims = i.width && i.height ? i.width + "×" + i.height : i.quality;
        return '<div class="tile">' + thumb +
          '<div class="meta"><b>' + esc((i.ext || "").toUpperCase()) + " · " + esc(dims) + '</b>' +
          esc(i.via || "") + (i.note ? '<div style="color:var(--warn);margin-top:.3rem">' + esc(i.note) + '</div>' : "") + '</div>' +
          (i.note ? "" : '<a class="save" href="' + href + '">Save</a>') + '</div>';
      }).join("") + '</div>';
    target.querySelectorAll(".chip").forEach(c => c.onclick = () => { filter = c.dataset.k; paint(); });
  }
  paint();
}
${script}
</script>
</body></html>`;
}

export function pageHtml(origin: string, path: string): string {
  if (path === "/settings") return settingsPage(origin);
  if (path === "/shortcut") return shortcutPage(origin);
  if (path === "/scan") return scanPage(origin);
  return grabPage(origin);
}

/* ------------------------------------------------------------------ */

function grabPage(origin: string) {
  return shell(
    origin,
    "grab",
    `<p class="kicker">Server-side</p>
     <h1>Paste a link.</h1>
     <p class="lede">Works when the page serves real HTML: news sites, blogs, wikis, Reddit, most public posts.
       It will not work for anything that needs your login or paints itself with JavaScript —
       for those, use <a href="/scan">Scan</a>.</p>
     <form class="card" id="f" style="margin-top:1.4rem">
       <div class="split">
         <input id="u" inputmode="url" autocapitalize="off" autocorrect="off" placeholder="https://" />
         <button id="go">Grab</button>
       </div>
       <p class="hint" id="s"></p>
     </form>
     <div id="out"></div>`,
    `
const f = document.getElementById("f"), u = document.getElementById("u"),
      s = document.getElementById("s"), out = document.getElementById("out"), go = document.getElementById("go");
u.value = new URLSearchParams(location.search).get("url") || "";
async function run(url){
  if (!url) return;
  if (!store.token){ s.innerHTML = 'Add your access token in <a href="/settings">Settings</a> first.'; return; }
  s.textContent = "Reading…"; out.innerHTML = ""; go.disabled = true;
  try {
    const res = await fetch("/api/extract", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer " + store.token },
      body: JSON.stringify({ url }),
    });
    const data = await res.json();
    if (!data.ok){
      s.innerHTML = '<div class="err"><b>' + esc(data.message || "Failed") + "</b>" +
        (data.hint ? '<div style="margin-top:.5rem;font-weight:400">' + esc(data.hint) + "</div>" : "") + "</div>";
      return;
    }
    s.textContent = "";
    renderResult(out, data.result, data.result.warnings);
  } catch (e) {
    s.innerHTML = '<div class="err">' + esc(e.message || "Request failed") + "</div>";
  } finally { go.disabled = false; }
}
f.onsubmit = e => { e.preventDefault(); run(u.value.trim()); };
if (u.value) run(u.value.trim());
`,
  );
}

/* ------------------------------------------------------------------ */

function scanPage(origin: string) {
  return shell(
    origin,
    "scan",
    `<p class="kicker">In your browser</p>
     <h1>Scan what's on screen.</h1>
     <p class="lede">A server fetching a URL is logged out, has a datacenter IP, and runs no JavaScript.
       That is why link-pasting misses so much. These two run inside the page you are actually looking at,
       with your session and the rendered DOM.</p>

     <div class="card" style="margin-top:1.4rem">
       <h2>1. The bookmarklet <span class="tag">best</span></h2>
       <p class="muted">Drag this to your bookmarks bar. On any page, click it: a panel lists every image,
         video, and audio file the page is really showing, full-resolution where the CDN allows it.</p>
       <p style="margin:.9rem 0 .2rem"><a class="bm" id="bm" href="#">Get It</a></p>
       <p class="hint" id="bmhint"></p>
       <details>
         <summary>iPhone / iPad</summary>
         <p class="hint">Safari cannot drag. Add any page as a bookmark, then edit that bookmark:
           rename it <b>Get It</b> and replace its address with the code below. Then open a page,
           tap the bookmarks icon, and tap Get It.</p>
         <pre><code id="bmcode"></code></pre>
         <button class="ghost" id="copybm" style="height:2.5rem">Copy bookmarklet</button>
       </details>
     </div>

     <div class="card" style="margin-top:.8rem">
       <h2>2. Paste the page source</h2>
       <p class="muted">No bookmarklet needed, and it works for pages behind your login.
         On the page press ⌘⌥U / Ctrl+U, select all, copy, and paste here.</p>
       <form id="hf" style="margin-top:.8rem">
         <input id="hu" placeholder="Page URL (so relative links resolve)" />
         <textarea id="ht" placeholder="Paste the page HTML here" style="margin-top:.5rem"></textarea>
         <div class="row"><button id="hgo">Scan HTML</button></div>
         <p class="hint" id="hs"></p>
       </form>
     </div>
     <div id="out"></div>`,
    `
const bm = document.getElementById("bm"), bmcode = document.getElementById("bmcode"),
      bmhint = document.getElementById("bmhint"), out = document.getElementById("out");
function bookmarklet(){
  const cfg = JSON.stringify({ origin: ORIGIN, token: store.token });
  return "javascript:(function(){var s=document.createElement('script');s.src='" + ORIGIN +
    "/bookmarklet.js?v=2';s.onload=function(){window.__getIt(" + cfg + ")};document.body.appendChild(s)})()";
}
function refreshBm(){
  const code = bookmarklet();
  bm.href = code;
  bmcode.textContent = code;
  bmhint.innerHTML = store.token
    ? "Your access token is baked in, so downloads route through the Worker (that is what gets past hotlink blocks)."
    : 'No token saved. It still scans, but downloads go direct. Add one in <a href="/settings">Settings</a> and reload for the reliable path.';
}
refreshBm();
bm.onclick = e => { e.preventDefault(); alert("Drag this button to your bookmarks bar — clicking it here does nothing."); };
document.getElementById("copybm").onclick = () => navigator.clipboard.writeText(bookmarklet()).then(() => alert("Copied."));

const hf = document.getElementById("hf"), ht = document.getElementById("ht"),
      hu = document.getElementById("hu"), hs = document.getElementById("hs"), hgo = document.getElementById("hgo");
hf.onsubmit = async e => {
  e.preventDefault();
  if (!store.token){ hs.innerHTML = 'Add your access token in <a href="/settings">Settings</a> first.'; return; }
  hs.textContent = "Scanning…"; out.innerHTML = ""; hgo.disabled = true;
  try {
    const res = await fetch("/api/scan-html", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer " + store.token },
      body: JSON.stringify({ html: ht.value, url: hu.value.trim() || undefined }),
    });
    const data = await res.json();
    if (!data.ok){ hs.innerHTML = '<div class="err">' + esc(data.message) + "</div>"; return; }
    hs.textContent = "";
    renderResult(out, data.result, []);
  } catch (err) {
    hs.innerHTML = '<div class="err">' + esc(err.message) + "</div>";
  } finally { hgo.disabled = false; }
};
`,
  );
}

/* ------------------------------------------------------------------ */

function shortcutPage(origin: string) {
  return shell(
    origin,
    "shortcut",
    `<p class="kicker">iOS</p>
     <h1>Share, save, done.</h1>
     <p class="lede">One tap from the share sheet to a file in Photos or Files. This only covers links whose
       media the server can reach — see <a href="/scan">Scan</a> for everything else.</p>
     <div class="steps">
       <div class="step"><div class="n">Step 1</div><h2>New shortcut, Share Sheet on</h2>
         <p class="muted">Shortcuts → + → ⓘ → <b>Show in Share Sheet</b>. Accepted types: <b>URLs</b>, <b>Text</b>, <b>Safari web pages</b>. Turn everything else off.</p></div>
       <div class="step"><div class="n">Step 2</div><h2>Get Contents of URL</h2>
         <p class="muted">Type this address literally. Do <b>not</b> put a variable pill in the address field.</p>
         <p><code id="ep"></code></p></div>
       <div class="step"><div class="n">Step 3</div><h2>Add the header</h2>
         <p class="muted">On that action: <b>Show More</b> → <b>Headers</b> → <b>+</b>.
           Key <code>X-Grab-Url</code>, and for the value insert <b>Shortcut Input</b> as a variable.
           It must appear as a blue pill. Typed text like <code>[URL]</code> is the single most common mistake.</p></div>
       <div class="step"><div class="n">Step 4</div><h2>Save File</h2>
         <p class="muted">Add <b>Save File</b> (ask where to save, off) or <b>Save to Photo Album</b>. Done.</p></div>
       <div class="step"><div class="n">Optional</div><h2>Force audio or image</h2>
         <p class="muted">Append <code>&amp;prefer=audio</code> or <code>&amp;prefer=image</code> to the address for a second shortcut.</p></div>
     </div>
     <div class="warn" style="margin-top:1rem">If a grab fails, the Worker replies with JSON explaining exactly why
       instead of saving a broken file. Add a <b>Show Result</b> action after Get Contents while you are setting this up.</div>`,
    `
const ep = document.getElementById("ep");
function refresh(){ ep.textContent = ORIGIN + "/api/grab?access_token=" + (store.token || "YOUR_TOKEN"); }
refresh();
`,
  );
}

/* ------------------------------------------------------------------ */

function settingsPage(origin: string) {
  return shell(
    origin,
    "settings",
    `<p class="kicker">Access</p>
     <h1>Why there's a token.</h1>
     <p class="lede">This Worker fetches URLs and streams files back. Left open, anyone who found the address
       could use it as a free anonymous proxy on your Cloudflare account — bandwidth, rate limits, and abuse
       reports all land on you. <code>ACCESS_TOKEN</code> is a single shared secret so only you can call it.
       That is the whole reason it exists.</p>
     <form class="card" id="sf" style="margin-top:1.4rem">
       <h2>Access token</h2>
       <p class="muted">Stored in this browser only. Must match the <code>ACCESS_TOKEN</code> secret on the Worker.</p>
       <input id="t" type="password" autocomplete="off" style="margin-top:.6rem" />
       <div class="row"><button>Save on this device</button><button type="button" class="ghost" id="test">Test it</button></div>
       <p class="hint" id="msg"></p>
     </form>
     <div class="card" style="margin-top:.8rem">
       <h2>Rotate it</h2>
       <p class="muted">Generate a new one with <code>openssl rand -hex 32</code>, update the <code>ACCESS_TOKEN</code>
         GitHub secret, re-run Deploy, then paste it here and into your shortcut.</p>
     </div>`,
    `
const t = document.getElementById("t"), msg = document.getElementById("msg");
t.value = store.token;
document.getElementById("sf").onsubmit = e => {
  e.preventDefault(); store.token = t.value; msg.textContent = "Saved on this device.";
};
document.getElementById("test").onclick = async () => {
  msg.textContent = "Checking…";
  try {
    const r = await fetch("/api/extract", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer " + t.value.trim() },
      body: JSON.stringify({ url: "https://example.com/" }),
    });
    const d = await r.json();
    msg.textContent = r.status === 401
      ? "Rejected — that token does not match the Worker's ACCESS_TOKEN."
      : "Token accepted. (The Worker answered: " + (d.code || "ok") + ")";
  } catch (err) { msg.textContent = "Could not reach the Worker: " + err.message; }
};
`,
  );
}
