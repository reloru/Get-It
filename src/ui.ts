export function pageHtml(origin: string, path: string) {
  const view = path === "/shortcut" ? "shortcut" : path === "/settings" ? "settings" : "grab";
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
  <meta name="theme-color" content="#0B0B0C" />
  <title>Get It</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500;600&family=Newsreader:ital,opsz,wght@1,6..72,400;1,6..72,500&display=swap" rel="stylesheet" />
  <style>
    :root {
      --bg: #0b0b0c; --surface: #141416; --elevated: #1c1c1f; --fg: #f3f1ec;
      --muted: #8e8d88; --subtle: #6a6965; --accent: #e8e2d6; --accent-fg: #0b0b0c;
      --border: #2a2a2e; --ok: #8fad90; --warn: #c4a574; --danger: #c47a72;
      --display: "Newsreader", ui-serif, Georgia, serif;
      --sans: "IBM Plex Sans", ui-sans-serif, system-ui, sans-serif;
    }
    * { box-sizing: border-box; }
    html, body { margin: 0; background: var(--bg); color: var(--fg); font-family: var(--sans); -webkit-font-smoothing: antialiased; }
    body { min-height: 100dvh; }
    a { color: inherit; text-decoration: none; }
    header { border-bottom: 1px solid var(--border); }
    .wrap { max-width: 42rem; margin: 0 auto; padding: 0 1rem; }
    header .wrap { height: 4rem; display: flex; align-items: center; justify-content: space-between; }
    .word { font-family: var(--display); font-style: italic; font-size: 1.5rem; }
    nav { display: flex; gap: .25rem; }
    nav a { height: 2.5rem; display: inline-flex; align-items: center; padding: 0 .75rem; border-radius: 12px; color: var(--muted); font-size: .875rem; }
    nav a.on { background: var(--elevated); color: var(--fg); }
    main { padding: 2.5rem 0 4rem; }
    h1 { font-family: var(--display); font-style: italic; font-weight: 500; font-size: clamp(2rem, 6vw, 3rem); letter-spacing: -0.03em; margin: .5rem 0 0; }
    .kicker { font-size: .75rem; letter-spacing: .18em; text-transform: uppercase; color: var(--subtle); }
    .lede { color: var(--muted); max-width: 28rem; line-height: 1.55; font-size: .9rem; }
    .card { background: var(--surface); border: 1px solid var(--border); border-radius: 24px; padding: 1rem; }
    input, button { font: inherit; }
    input { width: 100%; height: 3rem; border-radius: 16px; border: 1px solid var(--border); background: var(--elevated); color: var(--fg); padding: 0 1rem; outline: none; }
    input:focus { border-color: color-mix(in oklab, var(--accent) 50%, var(--border)); }
    button { cursor: pointer; }
    .row { display: flex; gap: .5rem; flex-wrap: wrap; margin-top: .75rem; }
    .btn { height: 3rem; border: 0; border-radius: 16px; padding: 0 1.1rem; background: var(--accent); color: var(--accent-fg); font-weight: 500; }
    .btn[disabled] { opacity: .4; }
    .ghost { background: var(--elevated); color: var(--fg); border: 1px solid var(--border); }
    .err { color: var(--danger); background: color-mix(in oklab, var(--danger) 12%, transparent); border: 1px solid color-mix(in oklab, var(--danger) 30%, transparent); border-radius: 16px; padding: .85rem 1rem; font-size: .9rem; }
    .item { display: flex; justify-content: space-between; gap: .75rem; align-items: center; padding: .8rem 0; border-top: 1px solid var(--border); font-size: .9rem; }
    .muted { color: var(--muted); font-size: .8rem; }
    .chip { height: 2rem; border: 0; border-radius: 999px; padding: 0 .75rem; background: var(--elevated); color: var(--muted); font-size: .75rem; }
    .chip.on { background: var(--accent); color: var(--accent-fg); }
    .steps { display: grid; gap: .75rem; }
    .step { background: var(--surface); border: 1px solid var(--border); border-radius: 24px; padding: 1.1rem 1.2rem; }
    .step h2 { margin: 0; font-size: 1rem; font-weight: 500; }
    code { font-family: ui-monospace, SFMono-Regular, monospace; font-size: .75rem; word-break: break-all; }
    @media (min-width: 640px) { .split { display: flex; } .split input { flex: 1; } }
  </style>
</head>
<body>
  <header><div class="wrap">
    <a class="word" href="/">Get It</a>
    <nav>
      <a href="/shortcut" class="${view === "shortcut" ? "on" : ""}">Shortcut</a>
      <a href="/settings" class="${view === "settings" ? "on" : ""}">Settings</a>
    </nav>
  </div></header>
  <main class="wrap" id="app" data-view="${view}" data-origin="${origin}"></main>
  <script>
    const origin = document.getElementById("app").dataset.origin;
    const view = document.getElementById("app").dataset.view;
    const store = {
      get token() { return localStorage.getItem("get-it-token") || ""; },
      set token(v) { localStorage.setItem("get-it-token", v.trim()); },
    };
    const app = document.getElementById("app");

    function h(html) { app.innerHTML = html; }

    if (view === "settings") {
      h(\`
        <p class="kicker">Private worker</p>
        <h1>Your edge, your key.</h1>
        <p class="lede">This Worker is locked with ACCESS_TOKEN. Save it on this device so the page can call the API.</p>
        <form class="card" id="sform" style="margin-top:1.5rem">
          <label class="muted" for="token">Access token</label>
          <input id="token" type="password" autocomplete="off" value="\${store.token.replace(/"/g, "")}" style="margin-top:.4rem" />
          <div class="row"><button class="btn" type="submit">Save on this device</button></div>
          <p class="muted" style="margin-top:.8rem">Origin: \${origin}</p>
        </form>\`);
      document.getElementById("sform").onsubmit = (e) => {
        e.preventDefault();
        store.token = document.getElementById("token").value;
        alert("Saved.");
      };
    } else if (view === "shortcut") {
      const token = store.token;
      const grab = origin + "/api/grab" + (token ? ("?access_token=" + encodeURIComponent(token)) : "?access_token=YOUR_TOKEN");
      h(\`
        <p class="kicker">iOS</p>
        <h1>Share, save, done.</h1>
        <p class="lede">The Get Contents URL must be this exact address — no url= and no pill in the link. The shared link goes in a header.</p>
        <div class="steps" style="margin-top:1.5rem">
          <div class="step"><h2>1. Receive</h2><p class="muted">Show in Share Sheet. Turn on URLs, Text, and Safari Web Pages. Turn Apps off.</p></div>
          <div class="step"><h2>2. Get Contents of URL</h2><p class="muted">Replace the whole URL with this. Type it. Do not insert Shortcut Input here.</p><p><code>\${grab}</code></p></div>
          <div class="step"><h2>3. Header</h2><p class="muted">Show More → Headers → add <code>X-Grab-Url</code>. Value is Shortcut Input (blue pill).</p></div>
          <div class="step"><h2>4. Save File</h2><p class="muted">Save File to Recents, or Save to Photo Album.</p></div>
        </div>\`);
    } else {
      const q = new URLSearchParams(location.search).get("url") || "";
      h(\`
        <p class="kicker">Personal grabber</p>
        <h1>Save it as it is.</h1>
        <p class="lede">Paste a public link. Get It pulls the original file at source quality.</p>
        <form class="card" id="gform" style="margin-top:1.5rem">
          <div class="split" style="gap:.5rem">
            <input id="url" inputmode="url" autocapitalize="off" autocomplete="off" placeholder="https://" value="\${q.replace(/"/g, "")}" />
            <button class="btn" id="go">Grab</button>
          </div>
          <p class="muted" id="status" style="margin:.75rem 0 0"></p>
          <div id="out"></div>
        </form>\`);
      const form = document.getElementById("gform");
      const status = document.getElementById("status");
      const out = document.getElementById("out");
      async function run(url) {
        if (!store.token) { status.innerHTML = 'Add your access token in <a href="/settings">Settings</a>.'; return; }
        status.textContent = "Reading…";
        out.innerHTML = "";
        try {
          const res = await fetch("/api/extract", {
            method: "POST",
            headers: { "content-type": "application/json", "authorization": "Bearer " + store.token },
            body: JSON.stringify({ url }),
          });
          const data = await res.json();
          if (!res.ok || !data.ok) { status.innerHTML = '<div class="err">' + (data.message || "Failed") + "</div>"; return; }
          status.textContent = "";
          const r = data.result;
          const items = r.items || [];
          out.innerHTML = "<h2 style=\\"font-size:1.25rem;font-family:var(--display);font-style:italic;margin:1rem 0 .25rem\\">" + escapeHtml(r.title || "") + "</h2>" +
            "<p class=\\"muted\\">" + escapeHtml(r.source || "") + (r.author ? " · " + escapeHtml(r.author) : "") + "</p>" +
            items.map((it) => {
              const href = "/api/download?src=" + encodeURIComponent(it.url) + "&filename=" + encodeURIComponent(it.filename) + "&access_token=" + encodeURIComponent(store.token);
              return "<div class=\\"item\\"><div><div>" + escapeHtml(it.quality) + "</div><div class=\\"muted\\">" + escapeHtml(it.ext.toUpperCase()) + (it.hasVideo && !it.hasAudio ? " · video only" : "") + "</div></div><a class=\\"btn ghost\\" style=\\"height:2.25rem;display:inline-flex;align-items:center\\" href=\\"" + href + "\\">Save</a></div>";
            }).join("");
        } catch (err) {
          status.innerHTML = '<div class="err">' + escapeHtml(err.message || "Failed") + "</div>";
        }
      }
      form.onsubmit = (e) => { e.preventDefault(); run(document.getElementById("url").value.trim()); };
      if (q) run(q);
    }

    function escapeHtml(s) {
      const map = {"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"};
      return String(s).replace(/[&<>"']/g, (c) => map[c]);
    }

    </script>
</body>
</html>`;
}
