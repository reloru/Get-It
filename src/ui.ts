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
       <p class="hint">Not available on iPhone or iPad: Safari has no bookmarks bar and cannot drag, and the
         embedded scanner is far too large to paste into a bookmark's address field.
         <a href="/shortcut">Shortcut B</a> is the iOS equivalent — the identical scanner, run through the
         <b>Run JavaScript on Web Page</b> action.</p>
     </div>

     <div class="card" style="margin-top:.8rem">
       <h2>2. Paste the page source</h2>
       <p class="muted">No bookmarklet needed, and it works for pages behind your login.
         On the page press ⌘⌥U / Ctrl+U, select all, copy, and paste here.
         Desktop only — iOS Safari has no view-source.</p>
       <form id="hf" style="margin-top:.8rem">
         <input id="hu" placeholder="Page URL (so relative links resolve)" />
         <textarea id="ht" placeholder="Paste the page HTML here" style="margin-top:.5rem"></textarea>
         <div class="row"><button id="hgo">Scan HTML</button></div>
         <p class="hint" id="hs"></p>
       </form>
     </div>
     <div id="out"></div>`,
    `
const bm = document.getElementById("bm"), bmhint = document.getElementById("bmhint"),
      out = document.getElementById("out");

// Everything on this page is desktop-only. On a phone, say so at the top rather
// than leading with a drag target that cannot work there.
const touchOnly = matchMedia("(pointer: coarse)").matches && !matchMedia("(pointer: fine)").matches;
if (touchOnly) {
  const note = document.createElement("div");
  note.className = "warn";
  note.style.marginTop = "1.2rem";
  note.innerHTML = "<b>You are on a touch device — this page is for desktop.</b><br>" +
    "Safari on iPhone and iPad has no bookmarks bar, cannot drag a bookmarklet, and has no view-source. " +
    'Use <a href="/shortcut">the shortcut</a> instead: recipe B runs this exact scanner inside the Safari ' +
    "page, through Run JavaScript on Web Page.";
  const main = document.querySelector("main");
  main.insertBefore(note, main.querySelector(".card"));
}
// The whole scanner is inlined into the bookmarklet rather than pulled from a
// <script src>. Content-Security-Policy blocks injected external scripts on a
// lot of large sites, which is exactly where you want this to work.
let BUNDLE = "";
function bookmarklet(){
  if (!BUNDLE) return "";
  const cfg = JSON.stringify({ origin: ORIGIN, token: store.token });
  return "javascript:" + encodeURIComponent("(function(){" + BUNDLE + ";window.__getIt(" + cfg + ")})()");
}
function refreshBm(){
  const code = bookmarklet();
  if (!code) { bmhint.textContent = "Loading the scanner…"; return; }
  bm.href = code;
  bmhint.innerHTML = (store.token
    ? "Your access token is baked in, so downloads route through the Worker — that is what gets past hotlink blocking. "
    : 'No token saved, so downloads go direct and some sites will refuse them. Add one in <a href="/settings">Settings</a> and reload. ')
    + "The link is around " + Math.round(code.length / 1024) + " KB because the scanner is embedded in it.";
}
refreshBm();
fetch("/bookmarklet.js").then(r => r.text()).then(t => { BUNDLE = t; refreshBm(); })
  .catch(() => { bmhint.textContent = "Could not load the scanner from this Worker."; });
