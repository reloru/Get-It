/**
 * Entry point for the iOS Shortcuts action "Run JavaScript on Web Page".
 *
 * That action runs this code inside the Safari page you are looking at, with
 * your session and the rendered DOM — the same vantage point the bookmarklet
 * has, reached without installing anything. Shortcuts hands the return value
 * to the next action, so this returns a dictionary rather than drawing UI.
 *
 * Shortcuts requires calling the injected `completion()` exactly once.
 */

import { pickGrab } from "../extract/pick";
import type { ExtractResult, MediaItem } from "../shared/media";
import { scanDocument } from "./scan";

declare function completion(result: unknown): void;

/** What the shortcut's next action receives. */
export type ShortcutPayload = {
  title: string;
  pageUrl: string;
  count: number;
  /** Every fetchable media URL, newest-quality first — for Repeat With Each. */
  urls: string[];
  /** The single best file, if you only want one. */
  best: string;
  bestFilename: string;
  bestKind: string;
  images: string[];
  videos: string[];
  audio: string[];
  /** Full records, if you want dimensions or filenames in the shortcut. */
  items: Array<Pick<MediaItem, "url" | "kind" | "filename" | "ext" | "quality" | "width" | "height" | "via">>;
  /** How many items came from each detector — img, css:backgroundImage, json, etc. Diagnostic. */
  counts: Record<string, number>;
  notes: string[];
};

export function buildPayload(): ShortcutPayload {
  // Only what is actually on screen right now — this is the phone version of
  // "what I have on my screen", not an inventory of everything the page has
  // ever loaded. Off-screen preload (a swipe-neighbor post, a hidden carousel
  // slide queued behind the current one) rides along with the visible content
  // on some sites and there is no reliable way to tell those apart once they
  // are unmounted-but-cached; excluding hidden elements entirely is the safe
  // side of that trade.
  const scan = scanDocument(document, { limit: 300, includeHidden: false });

  // data: and blob: entries (inline SVG, canvas exports, MediaSource streams)
  // cannot be fetched by URL from Shortcuts, and a base64 payload would bloat
  // the dictionary. Report them in notes instead of shipping them.
  const fetchable = scan.items.filter((i) => /^https?:/i.test(i.url) && !i.note);
  const skipped = scan.items.length - fetchable.length;

  const notes = [...scan.warnings];
  if (skipped > 0) {
    notes.push(
      `${skipped} item${skipped > 1 ? "s" : ""} skipped: inline graphics or streamed video that have no downloadable URL. Use the bookmarklet on a desktop browser for those.`,
    );
  }

  const asResult: ExtractResult = {
    source: "in-page",
    sourceUrl: scan.pageUrl,
    title: scan.title,
    items: fetchable,
  };
  const best = fetchable.length ? pickGrab(asResult) : null;

  const byKind = (k: string) => fetchable.filter((i) => i.kind === k).map((i) => i.url);

  return {
    title: scan.title,
    pageUrl: scan.pageUrl,
    count: fetchable.length,
    urls: fetchable.map((i) => i.url),
    best: best?.url ?? "",
    bestFilename: best?.filename ?? "",
    bestKind: best?.kind ?? "",
    images: byKind("image"),
    videos: byKind("video"),
    audio: byKind("audio"),
    items: fetchable.map((i) => ({
      url: i.url,
      kind: i.kind,
      filename: i.filename,
      ext: i.ext,
      quality: i.quality,
      width: i.width,
      height: i.height,
      via: i.via,
    })),
    counts: scan.counts,
    notes,
  };
}

try {
  completion(buildPayload());
} catch (err) {
  completion({
    title: "",
    pageUrl: location.href,
    count: 0,
    urls: [],
    best: "",
    bestFilename: "",
    bestKind: "",
    images: [],
    videos: [],
    audio: [],
    items: [],
    counts: {},
    notes: [`Scan failed: ${err instanceof Error ? err.message : String(err)}`],
  });
}
