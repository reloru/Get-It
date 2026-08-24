import { extract, pickGrab, ExtractError } from "./extract/index";
import { assertPublicUrl } from "./extract/http";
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
        const result = await extract(url.searchParams.get("url") ?? "");
        return json({ ok: true, result });
      }

      if (url.pathname === "/api/download" && request.method === "GET") {
        const src = url.searchParams.get("src") ?? "";
        const filename = url.searchParams.get("filename") ?? "download";
        return proxyDownload(src, filename, request);
      }

      if (url.pathname === "/api/grab" && (request.method === "GET" || request.method === "POST")) {
        const target =
          url.searchParams.get("url") ||
          (request.method === "POST" ? String(((await request.json()) as { url?: string }).url ?? "") : "");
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

async function proxyDownload(src: string, filename: string, request: Request) {
  const target = assertPublicUrl(src);
  const headers = new Headers();
  const range = request.headers.get("range");
  if (range) headers.set("range", range);
  headers.set("user-agent", request.headers.get("user-agent") || "GetIt/1.0");
  headers.set("accept", "*/*");
  const upstream = await fetch(target.toString(), { headers, redirect: "follow" });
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
