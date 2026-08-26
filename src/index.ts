import { extract, pickGrab, scanHtml } from "./extract/index";
import {
  assertPublicUrl,
  firstPublicHttpUrl,
  grabUrlFromSearch,
  harvestHttpUrls,
  isPlaceholderUrl,
  placeholderGrabMessage,
  UA,
} from "./extract/http";
import { ExtractError, baseMime, sniffMime, type Prefer } from "./shared/media";
import { bookmarkletSource, shortcutSource } from "./bookmarklet-source";
import { pageHtml } from "./ui";

export interface Env {
  ACCESS_TOKEN?: string;
}

/** Headers that describe the hop, not the payload. */
const HOP = new Set([
  "connection", "keep-alive", "proxy-authenticate", "proxy-authorization", "te",
  "trailers", "transfer-encoding", "upgrade", "host", "cookie", "set-cookie",
  "authorization", "content-encoding", "content-security-policy",
]);

const PUBLIC_PATHS = new Set(["/", "/scan", "/shortcut", "/settings", "/health"]);

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") return cors(new Response(null, { status: 204 }));

    try {
      if (url.pathname === "/health") {
        return json({ ok: true, auth: Boolean(env.ACCESS_TOKEN), version: 2 });
      }

      if ((url.pathname === "/bookmarklet.js" || url.pathname === "/shortcut.js") && request.method === "GET") {
        return new Response(url.pathname === "/shortcut.js" ? shortcutSource : bookmarkletSource, {
          headers: {
            "content-type": "text/javascript; charset=utf-8",
            "cache-control": "public, max-age=300",
            "access-control-allow-origin": "*",
          },
        });
      }

      if (request.method === "GET" && PUBLIC_PATHS.has(url.pathname)) {
        return html(pageHtml(url.origin, url.pathname));
      }

      if (url.pathname.startsWith("/api/") && !authorize(request, url, env)) {
        return json(
          {
            ok: false,
            code: "unauthorized",
            message: env.ACCESS_TOKEN
              ? "Wrong access token."
              : "ACCESS_TOKEN is not set on this Worker, so every /api route is locked. Add it as a GitHub secret and re-run Deploy.",
          },
          401,
        );
      }

      if (url.pathname === "/api/extract") {
        const target = request.method === "POST" ? await readTargetFromBody(request, url) : readTarget(url);
        const prefer = preferFrom(url);
        const result = await extract(target, { prefer });
        return json({ ok: true, result });
      }

      if (url.pathname === "/api/scan-html" && request.method === "POST") {
        // For pages behind your login: view source, copy, paste. The HTML is
        // yours, so this sees exactly what your browser saw.
        const body = (await request.json()) as { html?: string; url?: string };
        const source = String(body.html ?? "");
        if (source.length < 20) throw new ExtractError("invalid_url", "Paste the page HTML into the box first.");
        if (source.length > 8_000_000) throw new ExtractError("failed", "That page is over 8 MB of HTML. Use the bookmarklet instead.");
        let base = "https://example.invalid/";
        if (body.url) {
          try {
            base = assertPublicUrl(String(body.url)).toString();
          } catch {
            throw new ExtractError("invalid_url", "That page URL is not a public http(s) address.");
          }
        }
        const { items, meta } = scanHtml(source, base);
        if (!items.length) throw new ExtractError("no_media", "No media references in that HTML.");
        return json({
          ok: true,
          result: {
            source: "pasted-html",
            sourceUrl: base,
            title: meta["og:title"] || meta["__title"] || "Pasted page",
            items,
          },
        });
      }

      if (url.pathname === "/api/download" && request.method === "GET") {
        // Accept the source in a header as well as the query string. Putting a
        // URL inside a URL is a bad shape for callers: iOS Shortcuts cannot
        // build one without hand-rolled percent-encoding, and its own URL
        // parser then chokes on the nested scheme. A header has neither
        // problem, and it drops three actions from the shortcut.
        const src = request.headers.get("x-src") || url.searchParams.get("src") || "";
        return await proxyDownload(
          src,
          request.headers.get("x-filename") || url.searchParams.get("filename") || filenameFromUrl(src),
          request,
          url.searchParams.get("referer") ?? undefined,
        );
      }

      if ((url.pathname === "/api/grab" || url.pathname.startsWith("/api/grab/")) && (request.method === "GET" || request.method === "POST")) {
        const target = await readGrabTarget(request, url);
        const prefer = preferFrom(url);
        const result = await extract(target, { prefer });
        const item = pickGrab(result, prefer);
        if (item.note) {
          throw new ExtractError("no_media", item.note, "Nothing here is a single downloadable file.");
        }
        return await proxyDownload(item.url, item.filename, request, item.referer ?? result.sourceUrl);
      }

      return json({ ok: false, code: "not_found", message: `No route for ${url.pathname}` }, 404);
    } catch (err) {
      return errorResponse(err);
    }
  },
};

