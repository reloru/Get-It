/**
 * In-page media scanner.
 *
 * This is the part a server cannot do. It runs inside the page you are looking
 * at, so it sees the rendered DOM, your logged-in session, lazy-loaded images
 * that have already painted, shadow DOM, and same-origin iframes. A Worker
 * fetching the same URL sees an empty SPA shell and a login wall.
 *
 * It runs as a bookmarklet, as an iOS Shortcuts "Run JavaScript on Web Page"
 * action, or as an extension content script. No dependencies, no DOM APIs
 * beyond what Safari 15 / Chrome 90 ship.
 */

import {
  extFromMime,
  extFromUrl,
  filenameFor,
  isProbablyMediaUrl,
  kindFromMimeOrUrl,
  type MediaItem,
  type MediaKind,
} from "../shared/media";
import { parseSrcset } from "../shared/html";
import { normalizeForDedupe, upgradeCandidates } from "../shared/upgrade";

export type ScanOptions = {
  /** Ignore images smaller than this on both axes (icons, spacers, tracking pixels). */
  minPixels?: number;
  /** Hard cap on returned items. */
  limit?: number;
  /** Include images that are in the DOM but not currently rendered. */
  includeHidden?: boolean;
};

export type ScanPayload = {
  pageUrl: string;
  title: string;
  scannedAt: string;
  items: MediaItem[];
  warnings: string[];
  counts: Record<string, number>;
};

type Raw = {
  url: string;
  kind?: MediaKind | null;
  width?: number;
  height?: number;
  via: string;
  note?: string;
  mime?: string;
  filenameHint?: string;
  /** Set when an upgrade rule identified this as the source file. */
  original?: boolean;
};

const DEFAULTS: Required<ScanOptions> = { minPixels: 100, limit: 500, includeHidden: true };

/* ------------------------------------------------------------------ */
/* URL helpers                                                         */
/* ------------------------------------------------------------------ */

function absolute(src: string | null | undefined, base: string): string | null {
  if (!src) return null;
  const v = String(src).trim();
  if (!v || v === "about:blank") return null;
  // data: URIs for real media are worth keeping; 1x1 spacers are not.
  if (v.startsWith("data:")) return v.length > 512 && /^data:(image|video|audio)\//i.test(v) ? v : null;
  if (v.startsWith("blob:")) return v;
  if (v.startsWith("javascript:") || v.startsWith("#")) return null;
  try {
    const u = new URL(v, base);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    return u.toString();
  } catch {
    return null;
  }
}

/** Parse a srcset and return the highest-resolution entry. */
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

