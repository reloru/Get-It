/**
 * Turn the resized/cropped URL a page actually displays into the original file.
 *
 * Pages almost never show you the source image. They show a CDN thumbnail.
 * Grabbing "what's on screen" literally gets you a 320px JPEG of a 4000px
 * photo, which is why a naive scraper feels broken even when it "worked".
 * Every rule below is reversible and lossless: if the upgrade 404s, the caller
 * falls back to the original URL it started with.
 */

export type Upgrade = { url: string; rule: string };

/**
 * Query parameters that authenticate the rest of the query string.
 *
 * Reddit's preview CDN, S3 presigned URLs, and most image proxies sign the
 * parameters they serve. Removing a `width=` from a signed URL does not give
 * you a bigger image, it gives you a guaranteed 403 — and one that then
 * outranks the working URL, because it looks like an "original". Any rule that
 * edits the query string has to leave signed URLs alone.
 */
const SIGNATURE_PARAM = /^(s|sig|signature|hmac|token|st|se|expires?|x-amz-signature|x-amz-credential|_nc_sig|oh|oe)$/i;

function isSigned(u: URL): boolean {
  for (const key of u.searchParams.keys()) {
    if (SIGNATURE_PARAM.test(key)) return true;
  }
  return false;
}

/** Ordered: first match wins. Each returns the upgraded URL, or null to skip. */
const RULES: Array<{ name: string; test: RegExp; apply: (u: URL) => string | null }> = [
  {
    // Wikipedia / Wikimedia Commons: /commons/thumb/a/ab/File.jpg/800px-File.jpg -> /commons/a/ab/File.jpg
    name: "wikimedia-thumb",
    test: /^upload\.wikimedia\.org$/i,
    apply: (u) => {
      const m = u.pathname.match(/^(.*)\/thumb\/([0-9a-f])\/([0-9a-f]{2})\/([^/]+)\/[^/]+$/i);
      if (!m) return null;
      // Thumbs of PDFs/videos are real renders; the "original" is not an image.
      if (/\.(pdf|djvu|ogv|webm|tif|tiff)$/i.test(m[4]!)) return null;
      return `${u.origin}${m[1]}/${m[2]}/${m[3]}/${m[4]}`;
    },
  },
  {
    // Twitter/X: ?format=jpg&name=small -> name=orig
    name: "twimg-orig",
    test: /(^|\.)twimg\.com$/i,
    apply: (u) => {
      const n = new URL(u.toString());
      if (n.searchParams.has("name")) {
        if (n.searchParams.get("name") === "orig") return null;
        n.searchParams.set("name", "orig");
        return n.toString();
      }
      const m = n.pathname.match(/^(.*?)(?::(?:thumb|small|medium|large|orig))$/);
      if (m) return `${n.origin}${m[1]}?format=jpg&name=orig`;
      if (/\/media\//.test(n.pathname)) {
        n.searchParams.set("name", "orig");
        return n.toString();
      }
      return null;
    },
  },
  {
    // Reddit preview CDN -> i.redd.it original
    name: "redd-preview",
    test: /^(preview|external-preview)\.redd\.it$/i,
    apply: (u) => {
      const id = u.pathname.replace(/^\//, "").split("?")[0]!;
      if (!/^[a-z0-9]+\.(jpg|jpeg|png|gif|webp)$/i.test(id)) return null;
      return `https://i.redd.it/${id}`;
    },
  },
  {
    // Instagram/Facebook CDN: strip the resize/crop stanza from the path params
    name: "fbcdn-full",
    test: /(^|\.)(cdninstagram\.com|fbcdn\.net)$/i,
    apply: (u) => {
      const n = new URL(u.toString());
      let touched = false;
      for (const k of ["stp", "_nc_sid", "efg"]) {
        if (n.searchParams.has(k)) {
          n.searchParams.delete(k);
          touched = true;
        }
      }
      return touched ? n.toString() : null;
    },
  },
  {
    // WordPress / Jetpack Photon: ?w=300&h=200&resize=... -> drop sizing
    name: "wp-photon",
    test: /(^|\.)(wp\.com|files\.wordpress\.com)$|\/wp-content\//i,
    apply: (u) => {
      if (isSigned(u)) return null;
      const n = new URL(u.toString());
      let touched = false;
      for (const k of ["w", "h", "resize", "fit", "crop", "quality", "strip", "ssl", "zoom"]) {
        if (n.searchParams.has(k)) {
          n.searchParams.delete(k);
          touched = true;
        }
      }
      // WordPress also bakes -1024x768 into the filename.
      const m = n.pathname.match(/^(.*)-\d{2,5}x\d{2,5}(\.[a-z0-9]{2,5})$/i);
      if (m) {
        n.pathname = `${m[1]}${m[2]}`;
        touched = true;
      }
      return touched ? n.toString() : null;
    },
  },
  {
    // Shopify: file_400x400.jpg / _1024x.jpg -> file.jpg
    name: "shopify-size",
    test: /(^|\.)(shopify\.com|shopifycdn\.com|myshopify\.com)$/i,
    apply: (u) => {
      if (isSigned(u)) return null;
      const n = new URL(u.toString());
      const m = n.pathname.match(/^(.*?)_(?:\d{2,5}x\d{0,5}|x\d{2,5}|\d{2,5}x)(?:@\dx)?(\.[a-z0-9]{2,5})$/i);
      if (!m) return null;
      n.pathname = `${m[1]}${m[2]}`;
      n.searchParams.delete("width");
      n.searchParams.delete("height");
      return n.toString();
    },
  },
  {
    // Cloudinary: /upload/w_300,h_200,c_fill/v123/... -> /upload/v123/...
    name: "cloudinary",
    test: /(^|\.)cloudinary\.com$|\/image\/upload\//i,
    apply: (u) => {
      const m = u.pathname.match(/^(.*\/upload)\/([^/]*(?:[wh]_\d+|c_[a-z]+|q_[a-z0-9]+)[^/]*)\/(.*)$/i);
      if (!m) return null;
      return `${u.origin}${m[1]}/${m[3]}${u.search}`;
    },
  },
  {
    // Substack / Imgproxy style: /https%3A%2F%2F...  nested original
    name: "nested-encoded",
    test: /(^|\.)(substackcdn\.com|substack-post-media\.s3\.amazonaws\.com)$|\/image\/fetch\//i,
    apply: (u) => {
      const m = u.pathname.match(/(https?%3A%2F%2F[^/]+)$/i) || u.pathname.match(/\/(https?:\/\/.+)$/i);
      if (!m) return null;
      try {
        const inner = decodeURIComponent(m[1]!);
        const parsed = new URL(inner);
        return parsed.toString();
      } catch {
        return null;
      }
    },
  },
  {
    // YouTube thumbnails: hqdefault/mqdefault -> maxresdefault
    name: "ytimg-maxres",
    test: /(^|\.)ytimg\.com$/i,
    apply: (u) => {
      const m = u.pathname.match(/^(.*)\/(?:default|mqdefault|hqdefault|sddefault|hq720)\.(jpg|webp)$/i);
      if (!m) return null;
      return `${u.origin}${m[1]}/maxresdefault.${m[2]}`;
    },
  },
  {
    // Generic: obvious resize query params on any host.
    name: "generic-resize-query",
    test: /./,
    apply: (u) => {
      if (isSigned(u)) return null;
      const n = new URL(u.toString());
      const drop = ["width", "height", "w", "h", "size", "resize", "fit", "quality", "q", "dpr", "format_quality"];
      let touched = false;
      for (const k of drop) {
        const v = n.searchParams.get(k);
        // Only strip when it looks like a pixel/quality knob, never an id or a token.
        if (v !== null && /^\d{1,4}$/.test(v)) {
          n.searchParams.delete(k);
          touched = true;
        }
      }
      return touched ? n.toString() : null;
    },
  },
];

/**
 * Return candidate full-resolution URLs for `raw`, best first.
 * The caller should try them in order and keep the first that fetches.
 */
export function upgradeCandidates(raw: string): Upgrade[] {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return [];
  }
  const host = u.hostname.replace(/^www\./, "");
  const out: Upgrade[] = [];
  for (const rule of RULES) {
    if (!rule.test.test(host) && !rule.test.test(u.pathname)) continue;
    let next: string | null = null;
    try {
      next = rule.apply(u);
    } catch {
      next = null;
    }
    if (next && next !== raw && !out.some((o) => o.url === next)) {
      out.push({ url: next, rule: rule.name });
    }
  }
  return out;
}

/** Strip cache-busting/session noise so two URLs for the same file collapse. */
export function normalizeForDedupe(raw: string): string {
  try {
    const u = new URL(raw);
    u.hash = "";
    const noise = [
      "_nc_cat", "_nc_ohc", "_nc_ht", "_nc_gid", "oh", "oe", "ccb", "ig_cache_key",
      "se", "sh", "__cft__", "__tn__", "s", "t", "v", "cb", "cachebust", "_",
      "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content",
    ];
    for (const k of noise) u.searchParams.delete(k);
    // Trailing slash and default ports don't change identity.
    return u.toString().replace(/\/$/, "");
  } catch {
    return raw;
  }
}