/* ------------------------------------------------------------------ */
/* Input                                                               */
/* ------------------------------------------------------------------ */

function preferFrom(url: URL): Prefer {
  const v = (url.searchParams.get("prefer") || "auto").toLowerCase();
  return v === "video" || v === "audio" || v === "image" ? v : "auto";
}

function readTarget(url: URL): string {
  const fromQuery = grabUrlFromSearch(url.search);
  if (fromQuery && !isPlaceholderUrl(fromQuery)) return fromQuery;
  const sp = (url.searchParams.get("url") || url.searchParams.get("text") || "").trim();
  return sp && !isPlaceholderUrl(sp) ? sp : "";
}

async function readTargetFromBody(request: Request, url: URL): Promise<string> {
  const ct = request.headers.get("content-type") || "";
  try {
    if (/json/i.test(ct)) {
      const body = (await request.json()) as { url?: string; text?: string };
      const v = String(body.url ?? body.text ?? "").trim();
      if (v) return v;
    } else if (/form/i.test(ct)) {
      const form = await request.formData();
      const v = String(form.get("url") ?? form.get("text") ?? "").trim();
      if (v) return v;
    } else {
      const text = (await request.text()).trim();
      if (text.startsWith("{")) {
        const body = JSON.parse(text) as { url?: string };
        if (body.url) return String(body.url);
      }
      if (text) return text;
    }
  } catch {
    /* fall through to the query string */
  }
  return readTarget(url);
}

/**
 * iOS Shortcuts can deliver the shared link a dozen different ways depending on
 * how the shortcut was assembled. Accept all of them, and when none carries a
 * usable link, say exactly which mistake was made.
 */
async function readGrabTarget(request: Request, url: URL): Promise<string> {
  const skip = url.hostname;
  const candidates: string[] = [];

  for (const key of ["x-grab-url", "x-url", "x-original-url", "x-shortcut-input"]) {
    const v = request.headers.get(key);
    if (v) candidates.push(v);
  }

  if (url.pathname.startsWith("/api/grab/")) {
    const tail = url.pathname.slice("/api/grab/".length);
    try {
      candidates.push(decodeURIComponent(tail));
    } catch {
      candidates.push(tail);
    }
  }

  const fromQuery = readTarget(url);
  if (fromQuery) candidates.push(fromQuery);

  if (request.method === "POST") {
    candidates.push(await readTargetFromBody(request, url));
  }

  candidates.push(...harvestHttpUrls(url.search, skip));

  for (const raw of candidates) {
    if (!raw || isPlaceholderUrl(raw)) continue;
    const picked = firstPublicHttpUrl(raw, skip);
    if (!picked) continue;
    try {
      assertPublicUrl(picked);
      return picked;
    } catch {
      /* try the next candidate */
    }
  }

  // Diagnose from the raw inputs too: readTarget() drops placeholders on the
  // floor, so by this point the evidence of the mistake is gone from candidates.
  const rawInputs = [
    url.searchParams.get("url") ?? "",
    url.searchParams.get("text") ?? "",
    request.headers.get("x-grab-url") ?? "",
    ...candidates,
  ];
  const looksLikePlaceholder = rawInputs.some((c) => c && (isPlaceholderUrl(c) || /\[(URL|Shortcut Input)\]/i.test(c)));
  throw new ExtractError(
    "invalid_url",
    looksLikePlaceholder ? placeholderGrabMessage() : "No link came through. Share a page into Get It, or add ?url= with a full https link.",
  );
}

/* ------------------------------------------------------------------ */
/* Auth                                                                */
/* ------------------------------------------------------------------ */