/** Pull every url(...) out of a CSS value, including image-set(). */
export function cssUrls(value: string, base: string): string[] {
  const out: string[] = [];
  const re = /url\(\s*(['"]?)(.*?)\1\s*\)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(value))) {
    const u = absolute(m[2], base);
    if (u) out.push(u);
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* DOM traversal                                                       */
/* ------------------------------------------------------------------ */

/** Every element in the document, descending into shadow roots. */
function* walk(root: Document | ShadowRoot | Element, depth = 0): Generator<Element> {
  if (depth > 20) return;
  const nodes = (root as Document | Element).querySelectorAll?.("*") ?? [];
  for (const el of Array.from(nodes)) {
    yield el;
    const sr = (el as Element & { shadowRoot?: ShadowRoot | null }).shadowRoot;
    if (sr) yield* walk(sr, depth + 1);
  }
}

function visible(el: Element): boolean {
  const r = (el as HTMLElement).getBoundingClientRect?.();
  if (!r) return true;
  return r.width > 0 && r.height > 0;
}

/* ------------------------------------------------------------------ */
/* Collectors                                                          */
/* ------------------------------------------------------------------ */

function collectImages(doc: Document, base: string, opts: Required<ScanOptions>, push: (r: Raw) => void) {
  for (const el of walk(doc)) {
    const tag = el.tagName.toLowerCase();

    if (tag === "img") {
      const img = el as HTMLImageElement;
      if (!opts.includeHidden && !visible(img)) continue;
      // currentSrc is the variant the browser actually chose and painted.
      const chosen = absolute(img.currentSrc || img.getAttribute("src"), base);
      const w = img.naturalWidth || undefined;
      const h = img.naturalHeight || undefined;
      if (chosen) push({ url: chosen, kind: "image", width: w, height: h, via: "img" });

      const ss = img.getAttribute("srcset") || img.getAttribute("data-srcset");
      if (ss) {
        const big = largestFromSrcset(ss, base);
        if (big) push({ url: big.url, kind: "image", width: big.width ?? w, height: h, via: "img[srcset]" });
      }
      // Lazy-loaders park the real URL in a data attribute until scroll.
      for (const attr of ["data-src", "data-original", "data-lazy-src", "data-hi-res-src", "data-full-src", "data-image", "data-zoom-src"]) {
        const v = absolute(img.getAttribute(attr), base);
        if (v) push({ url: v, kind: "image", via: `img[${attr}]` });
      }
      continue;
    }

    if (tag === "source") {
      const s = el as HTMLSourceElement;
      const parent = s.parentElement?.tagName.toLowerCase();
      const type = s.getAttribute("type");
      const ss = s.getAttribute("srcset");
      if (ss) {
        const big = largestFromSrcset(ss, base);
        if (big) push({ url: big.url, kind: "image", width: big.width, via: "picture>source", mime: type ?? undefined });
      }
      const src = absolute(s.getAttribute("src"), base);
      if (src) {
        const kind: MediaKind = parent === "audio" ? "audio" : parent === "video" ? "video" : (kindFromMimeOrUrl(type, src) ?? "video");
        push({ url: src, kind, via: `${parent}>source`, mime: type ?? undefined });
      }
      continue;
    }

    if (tag === "video" || tag === "audio") {
      const m = el as HTMLMediaElement;
      const kind: MediaKind = tag === "video" ? "video" : "audio";
      const cur = m.currentSrc || m.getAttribute("src") || "";
      if (cur.startsWith("blob:")) {
        // Media Source Extensions: the bytes are assembled in JS from segment
        // requests. There is no single URL to hand anyone. Say so plainly.
        push({
          url: cur,
          kind,
          via: `${tag}[blob]`,
          note: "Streamed via MediaSource (blob:). There is no single file URL — the player fetches segments. Use the network-log capture below.",
          width: (m as HTMLVideoElement).videoWidth || undefined,
          height: (m as HTMLVideoElement).videoHeight || undefined,
        });
      } else {
        const abs = absolute(cur, base);
        if (abs) {
          push({
            url: abs,
            kind,
            via: tag,
            width: (m as HTMLVideoElement).videoWidth || undefined,
            height: (m as HTMLVideoElement).videoHeight || undefined,
          });
        }
      }
      const poster = absolute((m as HTMLVideoElement).poster || m.getAttribute("poster"), base);
      if (poster) push({ url: poster, kind: "image", via: "video[poster]" });
      for (const attr of ["data-src", "data-video-src", "data-mp4", "data-hls"]) {
        const v = absolute(m.getAttribute(attr), base);
        if (v) push({ url: v, kind, via: `${tag}[${attr}]` });
      }
      continue;
    }

    if (tag === "a") {
      const href = absolute((el as HTMLAnchorElement).getAttribute("href"), base);
      if (href && isProbablyMediaUrl(href)) {
        push({ url: href, kind: kindFromMimeOrUrl(null, href), via: "a[href]" });
      }
      continue;
    }

    if (tag === "link") {
      const rel = (el.getAttribute("rel") || "").toLowerCase();
      const as = (el.getAttribute("as") || "").toLowerCase();
      const href = absolute(el.getAttribute("href"), base);
      if (!href) continue;
      if (rel.includes("image_src") || (rel.includes("preload") && ["image", "video", "audio"].includes(as))) {
        push({ url: href, kind: (as as MediaKind) || kindFromMimeOrUrl(null, href), via: `link[${rel}]` });
      }
      const ss = el.getAttribute("imagesrcset");
      if (ss) {
        const big = largestFromSrcset(ss, base);
        if (big) push({ url: big.url, kind: "image", width: big.width, via: "link[imagesrcset]" });
      }
      continue;
    }

    if (tag === "object" || tag === "embed") {
      const v = absolute(el.getAttribute("data") || el.getAttribute("src"), base);
      if (v && isProbablyMediaUrl(v)) push({ url: v, kind: kindFromMimeOrUrl(null, v), via: tag });
      continue;
    }

    if (tag === "svg" && (el as SVGElement).outerHTML) {
      // Inline SVG is real, downloadable art that no URL points at.
      try {
        const r = (el as unknown as HTMLElement).getBoundingClientRect();
        if (r.width < opts.minPixels && r.height < opts.minPixels) continue;
        const xml = new XMLSerializer().serializeToString(el);
        if (xml.length > 200_000) continue;
        push({
          url: `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(xml)))}`,
          kind: "image",
          width: Math.round(r.width),
          height: Math.round(r.height),
          via: "svg[inline]",
          filenameHint: "inline-graphic.svg",
        });
      } catch {
        /* namespaced SVG can throw on serialize */
      }
      continue;
    }

    if (tag === "canvas") {
      const c = el as HTMLCanvasElement;
      if (c.width < opts.minPixels || c.height < opts.minPixels) continue;
      try {
        const data = c.toDataURL("image/png");
        if (data.length > 512) {
          push({ url: data, kind: "image", width: c.width, height: c.height, via: "canvas", filenameHint: "canvas.png" });
        }
      } catch {
        // Tainted by cross-origin drawImage. Nothing we can do from here.
      }
      continue;
    }
  }
}

function collectBackgrounds(doc: Document, base: string, opts: Required<ScanOptions>, push: (r: Raw) => void) {
  const view = doc.defaultView;
  if (!view?.getComputedStyle) return;
  let seen = 0;
  for (const el of walk(doc)) {
    if (seen++ > 4000) break; // getComputedStyle is the expensive part
    let style: CSSStyleDeclaration;
    try {
      style = view.getComputedStyle(el);
    } catch {
      continue;
    }
    for (const prop of ["backgroundImage", "maskImage", "borderImageSource"] as const) {
      const v = style[prop];
      if (!v || v === "none") continue;
      const r = (el as HTMLElement).getBoundingClientRect?.();
      for (const url of cssUrls(v, base)) {
        push({
          url,
          kind: "image",
          width: r ? Math.round(r.width) : undefined,
          height: r ? Math.round(r.height) : undefined,
          via: `css:${prop}`,
        });
      }
    }
  }
}

function collectMeta(doc: Document, base: string, push: (r: Raw) => void) {
  const metas = Array.from(doc.querySelectorAll("meta[property], meta[name], meta[itemprop]"));
  for (const m of metas) {
    const key = (m.getAttribute("property") || m.getAttribute("name") || m.getAttribute("itemprop") || "").toLowerCase();
    const content = absolute(m.getAttribute("content"), base);
    if (!content) continue;
    if (/^(og:image|og:image:url|og:image:secure_url|twitter:image|twitter:image:src|thumbnailurl|image)$/.test(key)) {
      push({ url: content, kind: "image", via: `meta[${key}]` });
    }
    if (/^(og:video|og:video:url|og:video:secure_url|twitter:player:stream|contenturl)$/.test(key)) {
      push({ url: content, kind: kindFromMimeOrUrl(null, content) ?? "video", via: `meta[${key}]` });
    }
    if (/^(og:audio|og:audio:url|og:audio:secure_url)$/.test(key)) {
      push({ url: content, kind: "audio", via: `meta[${key}]` });
    }
  }
}

/** Deep-walk any JSON for media URLs. SPAs hide the originals in here. */
function collectFromJson(doc: Document, base: string, push: (r: Raw) => void) {
  const scripts = Array.from(
    doc.querySelectorAll('script[type="application/json"], script[type="application/ld+json"], script#__NEXT_DATA__'),
  );
  const blobs: string[] = [];
  for (const s of scripts) {
    const t = s.textContent || "";
    if (t.length > 3_000_000) continue;
    blobs.push(t);
  }
  const win = doc.defaultView as (Window & Record<string, unknown>) | null;
  for (const key of ["__NUXT__", "__INITIAL_STATE__", "__APOLLO_STATE__", "__PRELOADED_STATE__"]) {
    const v = win?.[key];
    if (v) {
      try {
        blobs.push(JSON.stringify(v));
      } catch {
        /* circular */
      }
    }
  }

  for (const raw of blobs) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      // Not valid JSON on its own — still worth regexing for media URLs.
      for (const u of raw.matchAll(/https?:\\?\/\\?\/[^"'\\\s]+/g)) {
        const cleaned = u[0].replace(/\\\//g, "/");
        if (isProbablyMediaUrl(cleaned)) {
          const abs = absolute(cleaned, base);
          if (abs) push({ url: abs, kind: kindFromMimeOrUrl(null, abs), via: "json:regex" });
        }
      }
      continue;
    }
    const seen = new Set<unknown>();
    const visit = (node: unknown, depth: number) => {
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
        for (const v of node) visit(v, depth + 1);
        return;
      }
      const o = node as Record<string, unknown>;
      // Common shapes: {url, width, height} / {contentUrl} / {src}
      const urlish = ["url", "src", "contentUrl", "content_url", "playbackUrl", "video_url", "image_url", "display_url", "hlsUrl", "dashUrl"];
      for (const k of urlish) {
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
              mime: typeof o.mimeType === "string" ? o.mimeType : undefined,
            });
          }
        }
      }
      for (const v of Object.values(o)) visit(v, depth + 1);
    };
    visit(parsed, 0);
  }
}