bm.onclick = e => { e.preventDefault(); alert("Drag this button to your bookmarks bar. Clicking it here does nothing."); };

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
    `<p class="kicker">iOS Shortcuts</p>
     <h1>Two shortcuts.</h1>
     <p class="lede">One saves the media behind a link you share. The other reads the page you are looking at,
       in Safari, with your session. They are separate because they hit different walls — build whichever you need,
       or both.</p>

     <div class="card" style="margin-top:1.4rem">
       <h2>A · Save from a shared link</h2>
       <p class="muted">Works from any app's share sheet. The Worker fetches the link and streams back one file.
         It cannot see anything that needs your login or is drawn by JavaScript — that is shortcut B.</p>

       <div class="steps">
         <div class="step"><div class="n">1 · New shortcut</div>
           <p class="muted">Shortcuts app → <b>+</b> → tap <b>ⓘ</b> (Details) → turn on <b>Show in Share Sheet</b>.
             Under <b>Share Sheet Types</b>, leave only <b>URLs</b>, <b>Text</b>, and <b>Safari web pages</b> on.</p></div>

         <div class="step"><div class="n">2 · Get Contents of URL</div>
           <p class="muted">Add the action. Its URL field starts out empty, showing the grey placeholder word
             <i>URL</i>. Tap it and type this address in — all one line, nothing else in the field:</p>
           <pre><code id="ep"></code></pre>
           <p class="hint">Do not drag a variable into this field. The shared link does not go here — it goes in
             the header in the next step.</p></div>

         <div class="step"><div class="n">3 · The header</div>
           <p class="muted">On that same action tap <b>Show More</b> → <b>Headers</b> → <b>+</b>.
             Type <code>X-Grab-Url</code> as the key. For the value, tap the field, then pick
             <b>Shortcut Input</b> from the variable bar above the keyboard.</p>
           <p class="hint">It has to end up as a blue pill that reads <i>Shortcut Input</i>. If you typed the
             letters instead, the Worker will tell you so by name rather than saving a broken file.</p></div>

         <div class="step"><div class="n">4 · Save it</div>
           <p class="muted">Add <b>Save File</b> and turn <b>Ask Where to Save</b> off.</p>
           <p class="hint">Prefer <b>Save to Photo Album</b>? It only accepts images and video, and this route
             can return an mp3 — from SoundCloud, say — which Photos rejects with an error. Add
             <code>&amp;prefer=image</code> or <code>&amp;prefer=video</code> to the address if you want to save
             straight to the camera roll.</p></div>

         <div class="step"><div class="n">Optional</div>
           <p class="muted">Make copies with <code>&amp;prefer=audio</code> or <code>&amp;prefer=image</code>
             appended to the address to force what gets picked.</p></div>
       </div>
       <p class="hint">To use it: open a post, tap <b>Share</b>, pick your shortcut.</p>
     </div>

     <div class="card" style="margin-top:.8rem">
       <h2>B · Scan the page you're on <span class="tag">Safari only</span></h2>
       <p class="muted">This runs the Get It scanner inside the Safari page itself, so it sees the rendered DOM
         and whatever you are logged into. It is the phone version of the bookmarklet, and it is the only route
         on iOS that can reach content a logged-out server cannot.</p>
       <div class="warn"><b>Where this works.</b> Apple's constraint is about the input <i>type</i>, not the
         share sheet: a "Safari web page" item is something only Safari hands out.
         <br><br>
         Share from <b>Safari</b> → you get a page → this works.<br>
         Share from the <b>Instagram / X / TikTok app</b> → you get a plain URL, not a page → the action receives
         nothing and the shortcut does nothing.<br>
         Run it from the Shortcuts app's play button or the Home Screen → same, nothing.
         <br><br>
         So for an app: share the post to <b>Safari</b> (or copy the link and open it there) and run this from
         Safari's share sheet. Or use shortcut A on the link, which works from any app but is limited to what a
         logged-out server can fetch.</div>

       <div class="steps">
         <div class="step"><div class="n">1 · New shortcut</div>
           <p class="muted">Shortcuts → <b>+</b> → <b>ⓘ</b> → <b>Show in Share Sheet</b> on. Under
             <b>Share Sheet Types</b>, make sure <b>Safari web pages</b> is on.</p>
           <p class="hint">iOS does not let you switch <b>Apps</b> off, so this shortcut will still be offered
             inside Instagram, X, and everywhere else — and it will fail there, because those hand it a link
             rather than a page. That is not something you can configure away. Give it a name you can tell
             apart at a glance, and reach for the shortcut in section A when you are sharing out of an app.</p></div>

         <div class="step"><div class="n">2 · Run JavaScript on Web Page</div>
           <p class="muted">Add the action. Leave its input as <b>Shortcut Input</b>. Tap the code area, select
             the placeholder text, and paste the scanner in its place.</p>
           <div class="row"><button id="copyjs">Copy the scanner</button><span class="muted" id="jssize"></span></div>
           <p class="hint">It is a big paste — that is the whole scanner, inlined on purpose. Loading it from a
             URL would be blocked by the content-security policy on a lot of sites, which is precisely where you
             would want it.</p></div>

         <div class="step"><div class="n">3 · Get Dictionary Value</div>
           <p class="muted">The scanner returns a dictionary. Add <b>Get Dictionary Value</b>, set
             <b>Get</b> to <b>Value</b>, and set <b>Key</b> to one of:</p>
           <p class="muted"><code>urls</code> every file it found · <code>images</code> · <code>videos</code> ·
             <code>audio</code> · <code>best</code> just the single best file · <code>notes</code> what it
             could not reach and why · <code>counts</code> a breakdown of how many items came from each
             detector (<code>img</code>, <code>css:backgroundImage</code>, and so on) — Quick Look this one if a
             page is returning things that do not belong to it, to see where they are coming from</p>
           <p class="hint">Using <code>best</code>? Skip step 4 — you have one URL, not a list.</p>
           <p class="hint"><code>images</code> is the most reliable list. <code>urls</code> includes every
             candidate found in the page, and a few of those are variants a site advertises but never actually
             generated. Those come back as a small JSON error rather than a file, so looping over
             <code>urls</code> can leave a couple of junk <code>.json</code> files behind.</p></div>

         <div class="step"><div class="n">4 · Repeat with Each</div>
           <p class="muted">Add <b>Repeat with Each</b>, with the Dictionary Value as its input.
             Steps 5 and 6 go inside the loop.</p></div>

         <div class="step"><div class="n">5 · Get Contents of URL</div>
           <p class="muted">Address — type it literally, nothing else in the field:</p>
           <pre><code id="dl"></code></pre>
           <p class="muted">Then <b>Show More</b> → <b>Headers</b> → <b>+</b>. Key <code>X-Src</code>, and for the
             value insert <b>Repeat Item</b> as a variable. Method stays <b>GET</b>.</p>
           <p class="hint">The image URL travels in the header, not in the address. That matters: iOS cannot
             build a URL with another URL inside it without hand-rolled encoding, and its own parser then fails
             on the nested <code>https://</code>. The header sidesteps both.</p></div>

         <div class="step"><div class="n">6 · Save</div>
           <p class="muted">Add <b>Save to Photo Album</b> if you took the <code>images</code> or
             <code>videos</code> key in step 3 — Photos refuses anything else. Otherwise <b>Save File</b> with
             <b>Ask Where to Save</b> off.</p>
           <p class="hint">Want to name files yourself? Add a second header <code>X-Filename</code>. Skip it and
             the name comes from the URL.</p></div>

       </div>
       <p class="hint">To use it: open the page in <b>Safari</b>, tap <b>Share</b>, pick your shortcut.</p>
     </div>

     <div class="card" style="margin-top:.8rem">
       <h2>C · No setup at all</h2>
       <p class="muted">Apple ships two actions that need neither this Worker nor a token:
         <b>Get Contents of Webpage</b> followed by <b>Get Images from Input</b>, then
         <b>Save to Photo Album</b>. That is worth knowing about.</p>
       <p class="muted">It only returns images, only the ones Apple's own extraction finds, and at whatever size
         the page happened to reference. Get It's scanner reads srcset, lazy-load attributes, CSS backgrounds,
         shadow DOM, and embedded JSON, then upgrades known CDN thumbnails to the original file. Use C when you
         want something quick, B when C came back thin.</p>
     </div>

     <div class="warn" style="margin-top:1rem">While you are building either one, add a <b>Quick Look</b> action
       at the end — on some versions it is called <b>Show Content</b>. Every failure from this Worker is readable
       JSON saying what went wrong and what to do, and it never saves a broken file, so a shortcut that seems to
       do nothing means an action above it is misconfigured.</div>`,
    `
const ep = document.getElementById("ep");
const dl = document.getElementById("dl");
function refresh(){
  const t = store.token || "YOUR_TOKEN";
  ep.textContent = ORIGIN + "/api/grab?access_token=" + t;
  dl.textContent = ORIGIN + "/api/download?access_token=" + t;
}
refresh();
if (!store.token) {
  const n = document.createElement("div");
  n.className = "warn";
  n.innerHTML = 'These addresses say YOUR_TOKEN because no token is saved in this browser. Add it in <a href="/settings">Settings</a> and reload, and they will be filled in ready to copy.';
  document.querySelector("main").insertBefore(n, document.querySelector(".card"));
}
const copy = document.getElementById("copyjs");
const size = document.getElementById("jssize");
let cached = "";
fetch("/shortcut.js").then(r => r.text()).then(t => {
  cached = t;
  size.textContent = Math.round(t.length / 1024) + " KB";
}).catch(() => { size.textContent = "(load failed — open /shortcut.js directly)"; });
copy.onclick = async () => {
  if (!cached) { alert("Still loading — try again in a second."); return; }
  try {
    await navigator.clipboard.writeText(cached);
    copy.textContent = "Copied";
    setTimeout(() => (copy.textContent = "Copy the scanner"), 1500);
  } catch {
    window.open("/shortcut.js", "_blank");
  }
};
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