/** Length-independent, value-constant comparison. */
function tokenMatches(a: string, b: string): boolean {
  if (!a || !b) return false;
  const enc = new TextEncoder();
  const x = enc.encode(a);
  const y = enc.encode(b);
  let diff = x.length ^ y.length;
  const n = Math.max(x.length, y.length);
  for (let i = 0; i < n; i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

function authorize(request: Request, url: URL, env: Env): boolean {
  const expected = env.ACCESS_TOKEN;
  if (!expected) return false;
  const header = request.headers.get("authorization") ?? "";
  const bearer = /^bearer /i.test(header) ? header.slice(7).trim() : "";
  const query = url.searchParams.get("access_token") || url.searchParams.get("token") || "";
  const cookie = cookieValue(request.headers.get("cookie") ?? "", "get_it");
  return [bearer, query, cookie].some((t) => tokenMatches(t, expected));
}

function cookieValue(cookie: string, name: string): string {
  const part = cookie.split(";").map((p) => p.trim()).find((p) => p.startsWith(`${name}=`));
  return part ? decodeURIComponent(part.slice(name.length + 1)) : "";
}

/* ------------------------------------------------------------------ */
/* Download proxy                                                      */
/* ------------------------------------------------------------------ */

/**
 * Derive a filename from the media URL itself.
 *
 * Callers that only have a URL — notably the iOS shortcut, which passes just
 * `src` — would otherwise save every single file as literally "download".
 */
export function filenameFromUrl(src: string): string {
  try {
    const last = decodeURIComponent(new URL(src).pathname.split("/").filter(Boolean).pop() ?? "");
    if (last && /\.[a-z0-9]{2,5}$/i.test(last)) return last;
    if (last) return `${last}.bin`;
  } catch {
    /* fall through */
  }
  return "download";
}

function safeFilename(name: string): string {
  return (
    name
      .replace(/[/\\?%*:|"<>\x00-\x1f]/g, "-")
      .replace(/\s+/g, " ")
      .trim() || "download"
  ).slice(0, 180);
}

function upstreamHeaders(target: URL, request: Request, referer?: string): Headers {
  const headers = new Headers();
  const range = request.headers.get("range");
  if (range) headers.set("range", range);
  headers.set("user-agent", UA.desktop);
  headers.set("accept", "*/*");
  headers.set("accept-language", "en-US,en;q=0.9");
  const host = target.hostname;
  // Hotlink protection keys off Referer; send the page the file belongs to.
  if (referer) {
    try {
      const r = new URL(referer);
      headers.set("referer", r.toString());
      headers.set("origin", r.origin);
    } catch {
      /* ignore a malformed referer */
    }
  } else if (/youtube|googlevideo|ytimg/.test(host)) {
    headers.set("referer", "https://www.youtube.com/");
  } else if (/instagram|cdninstagram/.test(host)) {
    headers.set("referer", "https://www.instagram.com/");
  } else if (/facebook|fbcdn/.test(host)) {
    headers.set("referer", "https://www.facebook.com/");
  } else if (/twimg/.test(host)) {
    headers.set("referer", "https://x.com/");
  }
  return headers;
}

async function proxyDownload(src: string, filename: string, request: Request, referer?: string): Promise<Response> {
  if (!src) throw new ExtractError("invalid_url", "No src to download.");

  if (src.startsWith("data:")) {
    // The in-page scanner can hand back inline SVG and canvas exports.
    const m = src.match(/^data:([^;,]+)(;base64)?,(.*)$/s);
    if (!m) throw new ExtractError("invalid_url", "Malformed data URL.");
    const bytes = m[2] ? Uint8Array.from(atob(m[3]!), (c) => c.charCodeAt(0)) : new TextEncoder().encode(decodeURIComponent(m[3]!));
    return attach(new Response(bytes), m[1]!, filename, 200);
  }

  let target: URL;
  try {
    target = assertPublicUrl(src);
  } catch (err) {
    // assertPublicUrl throws bare Errors; without this they surface as a 500.
    const why = err instanceof Error ? err.message : "";
    throw why === "blocked"
      ? new ExtractError("blocked", "That address is not a public web host.")
      : new ExtractError("invalid_url", "That is not a downloadable http(s) URL.");
  }

  let upstream: Response;
  try {
    upstream = await fetch(target.toString(), {
      headers: upstreamHeaders(target, request, referer),
      redirect: "follow",
    });
  } catch (err) {
    throw new ExtractError("upstream", `Could not reach ${target.hostname}: ${err instanceof Error ? err.message : "network error"}`);
  }

  // THE bug in the previous build: a 403 body was attached and saved as a file,
  // so the shortcut "worked" and produced an unplayable few hundred bytes.
  if (!upstream.ok && upstream.status !== 206) {
    throw new ExtractError(
      "upstream",
      `${target.hostname} refused the download with HTTP ${upstream.status}.`,
      upstream.status === 403
        ? "That file's URL is bound to the session or IP that requested it, so this server cannot fetch it. Use the bookmarklet in the browser where you are logged in."
        : undefined,
    );
  }

  const declared = baseMime(upstream.headers.get("content-type"));

  // Sniff the leading bytes without a second round trip, then re-emit them.
  let head = new Uint8Array(0);
  let body: ReadableStream<Uint8Array> | null = upstream.body;
  if (body) {
    const reader = body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (total < 2048) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      total += value.length;
    }
    head = new Uint8Array(total);
    let off = 0;
    for (const c of chunks) {
      head.set(c, off);
      off += c.length;
    }
    body = new ReadableStream<Uint8Array>({
      start(controller) {
        if (head.length) controller.enqueue(head);
      },
      async pull(controller) {
        const { done, value } = await reader.read();
        if (done) controller.close();
        else controller.enqueue(value);
      },
      cancel(reason) {
        void reader.cancel(reason);
      },
    });
  }

  const sniffed = sniffMime(head);
  const effective = sniffed ?? declared;
  if (/^(text\/html|application\/(json|xml))/i.test(effective)) {
    const preview = new TextDecoder().decode(head.slice(0, 200)).replace(/\s+/g, " ").trim();
    throw new ExtractError(
      "no_media",
      "That URL returned a web page, not a media file.",
      preview ? `Server sent: ${preview.slice(0, 140)}` : undefined,
    );
  }
  if (head.length && head.length < 64 && !sniffed) {
    throw new ExtractError("no_media", `Upstream returned only ${head.length} bytes — that is not a media file.`);
  }

  const out = new Headers();
  upstream.headers.forEach((value, key) => {
    const k = key.toLowerCase();
    if (HOP.has(k) || k === "content-disposition") return;
    out.set(key, value);
  });
  return attach(new Response(body, { status: upstream.status, headers: out }), effective, filename, upstream.status);
}

function attach(res: Response, mime: string, filename: string, status: number): Response {
  const out = new Headers(res.headers);
  const name = safeFilename(filename);
  out.set("content-type", mime || "application/octet-stream");
  out.set("content-disposition", `attachment; filename="${name.replace(/"/g, "")}"; filename*=UTF-8''${encodeURIComponent(name)}`);
  out.set("access-control-allow-origin", "*");
  out.set("x-content-type-options", "nosniff");
  return new Response(res.body, { status, headers: out });
}

/* ------------------------------------------------------------------ */
/* Responses                                                           */
/* ------------------------------------------------------------------ */

function errorResponse(err: unknown): Response {
  if (err instanceof ExtractError) {
    const status =
      err.code === "invalid_url" ? 400
      : err.code === "blocked" ? 403
      : err.code === "not_found" ? 404
      : err.code === "private" ? 451
      : err.code === "upstream" ? 502
      : 422;
    return json({ ok: false, code: err.code, message: err.message, hint: err.hint }, status);
  }
  const message = err instanceof Error ? err.message : "Something failed.";
  return json({ ok: false, code: "failed", message }, 500);
}

function json(data: unknown, status = 200): Response {
  return cors(
    new Response(JSON.stringify(data), {
      status,
      headers: { "content-type": "application/json; charset=utf-8" },
    }),
  );
}

function html(body: string): Response {
  return new Response(body, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
    },
  });
}

function cors(res: Response): Response {
  const headers = new Headers(res.headers);
  headers.set("access-control-allow-origin", "*");
  headers.set("access-control-allow-headers", "authorization, content-type, x-grab-url");
  headers.set("access-control-allow-methods", "GET,POST,OPTIONS");
  return new Response(res.body, { status: res.status, headers });
}