/* ------------------------------------------------------------------ */
/* Assembly                                                            */
/* ------------------------------------------------------------------ */

function toItem(raw: Raw, index: number, title: string, pageUrl: string): MediaItem {
  const kind: MediaKind = raw.kind ?? kindFromMimeOrUrl(raw.mime, raw.url) ?? "image";
  const isData = raw.url.startsWith("data:");
  const isBlob = raw.url.startsWith("blob:");
  const mime = raw.mime ?? (isData ? raw.url.slice(5).split(/[;,]/)[0] : undefined);
  const ext = raw.filenameHint
    ? raw.filenameHint.split(".").pop()!
    : extFromUrl(raw.url, extFromMime(mime, kind === "image" ? "jpg" : kind === "audio" ? "mp3" : "mp4"));
  const dims = raw.width && raw.height ? `${raw.width}x${raw.height}` : undefined;
  return {
    id: `s${index}`,
    kind,
    url: raw.url,
    filename: raw.filenameHint ?? filenameFor(title, isData || isBlob ? `${title}.${ext}` : raw.url, kind, mime),
    ext,
    mime,
    quality: dims ?? (isBlob ? "stream" : "source"),
    width: raw.width,
    height: raw.height,
    hasAudio: kind !== "image",
    hasVideo: kind === "video",
    original: raw.original ?? false,
    via: raw.via,
    referer: pageUrl,
    note: raw.note,
  };
}

