/**
 * Get It — status front door.
 *
 * The downloader itself does not live here and cannot: it needs yt-dlp,
 * gallery-dl and ffmpeg, none of which run on a Worker. It runs on your own
 * box and is reached over a Cloudflare Tunnel.
 *
 * The Shortcut talks to that box directly rather than through this Worker.
 * Proxying media through here would double the bandwidth and add a hop that
 * can fail, for no gain. So this keeps the workers.dev address useful for
 * the one thing a Worker is genuinely better at than a box on a home
 * connection: being up when the box is not, and saying so.
 */

export interface Env {
  /** Public hostname of the tunnel, e.g. https://get-it.example.com */
  BOX_URL?: string;
}

/** Pages the old scanner UI served. Kept only to explain where they went. */
const RETIRED_PAGES = new Set(["/scan", "/shortcut", "/settings"]);

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const box = (env.BOX_URL || "").replace(/\/+$/, "");

    if (url.pathname === "/health") {
      const box_status = await probe(box);
      return json({ ok: true, role: "status-page", box: box || null, box_status });
    }

    // The old UI lived at these. They are bookmarked, so they get the status
    // page and an explanation rather than a bare JSON 404 on a phone.
    if (url.pathname === "/" || RETIRED_PAGES.has(url.pathname)) {
      const moved = RETIRED_PAGES.has(url.pathname) ? url.pathname : "";
      return new Response(await statusPage(box, moved), {
        headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
      });
    }

    // Anything that looks like the old API is a stale Shortcut still pointed
    // here. Say so explicitly rather than 404ing, because the symptom on the
    // phone would otherwise be a saved file containing an error page.
    if (url.pathname.startsWith("/api/") || url.pathname === "/shortcut.js" || url.pathname === "/bookmarklet.js") {
      return json(
        {
          ok: false,
          error: "This Worker no longer does extraction.",
          hint: box
            ? `Point the Shortcut at ${box}/api/resolve instead.`
            : "Set BOX_URL on this Worker to your tunnel hostname, then point the Shortcut there.",
        },
        410,
      );
    }

    return json({ ok: false, error: `No route for ${url.pathname}` }, 404);
  },
};

async function probe(box: string): Promise<{ up: boolean; detail: string }> {
  if (!box) return { up: false, detail: "BOX_URL is not set on this Worker." };
  try {
    const response = await fetch(`${box}/health`, {
      signal: AbortSignal.timeout(5000),
      headers: { "user-agent": "get-it-status" },
    });
    if (!response.ok) return { up: false, detail: `Box answered HTTP ${response.status}.` };
    const body = (await response.json()) as { tools?: Record<string, unknown> };
    const tools = body.tools ?? {};
    const missing = Object.entries(tools)
      .filter(([, value]) => !value)
      .map(([name]) => name);
    return {
      up: true,
      detail: missing.length ? `Up, but missing: ${missing.join(", ")}.` : "Up, all tools present.",
    };
  } catch (err) {
    return { up: false, detail: err instanceof Error ? err.message : "Unreachable." };
  }
}

async function statusPage(box: string, movedFrom = ""): Promise<string> {
  const status = await probe(box);
  const light = status.up ? "#12855b" : "#c02626";
  const label = status.up ? "Box is up" : "Box is not reachable";
  const moved = movedFrom
    ? `<div class=card><b>${escapeHtml(movedFrom)} is gone.</b>
       <div class=mut style="margin-top:6px">That was part of the page scanner, which
       has been replaced. Settings, the sign-in and the Shortcut recipe now live on
       your box, because that is where your token and the downloader are.</div></div>`
    : "";
  const link = box
    ? `<p><a href="${escapeHtml(box)}/">Open the setup page on the box &rarr;</a><br>
       <span class=mut>You will need to add <code>?t=YOUR_TOKEN</code>.</span></p>`
    : `<p class=mut>Set <code>BOX_URL</code> in <code>wrangler.toml</code> to your tunnel
       hostname and redeploy.</p>`;

  return `<!doctype html><html><head><meta charset=utf-8>
<meta name=viewport content="width=device-width,initial-scale=1"><title>Get It</title>
<style>
:root{color-scheme:light dark;--bg:#fff;--fg:#111;--mut:#666;--card:#f6f6f8;--line:#d8d8dd}
@media(prefers-color-scheme:dark){:root{--bg:#0d0d10;--fg:#f2f2f4;--mut:#9a9aa4;--card:#17171c;--line:#2a2a31}}
body{margin:0;padding:24px 16px;background:var(--bg);color:var(--fg);max-width:34rem;margin-inline:auto;
font:16px/1.55 -apple-system,BlinkMacSystemFont,system-ui,sans-serif}
h1{font-size:1.4rem;margin:0 0 12px}.mut{color:var(--mut);font-size:.9rem}
.card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:14px;margin:14px 0}
code{background:var(--card);padding:2px 6px;border-radius:5px;font-size:.86em;word-break:break-all}
.dot{display:inline-block;width:9px;height:9px;border-radius:50%;background:${light};margin-right:7px}
a{color:#0a6cff}
</style></head><body>
<h1>Get It</h1>
${moved}
<div class=card><b><span class=dot></span>${label}</b>
<div class=mut style="margin-top:6px">${escapeHtml(status.detail)}</div></div>
<p class=mut>Downloading happens on your own box, because it needs yt-dlp and
ffmpeg. This page only reports whether that box is answering.</p>
${link}
</body></html>`;
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body, null, 1), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}
