import { extract, pickGrab, ExtractError } from "./extract/index";
import { assertPublicUrl, firstPublicHttpUrl, grabUrlFromSearch, harvestHttpUrls, isPlaceholderUrl, placeholderGrabMessage, UA } from "./extract/http";
import { pageHtml } from "./ui";

export interface Env {
  ACCESS_TOKEN?: string;
}

const HOP = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailers",
  "transfer-encoding",
  "upgrade",
  "host",
  "cookie",
  "authorization",
]);

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") return cors(new Response(null, { status: 204 }));

    if (url.pathname === "/health") {
      return json({ ok: true, auth: Boolean(env.ACCESS_TOKEN) });
    }

    if (request.method === "GET" && (url.pathname === "/" || url.pathname === "/shortcut" || url.pathname === "/settings")) {
      return html(pageHtml(url.origin, url.pathname));
    }

    if (url.pathname.startsWith("/api/")) {
      const allowed = authorize(request, url, env);
      if (!allowed) {
        return json({ error: "unauthorized", message: "Missing or invalid access token." }, 401);
      }
    }

    try {
      if (url.pathname === "/api/extract" && request.method === "POST") {
        const body = (await request.json()) as { url?: string; prefer?: "auto" | "video" | "audio" | "image" };
        const result = await extract(String(body.url ?? ""), { prefer: body.prefer });
        return json({ ok: true, result });
      }

      if (url.pathname === "/api/extract" && request.method === "GET") {
        const result = await extract(readTarget(url, "") || url.searchParams.get("url") || "");
        return json({ ok: true, result });
      }

      if (url.pathname === "/api/download" && request.method === "GET") {
        const src = url.searchParams.get("src") ?? "";
        const filename = url.searchParams.get("filename") ?? "download";
        return proxyDownload(src, filename, request);
      }

      if ((url.pathname === "/api/grab" || url.pathname.startsWith("/api/grab/")) && (request.method === "GET" || request.method === "POST")) {
        const target = await readGrabTarget(request, url);
        const prefer = (url.searchParams.get("prefer") as "auto" | "video" | "audio" | "image") || "auto";
        const result = await extract(target, { prefer });
        const item = pickGrab(result, prefer);
        return proxyDownload(item.url, item.filename, request);
      }

      return json({ error: "not_found" }, 404);
    } catch (err) {
      if (err instanceof ExtractError) {
        const status = err.code === "invalid_url" ? 400 : err.code === "not_found" ? 404 : 422;
        return json({ ok: false, code: err.code, message: err.message }, status);
      }
      const message = err instanceof Error ? err.message : "failed";
      const status = message === "blocked" || message === "invalid_url" ? 400 : 500;
      return json({ ok: false, code: "failed", message }, status);
    }
  },
};

function readTarget(url: URL, fallback: string) {
  const fromQuery = grabUrlFromSearch(url.search);
  if (fromQuery && !isPlaceholderUrl(fromQuery)) return fromQuery;
  const sp = (url.searchParams.get("url") || url.searchParams.get("text") || fallback).trim();
  if (sp && !isPlaceholderUrl(sp)) return sp;
  return "";
}

async function readGrabTarget(request: Request, url: URL): Promise<string> {
  const skip = url.hostname;
  const candidates: string[] = [];

  for (const key of ["x-grab-url", "x-url", "url", "x-original-url", "x-shortcut-input"]) {
    const v = request.headers.get(key);
    if (v) candidates.push(v);
  }

  if (url.pathname.startsWith("/api/grab/")) {
    try {
      candidates.push(decodeURIComponent(url.pathname.slice("/api/grab/".length)));
    } catch {
      candidates.push(url.pathname.slice("/api/grab/".length));
    }
  }

  const fromQuery = readTarget(url, "");
  if (fromQuery) candidates.push(fromQuery);

  for (const found of harvestHttpUrls(`${url.search} ${url.href}`, skip)) {
    candidates.push(found);
  }

  if (request.method === "POST") {
    const ct = request.headers.get("content-type") || "";
    try {
      if (/json/i.test(ct)) {
        const body = (await request.json()) as { url?: string; text?: string };
        candidates.push(String(body.url || body.text || ""));
      } else if (/form/i.test(ct)) {
        const form = await request.formData();
        candidates.push(String(form.get("url") || form.get("text") || form.get("input") || ""));
      } else {
        const text = (await request.text()).trim();
        candidates.push(text);
        if (text.startsWith("{")) {
          const body = JSON.parse(text) as { url?: string; text?: string };
          candidates.push(String(body.url || body.text || ""));
        }
      }
    } catch {
      /* ignore body parse */
    }
  }

  for (const raw of candidates) {
    if (!raw || isPlaceholderUrl(raw)) continue;
    const picked = firstPublicHttpUrl(raw, skip);
    if (!picked) continue;
    try {
      assertPublicUrl(picked);
      return picked;
    } catch {
      /* try next */
    }
  }

  const raw = url.searchParams.get("url") || candidates.find(Boolean) || "";
  if (isPlaceholderUrl(raw) || raw.includes("[URL]") || raw.includes("[Shortcut Input]")) {
    throw new ExtractError("invalid_url", placeholderGrabMessage());
  }
  throw new ExtractError("invalid_url", "Paste a full http(s) link.");
}

