/**
 * Fetching and URL hygiene.
 *
 * Two things here matter more than they look:
 *  - fetchBest: the old code sent a Facebook-crawler User-Agent to every page.
 *    Wikipedia answers that with 105 bytes. Real sites need a real browser UA,
 *    with the crawler UA kept only as a fallback for sites that hand crawlers
 *    a richer og: card than they hand anonymous browsers.
 *  - assertPublicUrl: this Worker fetches URLs on your behalf, so it has to
 *    refuse to be pointed at private address space.
 */

const DESKTOP_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36";
const MOBILE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
const BOT_UA = "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)";

export const UA = { desktop: DESKTOP_UA, mobile: MOBILE_UA, bot: BOT_UA };
export type UaName = keyof typeof UA;

const ACCEPT_HTML = "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8";

/* ------------------------------------------------------------------ */
/* SSRF guard                                                          */
/* ------------------------------------------------------------------ */

const BLOCKED_NAME = /^(localhost|.*\.(local|internal|lan|home|corp|localdomain))$/i;

function isPrivateV4(host: string): boolean {
  const m = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  if ([a, Number(m[2]), Number(m[3]), Number(m[4])].some((n) => n > 255)) return true;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true; // link-local + cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 192 && b === 0) return true; // 192.0.0.0/24, 192.0.2.0/24
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a >= 224) return true; // multicast + reserved
  return false;
}

