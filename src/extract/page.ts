/**
 * Server-side HTML media scanner.
 *
 * Mirrors the in-page scanner's selectors as closely as raw HTML allows. It is
 * deliberately regex/tokenizer based rather than HTMLRewriter so the exact same
 * code runs under Node in the test suite — the previous version shipped
 * untested and silently returned nothing on most pages.
 *
 * It cannot see JS-rendered content or anything behind your login. When it
 * detects that situation it says so instead of returning an empty list.
 */

import {
  ExtractError,
  extFromMime,
  extFromUrl,
  filenameFor,
  isProbablyMediaUrl,
  kindFromMimeOrUrl,
  type ExtractResult,
  type MediaItem,
  type MediaKind,
} from "../shared/media";
import { normalizeForDedupe, upgradeCandidates } from "../shared/upgrade";
import { attrs, decodeEntities, metaTags, parseSrcset } from "../shared/html";
import { fetchBest, UA } from "./http";

type Raw = {
  url: string;
  kind?: MediaKind | null;
  width?: number;
  height?: number;
  via: string;
  mime?: string;
  /** Set when an upgrade rule identified this as the source file. */
  original?: boolean;
};

function absolute(src: string | undefined, base: string): string | null {
  if (!src) return null;
  const v = src.trim().replace(/\\\//g, "/");
  if (!v || v.startsWith("#") || v.startsWith("javascript:") || v.startsWith("about:")) return null;
  if (v.startsWith("data:")) return v.length > 512 && /^data:(image|video|audio)\//i.test(v) ? v : null;
  try {
    const u = new URL(v, base);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    return u.toString();
  } catch {
    return null;
  }
}

export function largestFromSrcset(srcset: string, base: string): { url: string; width?: number } | null {
  let best: { url: string; score: number; width?: number } | null = null;
  for (const c of parseSrcset(srcset)) {
    const url = absolute(c.url, base);
    if (!url) continue;
    const score = c.width ?? (c.density ? c.density * 1000 : 1);
    if (!best || score > best.score) best = { url, score, width: c.width };
  }
  return best ? { url: best.url, width: best.width } : null;
}

function cssUrls(value: string, base: string): string[] {
  const out: string[] = [];
  for (const m of value.matchAll(/url\(\s*(['"]?)(.*?)\1\s*\)/g)) {
    const u = absolute(m[2], base);
    if (u) out.push(u);
  }
  return out;
}

/** Deep-walk parsed JSON for media URLs. */
function walkJson(node: unknown, base: string, push: (r: Raw) => void, depth = 0, seen = new Set<unknown>()) {
  if (depth > 40 || node == null) return;
  if (typeof node === "string") {
    if (/^https?:\/\//.test(node) && isProbablyMediaUrl(node)) {
      const abs = absolute(node, base);
      if (abs) push({ url: abs, kind: kindFromMimeOrUrl(null, abs), via: "json" });
    }
    return;
  }
  if (typeof node !== "object") return;
  if (seen.has(node)) return;
  seen.add(node);
  if (Array.isArray(node)) {
    for (const v of node) walkJson(v, base, push, depth + 1, seen);
    return;
  }
  const o = node as Record<string, unknown>;
  for (const k of ["url", "src", "contentUrl", "content_url", "video_url", "image_url", "display_url", "playbackUrl"]) {
    const v = o[k];
    if (typeof v === "string" && /^https?:\/\//.test(v) && isProbablyMediaUrl(v)) {
      const abs = absolute(v, base);
      if (abs) {
        push({
          url: abs,
          kind: kindFromMimeOrUrl(typeof o.mimeType === "string" ? o.mimeType : null, abs),
          width: typeof o.width === "number" ? o.width : undefined,
          height: typeof o.height === "number" ? o.height : undefined,
          via: `json:${k}`,
        });
      }
    }
  }
  for (const v of Object.values(o)) walkJson(v, base, push, depth + 1, seen);
}

/**
 * Find every media reference in an HTML document.
 * Exported separately from the fetch so it is directly unit-testable.
 */
/** og: dimensions are sometimes fractional; a pixel count never is. */
function px(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const n = Math.round(Number(value));
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

export function scanHtml(html: string, base: string): { items: MediaItem[]; meta: Record<string, string>; counts: Record<string, number> } {
  const meta = metaTags(html);
  const title = meta["og:title"] || meta["twitter:title"] || meta["__title"] || "media";
  const counts: Record<string, number> = {};
  const bucket = new Map<string, Raw>();

  const push = (r: Raw) => {
    if (!r.url) return;
    counts[r.via] = (counts[r.via] ?? 0) + 1;
    const key = r.url.startsWith("data:") ? r.url.slice(0, 128) : normalizeForDedupe(r.url);
    const prev = bucket.get(key);
    if (!prev) {
      bucket.set(key, r);
      return;
    }
    const area = (x: Raw) => (x.width ?? 0) * (x.height ?? 0);
    bucket.set(key, area(r) > area(prev) ? { ...prev, ...r } : { ...r, ...prev });
  };

  // <img>
  for (const m of html.matchAll(/<img\b[^>]*>/gi)) {
    const a = attrs(m[0]);
    const w = px(a.width);
    const h = px(a.height);
    const src = absolute(a.src, base);
    if (src) push({ url: src, kind: "image", width: w, height: h, via: "img" });
    for (const key of ["srcset", "data-srcset"]) {
      if (a[key]) {
        const big = largestFromSrcset(a[key]!, base);
        if (big) push({ url: big.url, kind: "image", width: big.width ?? w, height: h, via: `img[${key}]` });
      }
    }
    for (const key of ["data-src", "data-original", "data-lazy-src", "data-hi-res-src", "data-full-src", "data-zoom-src", "data-image"]) {
      const v = absolute(a[key], base);
      if (v) push({ url: v, kind: "image", width: w, height: h, via: `img[${key}]` });
    }
  }

  // <source> — inside <picture>, <video>, <audio>
  for (const m of html.matchAll(/<source\b[^>]*>/gi)) {
    const a = attrs(m[0]);
    if (a.srcset) {
      const big = largestFromSrcset(a.srcset, base);
      if (big) push({ url: big.url, kind: kindFromMimeOrUrl(a.type, big.url) ?? "image", width: big.width, via: "source[srcset]", mime: a.type });
    }
    const src = absolute(a.src, base);
    if (src) push({ url: src, kind: kindFromMimeOrUrl(a.type, src) ?? "video", via: "source[src]", mime: a.type });
  }

  // <video> / <audio>
  for (const m of html.matchAll(/<(video|audio)\b[^>]*>/gi)) {
    const a = attrs(m[0]);
    const kind = m[1]!.toLowerCase() === "video" ? "video" : "audio";
    const src = absolute(a.src, base);
    if (src) push({ url: src, kind, via: kind });
    const poster = absolute(a.poster, base);
    if (poster) push({ url: poster, kind: "image", via: "video[poster]" });
    for (const key of ["data-src", "data-video-src", "data-mp4", "data-hls"]) {
      const v = absolute(a[key], base);
      if (v) push({ url: v, kind, via: `${kind}[${key}]` });
    }
  }

  // <a href> to a media file
  for (const m of html.matchAll(/<a\b[^>]*>/gi)) {
    const href = absolute(attrs(m[0]).href, base);
    if (href && isProbablyMediaUrl(href)) push({ url: href, kind: kindFromMimeOrUrl(null, href), via: "a[href]" });
  }

  // <link rel=preload as=image> / rel=image_src
  for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
    const a = attrs(m[0]);
    const rel = (a.rel || "").toLowerCase();
    const href = absolute(a.href, base);
    if (href && (rel.includes("image_src") || (rel.includes("preload") && ["image", "video", "audio"].includes((a.as || "").toLowerCase())))) {
      push({ url: href, kind: (a.as as MediaKind) || kindFromMimeOrUrl(null, href), via: `link[${rel}]` });
    }
    if (a.imagesrcset) {
      const big = largestFromSrcset(a.imagesrcset, base);
      if (big) push({ url: big.url, kind: "image", width: big.width, via: "link[imagesrcset]" });
    }
  }

  // meta og:/twitter:
  for (const [key, value] of Object.entries(meta)) {
    const abs = absolute(value, base);
    if (!abs) continue;
    if (/^(og:image(:url|:secure_url)?|twitter:image(:src)?|thumbnailurl)$/.test(key)) {
      push({
        url: abs,
        kind: "image",
        width: px(meta["og:image:width"]),
        height: px(meta["og:image:height"]),
        via: `meta[${key}]`,
      });
    }
    if (/^(og:video(:url|:secure_url)?|twitter:player:stream|contenturl)$/.test(key)) {
      push({
        url: abs,
        kind: kindFromMimeOrUrl(null, abs) ?? "video",
        width: px(meta["og:video:width"]),
        height: px(meta["og:video:height"]),
        via: `meta[${key}]`,
      });
    }
    if (/^og:audio(:url|:secure_url)?$/.test(key)) push({ url: abs, kind: "audio", via: `meta[${key}]` });
  }

  // inline CSS: style="" attributes and <style> blocks
  for (const m of html.matchAll(/\bstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) {
    for (const u of cssUrls(decodeEntities(m[1] ?? m[2] ?? ""), base)) push({ url: u, kind: "image", via: "css:style-attr" });
  }
  for (const m of html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) {
    for (const u of cssUrls(m[1]!, base)) push({ url: u, kind: "image", via: "css:style-block" });
  }

  // JSON payloads (LD+JSON, __NEXT_DATA__, application/json islands)
  for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    const a = attrs(`<script ${m[1]}>`);
    const type = (a.type || "").toLowerCase();
    const body = m[2] ?? "";
    if (!body.trim() || body.length > 3_000_000) continue;
    const isJson = type.includes("json") || a.id === "__NEXT_DATA__";
    if (isJson) {
      try {
        walkJson(JSON.parse(body), base, push);
        continue;
      } catch {
        /* fall through to regex */
      }
    }
    // Inline scripts frequently carry escaped media URLs in state blobs.
    if (isJson || /\.(mp4|m3u8|webm|mp3|m4a|jpe?g|png|webp|gif)/i.test(body)) {
      // Escaped slashes appear throughout serialized state, not just after the host.
      for (const u of body.matchAll(/https?:(?:\\?\/){2}(?:[^"'`\s\\]|\\\/)+/g)) {
        const cleaned = u[0].replace(/\\\//g, "/");
        if (!isProbablyMediaUrl(cleaned)) continue;
        const abs = absolute(cleaned, base);
        if (abs) push({ url: abs, kind: kindFromMimeOrUrl(null, abs), via: "script:regex" });
      }
    }
  }

  // Offer full-resolution twins.
  const raws = Array.from(bucket.values());
  const withUpgrades: Raw[] = [];
  for (const r of raws) {
    withUpgrades.push(r);
    if (r.url.startsWith("data:")) continue;
    for (const up of upgradeCandidates(r.url)) {
      const key = normalizeForDedupe(up.url);
      const existing = bucket.get(key);
      if (existing) {
        // We already found the file this rule points at, elsewhere in the page.
        // That is proof it is the original — and it inherits what we learned
        // about its own thumbnail, so it does not lose on score for having no
        // dimensions of its own.
        existing.original = true;
        existing.width ??= r.width;
        existing.height ??= r.height;
        continue;
      }
      withUpgrades.push({ ...r, url: up.url, via: `${r.via}→${up.rule}`, original: true });
    }
  }

  const items: MediaItem[] = withUpgrades.map((r, i) => {
    const kind: MediaKind = r.kind ?? kindFromMimeOrUrl(r.mime, r.url) ?? "image";
    const ext = extFromUrl(r.url, extFromMime(r.mime, kind === "image" ? "jpg" : kind === "audio" ? "mp3" : "mp4"));
    return {
      id: `p${i}`,
      kind,
      url: r.url,
      filename: filenameFor(title, r.url, kind, r.mime),
      ext,
      mime: r.mime,
      quality: r.width && r.height ? `${r.width}x${r.height}` : "source",
      width: r.width,
      height: r.height,
      hasAudio: kind !== "image",
      hasVideo: kind === "video",
      original: r.original ?? /→/.test(r.via),
      via: r.via,
      referer: base,
    };
  });

  items.sort((a, b) => {
    const rank = (k: MediaKind) => (k === "video" ? 0 : k === "audio" ? 1 : 2);
    if (rank(a.kind) !== rank(b.kind)) return rank(a.kind) - rank(b.kind);
    return (b.width ?? 0) * (b.height ?? 0) - (a.width ?? 0) * (a.height ?? 0);
  });

  return { items, meta, counts };
}

/** Heuristic: did we get an app shell rather than the real page? */
export function looksJsRendered(html: string, foundItems: number): boolean {
  if (foundItems > 2) return false;
  const bodyText = html
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  // A mount point with nothing rendered into it is the classic SPA shell.
  const shellRoot = /<(?:div|main|section)\b[^>]*\bid=["'](root|app|__next|__nuxt|application)["']/i.test(html);
  if (shellRoot && bodyText.length < 800) return true;
  // Or: almost no markup and almost no words came back at all.
  return html.length < 2000 && bodyText.length < 200;
}

export async function extractPage(pageUrl: URL): Promise<ExtractResult> {
  const { text, finalUrl, uaUsed, status } = await fetchBest(pageUrl.toString());

  if (status === 401 || status === 403) {
    throw new ExtractError(
      "private",
      `That page returned ${status} to this server.`,
      "The site is blocking anonymous datacenter requests, or the post needs your login. Use the in-page scanner (Get It bookmarklet) — it runs in your browser with your session.",
    );
  }

  const { items, meta, counts } = scanHtml(text, finalUrl);
  const warnings: string[] = [];

  if (looksJsRendered(text, items.length)) {
    warnings.push(
      "This page builds itself with JavaScript, so fetching the URL from a server returns an empty shell. Use the Get It bookmarklet on the page instead — it reads the rendered DOM.",
    );
  }
  if (uaUsed !== "desktop") {
    warnings.push(`Site served different content to a plain browser request; used the ${uaUsed} identity.`);
  }

  if (!items.length) {
    throw new ExtractError(
      "no_media",
      "No image, video, or audio file was referenced in the HTML this server received.",
      warnings[0] ??
        "If you can see the media on your screen, it is being loaded by JavaScript or behind your login. Run the Get It bookmarklet on the page.",
    );
  }

  return {
    source: "page",
    sourceUrl: finalUrl,
    title: meta["og:title"] || meta["twitter:title"] || meta["__title"] || pageUrl.hostname,
    author: meta["og:site_name"] || meta["author"],
    thumbnail: meta["og:image"],
    items,
    warnings: warnings.length ? warnings : undefined,
  };
}

export { UA };