/**
 * Scan a document for every piece of media it is displaying.
 * Pass `document` from a bookmarklet; the function handles same-origin iframes.
 */
export function scanDocument(doc: Document, options: ScanOptions = {}): ScanPayload {
  const opts = { ...DEFAULTS, ...options };
  const pageUrl = doc.location?.href ?? "";
  const title = (doc.title || pageUrl || "media").trim();
  const warnings: string[] = [];
  const counts: Record<string, number> = {};

  // Keyed by normalized URL so a thumbnail and its full-res twin merge.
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
    // Keep the entry that knows the most about itself.
    const area = (x: Raw) => (x.width ?? 0) * (x.height ?? 0);
    if (area(r) > area(prev)) bucket.set(key, { ...prev, ...r });
    else bucket.set(key, { ...r, ...prev });
  };

  const scanOne = (d: Document, base: string) => {
    collectImages(d, base, opts, push);
    collectBackgrounds(d, base, opts, push);
    collectMeta(d, base, push);
    collectFromJson(d, base, push);
  };

  scanOne(doc, pageUrl);

  // Same-origin iframes: embedded players and galleries live here.
  const frames = Array.from(doc.querySelectorAll("iframe, frame"));
  let blocked = 0;
  for (const f of frames) {
    try {
      const inner = (f as HTMLIFrameElement).contentDocument;
      if (inner && inner.location) scanOne(inner, inner.location.href);
      else blocked++;
    } catch {
      blocked++;
    }
  }
  if (blocked) {
    warnings.push(
      `${blocked} cross-origin iframe${blocked > 1 ? "s" : ""} could not be read from this page. Open the embedded player in its own tab and scan again.`,
    );
  }

  // Drop icons, spacers and tracking pixels — but only when we know the size.
  const sized = Array.from(bucket.values()).filter((r) => {
    if (r.kind !== "image") return true;
    if (r.width == null || r.height == null) return true;
    return r.width >= opts.minPixels || r.height >= opts.minPixels;
  });

  // Embedded JSON state is a rescue mechanism for content that never touches
  // the DOM (canvas-only renders, virtualized lists). On feed-style SPAs the
  // same state blob usually also carries prefetched data for other posts —
  // someone else's photos, entirely — with no way to tell which is which from
  // the shape alone. So once the DOM has actually shown us real media of a
  // given kind, trust that over anything JSON-only turned up for that kind.
  const kindOf = (r: Raw): MediaKind => r.kind ?? kindFromMimeOrUrl(r.mime, r.url) ?? "image";
  const isJson = (r: Raw) => r.via === "json" || r.via === "json:regex" || r.via.startsWith("json:");
  const domKinds = new Set(sized.filter((r) => !isJson(r)).map(kindOf));
  const raws = sized.filter((r) => !isJson(r) || !domKinds.has(kindOf(r)));

  // Offer the full-resolution twin alongside anything that looks resized.
  const withUpgrades: Raw[] = [];
  for (const r of raws) {
    withUpgrades.push(r);
    if (r.url.startsWith("data:") || r.url.startsWith("blob:")) continue;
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

  const items = withUpgrades
    .map((r, i) => toItem(r, i, title, pageUrl))
    .sort((a, b) => {
      const rank = (k: MediaKind) => (k === "video" ? 0 : k === "audio" ? 1 : 2);
      if (rank(a.kind) !== rank(b.kind)) return rank(a.kind) - rank(b.kind);
      return (b.width ?? 0) * (b.height ?? 0) - (a.width ?? 0) * (a.height ?? 0);
    })
    .slice(0, opts.limit);

  if (!items.length) {
    warnings.push("Nothing found in the rendered page. If the media is in a cross-origin iframe or a canvas drawn from another origin, open it directly and scan there.");
  }

  return { pageUrl, title, scannedAt: new Date().toISOString(), items, warnings, counts };
}
