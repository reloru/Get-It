const DESKTOP_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36";
const MOBILE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
const BOT_UA = "facebookexternalhit/1.1; Twitterbot/1.0";

export const UA = { desktop: DESKTOP_UA, mobile: MOBILE_UA, bot: BOT_UA };

const PRIVATE_HOST =
  /^(localhost|127\.|10\.|0\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[0-1])\.|\[::1\]|.*\.(local|internal|lan)$)/i;

export function assertPublicUrl(raw: string): URL {
  const coerced = coerceHttpUrl(raw);
  let url: URL;
  try {
    url = new URL(coerced);
  } catch {
    throw new Error("invalid_url");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("invalid_url");
  }
  if (PRIVATE_HOST.test(url.hostname)) {
    throw new Error("blocked");
  }
  return url;
}

/** Pull a real http(s) link out of shortcut share-sheet junk. */
export function coerceHttpUrl(raw: string): string {
  let v = String(raw ?? "")
    .replace(/^\uFEFF/, "")
    .replace(/\u00a0/g, " ")
    .trim();
  for (let i = 0; i < 4; i++) {
    const next = v
      .replace(/^\[+|\]+$/g, "")
      .replace(/^<+|>+$/g, "")
      .replace(/^["'“”‘’]+|["'“”‘’]+$/g, "")
      .trim();
    if (next === v) break;
    v = next;
  }
  const fromText = v.match(/https?:\/\/[^\s<>"'\[\]<>]+/i);
  if (fromText?.[0]) {
    return fromText[0].replace(/[),.;]+$/g, "");
  }
  v = v.replace(/^(youtube|vnd\.youtube|instagram|facebook|fb):\/\//i, "https://");
  if (/^(www\.|youtube\.com|youtu\.be|instagram\.com|facebook\.com|fb\.watch|fb\.com|tiktok\.com|x\.com|twitter\.com|reddit\.com|vimeo\.com|[\w-]+\.wikipedia\.org)/i.test(v)) {
    return `https://${v}`;
  }
  return v;
}

export function describeBadUrl(raw: string) {
  const v = String(raw ?? "").replace(/\s+/g, " ").trim();
  if (!v) {
    return "No link came through. Share a post into Get It from the share sheet — don't tap Play in Shortcuts with nothing shared.";
  }
  if (/^\[/.test(v) || /\]$/.test(v) || /^\s*\[.*https?:/i.test(v)) {
    return "The shortcut wrapped the link in [ ]. Delete the [ and ] around Shortcut Input so the pill sits right after url=.";
  }
  if (/^(instagram|youtube|vnd\.|facebook|fb):/i.test(v)) {
    return "That was an in-app link, not https. In the app, tap Copy Link, then Share that link into Get It.";
  }
  const shown = v.slice(0, 90);
  return `That didn't look like a web link. The shortcut sent: ${shown}`;
}

export function harvestHttpUrls(text: string, skipHost?: string): string[] {
  const out: string[] = [];
  const re = /https?:\/\//gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    let slice = text.slice(m.index).split(/[\s"'<>\]]/)[0] ?? "";
    slice = slice.replace(/[&?](?:access_token|token)=.*$/i, "");
    slice = slice.replace(/[),.;]+$/g, "");
    try {
      const u = new URL(slice);
      if (u.protocol !== "http:" && u.protocol !== "https:") continue;
      if (PRIVATE_HOST.test(u.hostname)) continue;
      if (skipHost && u.hostname === skipHost) continue;
      out.push(u.toString());
    } catch {
      /* skip */
    }
  }
  return [...new Set(out)];
}

export function firstPublicHttpUrl(raw: string, skipHost?: string): string {
  const coerced = coerceHttpUrl(raw);
  if (coerced) {
    try {
      const u = new URL(coerced);
      if ((u.protocol === "http:" || u.protocol === "https:") && !PRIVATE_HOST.test(u.hostname) && u.hostname !== skipHost) {
        return u.toString();
      }
    } catch {
      /* fall through */
    }
  }
  return harvestHttpUrls(raw, skipHost)[0] ?? "";
}

export function isProbablyMediaUrl(url: string) {
  return /\.(mp4|m4v|mov|webm|mkv|mp3|m4a|aac|wav|flac|ogg|opus|jpg|jpeg|png|webp|gif|avif|bmp|tif|tiff)(\?|#|$)/i.test(
    url,
  );
}

export function extFromMime(mime?: string | null, fallback = "bin") {
  if (!mime) return fallback;
  const base = mime.split(";")[0]?.trim().toLowerCase() ?? "";
  const map: Record<string, string> = {
    "video/mp4": "mp4",
    "video/webm": "webm",
    "video/quicktime": "mov",
    "audio/mpeg": "mp3",
    "audio/mp4": "m4a",
    "audio/mp4a-latm": "m4a",
    "audio/webm": "webm",
    "audio/wav": "wav",
    "audio/flac": "flac",
    "audio/ogg": "ogg",
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "image/gif": "gif",
    "image/avif": "avif",
  };
  return map[base] ?? fallback;
}

export function extFromUrl(url: string, fallback = "bin") {
  try {
    const path = new URL(url).pathname;
    const m = path.match(/\.([a-z0-9]{2,5})$/i);
    if (m) return m[1]!.toLowerCase();
  } catch {
    /* ignore */
  }
  return fallback;
}

const IMAGE_EXT = /^(jpg|jpeg|png|webp|gif|avif|bmp|tif|tiff)$/i;
const AUDIO_EXT = /^(mp3|m4a|aac|wav|flac|ogg|opus|oga)$/i;

export function kindFromMimeOrUrl(
  mime: string | null | undefined,
  url: string,
): "video" | "audio" | "image" {
  const m = mime?.split(";")[0]?.trim().toLowerCase() ?? "";
  if (m.startsWith("audio/")) return "audio";
  if (m.startsWith("image/")) return "image";
  if (m.startsWith("video/")) return "video";
  const ext = extFromUrl(url, "");
  if (IMAGE_EXT.test(ext)) return "image";
  if (AUDIO_EXT.test(ext)) return "audio";
  return "video";
}

export function slug(input: string, max = 72) {
  const cleaned = input
    .normalize("NFKD")
    .replace(/[^\w\s.-]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
  return cleaned.replace(/\s/g, "-") || "media";
}

export async function fetchOk(
  url: string,
  init: RequestInit & { timeoutMs?: number } = {},
): Promise<Response> {
  const { timeoutMs = 20000, ...rest } = init;
  const headers = new Headers(rest.headers);
  if (!headers.has("user-agent")) headers.set("user-agent", DESKTOP_UA);
  if (!headers.has("accept-language")) headers.set("accept-language", "en-US,en;q=0.9");
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      ...rest,
      headers,
      redirect: rest.redirect ?? "follow",
      signal: rest.signal ?? ctrl.signal,
    });
    return res;
  } finally {
    clearTimeout(t);
  }
}

export async function fetchText(
  url: string,
  init: RequestInit & { timeoutMs?: number } = {},
) {
  const res = await fetchOk(url, init);
  const text = await res.text();
  return { res, text };
}

export async function fetchJson<T>(
  url: string,
  init: RequestInit & { timeoutMs?: number } = {},
): Promise<{ res: Response; json: T }> {
  const headers = new Headers(init.headers);
  if (!headers.has("accept")) headers.set("accept", "application/json");
  const res = await fetchOk(url, { ...init, headers });
  const text = await res.text();
  const trimmed = text.trim();
  if (!trimmed) return { res, json: {} as T };
  try {
    return { res, json: JSON.parse(trimmed) as T };
  } catch {
    throw new Error("not_json");
  }
}

export function decodeEntities(str: string) {
  return str
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)));
}