function isPrivateV6(host: string): boolean {
  if (!host.startsWith("[")) return false;
  const inner = host.slice(1, -1).toLowerCase();
  if (inner === "::1" || inner === "::") return true;
  if (/^f[cd][0-9a-f]{2}:/.test(inner)) return true; // unique-local
  if (/^fe[89ab][0-9a-f]:/.test(inner)) return true; // link-local
  // IPv4-mapped (::ffff:127.0.0.1 -> ::ffff:7f00:1) and IPv4-compatible forms.
  const mapped = inner.match(/^::(?:ffff:)?(?:0*:)*([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (mapped) {
    const hi = parseInt(mapped[1]!, 16);
    const lo = parseInt(mapped[2]!, 16);
    const dotted = `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
    if (isPrivateV4(dotted)) return true;
  }
  const dottedTail = inner.match(/^::(?:ffff:)?(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/);
  if (dottedTail && isPrivateV4(dottedTail[1]!)) return true;
  return false;
}

export function isPrivateHost(host: string): boolean {
  const h = host.toLowerCase();
  return BLOCKED_NAME.test(h) || isPrivateV4(h) || isPrivateV6(h);
}

export function assertPublicUrl(raw: string): URL {
  const coerced = coerceHttpUrl(raw);
  let url: URL;
  try {
    url = new URL(coerced);
  } catch {
    throw new Error("invalid_url");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("invalid_url");
  if (!url.hostname) throw new Error("invalid_url");
  if (isPrivateHost(url.hostname)) throw new Error("blocked");
  return url;
}

/* ------------------------------------------------------------------ */
/* Share-sheet input cleanup                                           */
/* ------------------------------------------------------------------ */

/** Pull a real http(s) link out of whatever the share sheet handed us. */
export function coerceHttpUrl(raw: string): string {
  let v = String(raw ?? "").replace(/^﻿/, "").replace(/ /g, " ").trim();
  for (let i = 0; i < 4; i++) {
    const next = v
      .replace(/^[[<("'“”‘’]+/, "")
      .replace(/[\]>)"'“”‘’]+$/, "")
      .trim();
    if (next === v) break;
    v = next;
  }
  const fromText = v.match(/https?:\/\/[^\s<>"'\[\]]+/i);
  if (fromText?.[0]) return fromText[0].replace(/[),.;]+$/g, "");
  v = v.replace(/^(youtube|vnd\.youtube|instagram|facebook|fb|twitter|snssdk\d*):\/\//i, "https://");
  if (/^(www\.|[\w-]+\.[a-z]{2,}\/)/i.test(v)) return `https://${v}`;
  return v;
}

export function harvestHttpUrls(text: string, skipHost?: string): string[] {
  const out: string[] = [];
  for (const m of String(text).matchAll(/https?:\/\//gi)) {
    let slice = String(text).slice(m.index!).split(/[\s"'<>\]]/)[0] ?? "";
    slice = slice.replace(/[&?](?:access_token|token)=.*$/i, "").replace(/[),.;]+$/g, "");
    try {
      const u = new URL(slice);
      if (u.protocol !== "http:" && u.protocol !== "https:") continue;
      if (isPrivateHost(u.hostname)) continue;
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
      if ((u.protocol === "http:" || u.protocol === "https:") && !isPrivateHost(u.hostname) && u.hostname !== skipHost) {
        return u.toString();
      }
    } catch {
      /* fall through */
    }
  }
  return harvestHttpUrls(raw, skipHost)[0] ?? "";
}

export function isPlaceholderUrl(raw: string): boolean {
  const v = String(raw ?? "").trim().replace(/^\[+|\]+$/g, "").trim();
  return !v || /^(url|shortcut input|\{url\}|<url>|provided input|current url)$/i.test(v);
}

/** Read url= from a query string, stopping at access_token so raw links survive. */
export function grabUrlFromSearch(search: string): string {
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

export function describeBadUrl(raw: string): string {
  const v = String(raw ?? "").replace(/\s+/g, " ").trim();
  if (!v) return "No link came through. Share a page into Get It from the share sheet.";
  if (/^\[/.test(v) || /\]$/.test(v)) {
    return "The shortcut wrapped the link in [ ]. Insert Shortcut Input as a blue variable pill, not as typed text.";
  }
  if (/^(instagram|youtube|vnd\.|facebook|fb|snssdk):/i.test(v)) {
    return "That was an in-app link, not https. Tap Copy Link in the app, then share that link.";
  }
  return `That didn't look like a web link. Received: ${v.slice(0, 90)}`;
}

export function placeholderGrabMessage(): string {
  return "The shortcut sent the placeholder text instead of the shared link. In Get Contents of URL, delete the typed [URL] and insert Shortcut Input as a variable — it should render as a blue pill.";
}

/* ------------------------------------------------------------------ */
/* Fetching                                                            */
/* ------------------------------------------------------------------ */

export async function fetchOk(url: string, init: RequestInit & { timeoutMs?: number } = {}): Promise<Response> {
  const { timeoutMs = 20000, ...rest } = init;
  const headers = new Headers(rest.headers);
  if (!headers.has("user-agent")) headers.set("user-agent", DESKTOP_UA);
  if (!headers.has("accept-language")) headers.set("accept-language", "en-US,en;q=0.9");
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...rest, headers, redirect: rest.redirect ?? "follow", signal: rest.signal ?? ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchText(url: string, init: RequestInit & { timeoutMs?: number } = {}) {
  const res = await fetchOk(url, init);
  return { res, text: await res.text() };
}

export async function fetchJson<T>(url: string, init: RequestInit & { timeoutMs?: number } = {}) {
  const headers = new Headers(init.headers);
  if (!headers.has("accept")) headers.set("accept", "application/json");
  const res = await fetchOk(url, { ...init, headers });
  const text = (await res.text()).trim();
  if (!text) return { res, json: {} as T };
  try {
    return { res, json: JSON.parse(text) as T };
  } catch {
    throw new Error("not_json");
  }
}

export type BestFetch = { text: string; finalUrl: string; uaUsed: UaName; status: number };

/**
 * Fetch a page as a real browser first, falling back to other identities only
 * when that returns an error or a suspiciously empty body. Returns whichever
 * attempt produced the most usable HTML.
 */
export async function fetchBest(url: string, timeoutMs = 20000): Promise<BestFetch> {
  const order: UaName[] = ["desktop", "bot", "mobile"];
  let best: BestFetch | null = null;

  for (const name of order) {
    let attempt: BestFetch;
    try {
      const res = await fetchOk(url, {
        headers: { "user-agent": UA[name], accept: ACCEPT_HTML },
        timeoutMs,
      });
      attempt = { text: await res.text(), finalUrl: res.url || url, uaUsed: name, status: res.status };
    } catch {
      continue;
    }
    if (!best || (attempt.status < 400 && best.status >= 400) || (attempt.status < 400 && attempt.text.length > best.text.length * 1.5)) {
      best = attempt;
    }
    // A healthy, substantial response is good enough — don't hammer the site.
    if (attempt.status < 400 && attempt.text.length > 20000) break;
  }

  if (!best) throw new Error("The site did not respond.");
  return best;
}

/* ------------------------------------------------------------------ */
/* Re-exports so platform extractors have one import site              */
/* ------------------------------------------------------------------ */

export {
  extFromMime,
  extFromUrl,
  isProbablyMediaUrl,
  kindFromMimeOrUrl,
  slug,
  sniffMime,
  baseMime,
} from "../shared/media";
export { decodeEntities, metaTags, attrs, jsonLdBlocks } from "../shared/html";

/** Find the first balanced JSON object following `needle` in `text`. */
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
      if (esc) esc = false;
      else if (c === "\\") esc = true;
      else if (c === '"') inStr = false;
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
