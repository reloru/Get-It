/** Dependency-free HTML primitives shared by the server extractor and tests. */

const ATTR = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g;

export function decodeEntities(str: string): string {
  return str
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => safeCode(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => safeCode(Number(d)))
    .replace(/&nbsp;/gi, " ")
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&#39;/g, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&amp;/gi, "&");
}

function safeCode(n: number) {
  return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "";
}

/** Parse the attributes out of a single start tag. */
export function attrs(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  ATTR.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = ATTR.exec(tag))) {
    out[m[1]!.toLowerCase()] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? "");
  }
  return out;
}

export function metaTags(html: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
    const a = attrs(m[0]);
    const key = (a.property || a.name || a.itemprop || "").toLowerCase();
    if (key && a.content && !(key in out)) out[key] = a.content;
  }
  const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1];
  if (title) out["__title"] = decodeEntities(title.trim());
  return out;
}

export function jsonLdBlocks(html: string): unknown[] {
  const blocks: unknown[] = [];
  for (const m of html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      blocks.push(JSON.parse(m[1]!));
    } catch {
      /* ignore malformed */
    }
  }
  return blocks;
}

export type SrcsetCandidate = { url: string; width?: number; density?: number };

/**
 * Parse a srcset per the HTML spec's algorithm rather than splitting on commas.
 * Commas are legal inside URLs (Cloudinary transformations use them), so the
 * naive split silently mangles them. A candidate URL is a run of non-whitespace
 * characters; descriptors follow it up to the next comma.
 */
export function parseSrcset(srcset: string): SrcsetCandidate[] {
  const s = String(srcset ?? "");
  const out: SrcsetCandidate[] = [];
  let i = 0;
  const isWs = (c: string) => c === " " || c === "\t" || c === "\n" || c === "\r" || c === "\f";

  while (i < s.length) {
    while (i < s.length && (isWs(s[i]!) || s[i] === ",")) i++;
    if (i >= s.length) break;

    const start = i;
    while (i < s.length && !isWs(s[i]!)) i++;
    let url = s.slice(start, i);

    let descriptor = "";
    if (url.endsWith(",")) {
      // Trailing comma terminates the candidate: no descriptor follows.
      url = url.replace(/,+$/, "");
    } else {
      while (i < s.length && isWs(s[i]!)) i++;
      const dStart = i;
      while (i < s.length && s[i] !== ",") i++;
      descriptor = s.slice(dStart, i).trim();
      i++; // step past the comma
    }
    if (!url) continue;

    const candidate: SrcsetCandidate = { url };
    for (const token of descriptor.split(/\s+/).filter(Boolean)) {
      const w = token.match(/^(\d+(?:\.\d+)?)w$/i);
      const x = token.match(/^(\d+(?:\.\d+)?)x$/i);
      if (w) candidate.width = Number(w[1]);
      else if (x) candidate.density = Number(x[1]);
    }
    out.push(candidate);
  }
  return out;
}