export function metaTags(html: string) {
  const out: Record<string, string> = {};
  const re =
    /<meta\b[^>]*>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    const tag = m[0];
    const key =
      tag.match(/\b(?:property|name|itemprop)=["']([^"']+)["']/i)?.[1] ??
      "";
    const content =
      tag.match(/\bcontent=["']([^"']*)["']/i)?.[1] ??
      tag.match(/\bcontent=([^\s>]+)/i)?.[1] ??
      "";
    if (key && content) out[key.toLowerCase()] = decodeEntities(content);
  }
  const title = html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1];
  if (title && !out["og:title"]) out["og:title"] = decodeEntities(title.trim());
  return out;
}

export function jsonLdBlocks(html: string): unknown[] {
  const blocks: unknown[] = [];
  const re =
    /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    try {
      blocks.push(JSON.parse(m[1]!));
    } catch {
      /* ignore */
    }
  }
  return blocks;
}

export function pickJsonLdMedia(blocks: unknown[]) {
  const found: { kind: "video" | "image"; url: string; name?: string }[] = [];
  const walk = (node: unknown) => {
    if (!node) return;
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    if (typeof node !== "object") return;
    const o = node as Record<string, unknown>;
    const type = String(o["@type"] ?? "");
    const contentUrl = typeof o.contentUrl === "string" ? o.contentUrl : null;
    const embedUrl = typeof o.embedUrl === "string" ? o.embedUrl : null;
    const url = contentUrl || (typeof o.url === "string" ? o.url : null);
    if (/VideoObject/i.test(type) && (contentUrl || embedUrl)) {
      found.push({
        kind: "video",
        url: (contentUrl || embedUrl) as string,
        name: typeof o.name === "string" ? o.name : undefined,
      });
    }
    if (/ImageObject/i.test(type) && url && isProbablyMediaUrl(url)) {
      found.push({ kind: "image", url, name: typeof o.name === "string" ? o.name : undefined });
    }
    for (const v of Object.values(o)) walk(v);
  };
  blocks.forEach(walk);
  return found;
}

export function extractJsonObject(text: string, needle: string): unknown | null {
  const i = text.indexOf(needle);
  if (i < 0) return null;
  const start = text.indexOf("{", i);
  if (start < 0) return null;
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let j = start; j < text.length; j++) {
    const c = text[j]!;
    if (inStr) {
      if (esc) {
        esc = false;
        continue;
      }
      if (c === "\\") {
        esc = true;
        continue;
      }
      if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === "{") depth += 1;
    else if (c === "}") {
      depth -= 1;
      if (depth === 0) {
        try {
          return JSON.parse(text.slice(start, j + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

export function isPlaceholderUrl(raw: string) {
  const v = raw.trim().replace(/^\[+|\]+$/g, "").trim();
  return (
    !v ||
    /^URL$/i.test(v) ||
    /^Shortcut Input$/i.test(v) ||
    /^\{url\}$/i.test(v) ||
    /^<url>$/i.test(v)
  );
}

/** Read url= from a query string, stopping at access_token so unencoded YouTube links survive. */
export function grabUrlFromSearch(search: string) {
  const raw = search.startsWith("?") ? search.slice(1) : search;
  const m = raw.match(/(?:^|&)url=([\s\S]*?)(?:&(?:access_token|token|prefer)=|$)/i);
  if (!m?.[1]) return "";
  let v = m[1].replace(/\+/g, " ");
  try {
    v = decodeURIComponent(v);
  } catch {
    /* already decoded */
  }
  return coerceHttpUrl(v);
}

export function placeholderGrabMessage() {
  return "The shortcut sent the placeholder [URL] instead of the shared link. In Get Contents of URL, delete the letters [URL] and insert Shortcut Input as a variable — it should look like a blue pill, not typed text.";
}

