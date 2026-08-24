import type { ExtractResult, MediaItem, Prefer } from "./types";

export function scoreItem(item: MediaItem) {
  let n = 0;
  if (item.kind === "video") {
    n += (item.height ?? 0) * 10 + (item.fps ?? 0);
    if (item.hasAudio && item.hasVideo) n += 2500;
    if (item.ext === "mp4" || item.ext === "mov" || item.ext === "m4v") n += 120;
  } else if (item.kind === "audio") {
    n += (item.bitrate ?? 160000) / 1000;
    if (item.ext === "m4a" || item.ext === "mp3") n += 40;
  } else {
    n += (item.width ?? 0) * (item.height ?? 0) / 1000;
  }
  if (item.original) n += 50;
  return n;
}

export function pickBest(result: ExtractResult, prefer: Prefer = "auto"): MediaItem {
  const pool = result.items.filter((item) => {
    if (prefer === "auto") return true;
    return item.kind === prefer;
  });
  const list = pool.length ? pool : result.items;
  return [...list].sort((a, b) => scoreItem(b) - scoreItem(a))[0]!;
}

export function pickGrab(result: ExtractResult, prefer: Prefer = "auto"): MediaItem {
  if (prefer === "audio") {
    const audio = result.items.filter((i) => i.kind === "audio" || (i.hasAudio && !i.hasVideo));
    if (audio.length) return [...audio].sort((a, b) => scoreItem(b) - scoreItem(a))[0]!;
  }
  if (prefer === "image") {
    const images = result.items.filter((i) => i.kind === "image");
    if (images.length) return [...images].sort((a, b) => scoreItem(b) - scoreItem(a))[0]!;
  }
  const muxed = result.items.filter((i) => i.kind === "video" && i.hasAudio && i.hasVideo && i.ext !== "m3u8");
  if (muxed.length) return [...muxed].sort((a, b) => scoreItem(b) - scoreItem(a))[0]!;
  const images = result.items.filter((i) => i.kind === "image");
  if (images.length && prefer !== "video") {
    return [...images].sort((a, b) => scoreItem(b) - scoreItem(a))[0]!;
  }
  return pickBest(result, prefer);
}
