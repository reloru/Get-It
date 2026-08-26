import type { ExtractResult, MediaItem, Prefer } from "../shared/media";

/** Rank items so "best" means highest real quality, not first seen. */
export function scoreItem(item: MediaItem): number {
  let n = 0;
  if (item.kind === "video") {
    n += (item.height ?? 0) * 10 + (item.fps ?? 0);
    if (item.hasAudio && item.hasVideo) n += 2500;
    if (item.ext === "mp4" || item.ext === "mov" || item.ext === "m4v") n += 120;
    // Manifests are not a file you can hand to Photos.
    if (item.ext === "m3u8" || item.ext === "mpd") n -= 5000;
  } else if (item.kind === "audio") {
    n += (item.bitrate ?? 160000) / 1000;
    if (item.ext === "m4a" || item.ext === "mp3" || item.ext === "flac") n += 40;
  } else {
    n += ((item.width ?? 0) * (item.height ?? 0)) / 1000;
    if (item.ext === "svg") n += 200; // vector: resolution independent
  }
  if (item.original) n += 500;
  // The page's own og:/twitter: tags usually name its headline media, which on
  // a broad page scan beats "whatever file is biggest". But on a link-sharing
  // site the og:image is a generated social card, not the content — so this is
  // a nudge, not an override, and it never applies to a platform extractor's
  // own result.
  if (item.via && /^meta\[(?:og|twitter):/.test(item.via) && !isSocialCard(item)) n += 300;
  if (item.size) n += Math.min(item.size / 100000, 300);
  if (item.note) n -= 10000; // blob:/MSE entries are informational, not files
  return n;
}

/** 1200x630-ish is the Open Graph card preset, not a real photo. */
function isSocialCard(item: MediaItem): boolean {
  if (item.kind !== "image" || !item.width || !item.height) return false;
  const ratio = item.width / item.height;
  return item.width >= 600 && item.width <= 1600 && ratio > 1.7 && ratio < 2.1;
}

export function pickBest(result: ExtractResult, prefer: Prefer = "auto"): MediaItem {
  const pool = prefer === "auto" ? result.items : result.items.filter((i) => i.kind === prefer);
  const list = (pool.length ? pool : result.items).filter((i) => !i.note);
  const usable = list.length ? list : result.items;
  return [...usable].sort((a, b) => scoreItem(b) - scoreItem(a))[0]!;
}

/**
 * What a one-tap shortcut should save: a single self-contained file.
 * Prefers muxed video, then the largest image, then audio.
 */
export function pickGrab(result: ExtractResult, prefer: Prefer = "auto"): MediaItem {
  const usable = result.items.filter((i) => !i.note);
  const pool = usable.length ? usable : result.items;
  const top = (list: MediaItem[]) => [...list].sort((a, b) => scoreItem(b) - scoreItem(a))[0];

  if (prefer === "audio") {
    const audio = pool.filter((i) => i.kind === "audio");
    if (audio.length) return top(audio)!;
  }
  if (prefer === "image") {
    const images = pool.filter((i) => i.kind === "image");
    if (images.length) return top(images)!;
  }
  if (prefer !== "image" && prefer !== "audio") {
    const muxed = pool.filter((i) => i.kind === "video" && i.hasAudio && i.hasVideo && i.ext !== "m3u8" && i.ext !== "mpd");
    if (muxed.length) return top(muxed)!;
  }
  if (prefer !== "video") {
    const images = pool.filter((i) => i.kind === "image");
    if (images.length) return top(images)!;
  }
  return pickBest(result, prefer);
}