function authorize(request: Request, url: URL, env: Env) {
  const expected = env.ACCESS_TOKEN;
  if (!expected) return false;
  const header = request.headers.get("authorization") ?? "";
  const bearer = header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
  const query = url.searchParams.get("access_token") || url.searchParams.get("token") || "";
  const cookie = cookieValue(request.headers.get("cookie") ?? "", "get_it");
  return [bearer, query, cookie].some((t) => t && t === expected);
}

function cookieValue(cookie: string, name: string) {
  const part = cookie.split(";").map((p) => p.trim()).find((p) => p.startsWith(name + "="));
  return part ? decodeURIComponent(part.slice(name.length + 1)) : "";
}

function json(data: unknown, status = 200) {
  return cors(
    new Response(JSON.stringify(data), {
      status,
      headers: { "content-type": "application/json; charset=utf-8" },
    }),
  );
}

function html(body: string) {
  return new Response(body, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });
}

function cors(res: Response) {
  const headers = new Headers(res.headers);
  headers.set("access-control-allow-origin", "*");
  headers.set("access-control-allow-headers", "authorization, content-type");
  headers.set("access-control-allow-methods", "GET,POST,OPTIONS");
  return new Response(res.body, { status: res.status, headers });
}

function safeFilename(name: string) {
  return (name.replace(/[/\\?%*:|"<>]/g, "-").replace(/\s+/g, " ").trim() || "download").slice(0, 180);
}

function upstreamHeaders(target: URL, request: Request) {
  const headers = new Headers();
  const range = request.headers.get("range");
  if (range) headers.set("range", range);
  headers.set("user-agent", UA.desktop);
  headers.set("accept", "*/*");
  headers.set("accept-language", "en-US,en;q=0.9");
  const host = target.hostname;
  if (/youtube|googlevideo|ytimg/.test(host)) {
    headers.set("referer", "https://www.youtube.com/");
    headers.set("origin", "https://www.youtube.com");
  } else if (/instagram|cdninstagram/.test(host)) {
    headers.set("referer", "https://www.instagram.com/");
  } else if (/facebook|fbcdn/.test(host)) {
    headers.set("referer", "https://www.facebook.com/");
  }
  return headers;
}

async function proxyDownload(src: string, filename: string, request: Request) {
  const target = assertPublicUrl(src);
  const upstream = await fetch(target.toString(), { headers: upstreamHeaders(target, request), redirect: "follow" });
  const ct = (upstream.headers.get("content-type") || "").toLowerCase();
  if (ct.includes("text/html")) {
    throw new ExtractError("no_media", "That link returned a web page, not the original file.");
  }
  const out = new Headers();
  upstream.headers.forEach((value, key) => {
    if (HOP.has(key.toLowerCase())) return;
    if (key.toLowerCase() === "content-disposition") return;
    out.set(key, value);
  });
  const name = safeFilename(filename);
  out.set(
    "content-disposition",
    `attachment; filename="${name.replace(/"/g, "")}"; filename*=UTF-8''${encodeURIComponent(name)}`,
  );
  if (!out.has("content-type")) out.set("content-type", "application/octet-stream");
  out.set("access-control-allow-origin", "*");
  out.set("x-content-type-options", "nosniff");
  return new Response(upstream.body, { status: upstream.status, headers: out });
}
