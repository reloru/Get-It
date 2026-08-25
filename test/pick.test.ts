import { describe, expect, it } from "vitest";
import { pickBest, pickGrab } from "../src/extract/pick";
import type { ExtractResult, MediaItem } from "../src/shared/media";

function item(p: Partial<MediaItem>): MediaItem {
  return {
    id: p.id ?? "x", kind: p.kind ?? "video", url: p.url ?? "https://x/a.mp4",
    filename: "a.mp4", ext: p.ext ?? "mp4", quality: "q",
    hasAudio: p.hasAudio ?? true, hasVideo: p.hasVideo ?? true, original: p.original ?? false,
    ...p,
  } as MediaItem;
}
const result = (items: MediaItem[]): ExtractResult => ({ source: "t", sourceUrl: "https://x", title: "t", items });

describe("pickGrab", () => {
  it("prefers a muxed mp4 over a higher-res video-only stream", () => {
    const r = result([
      item({ id: "hi", height: 2160, hasAudio: false, ext: "mp4" }),
      item({ id: "mux", height: 1080, hasAudio: true, ext: "mp4" }),
    ]);
    expect(pickGrab(r).id).toBe("mux");
  });

  it("never hands back an m3u8 as the one file to save", () => {
    const r = result([item({ id: "hls", ext: "m3u8", height: 2160 }), item({ id: "mp4", ext: "mp4", height: 480 })]);
    expect(pickGrab(r).id).toBe("mp4");
  });

  it("skips entries that are only informational notes", () => {
    const r = result([
      item({ id: "blob", url: "blob:x", note: "MediaSource stream", height: 2160 }),
      item({ id: "real", height: 480 }),
    ]);
    expect(pickGrab(r).id).toBe("real");
  });

  it("honours prefer=audio", () => {
    const r = result([item({ id: "v" }), item({ id: "a", kind: "audio", hasVideo: false, ext: "m4a" })]);
    expect(pickGrab(r, "audio").id).toBe("a");
  });

  it("honours prefer=image", () => {
    const r = result([item({ id: "v" }), item({ id: "i", kind: "image", hasAudio: false, hasVideo: false, ext: "jpg", width: 100, height: 100 })]);
    expect(pickGrab(r, "image").id).toBe("i");
  });

  it("prefers video over image when both exist and nothing is specified", () => {
    const r = result([
      item({ id: "i", kind: "image", hasAudio: false, hasVideo: false, width: 4000, height: 3000 }),
      item({ id: "v" }),
    ]);
    expect(pickGrab(r).id).toBe("v");
  });

  it("falls back to the largest image on an image-only page", () => {
    const r = result([
      item({ id: "sm", kind: "image", hasAudio: false, hasVideo: false, width: 100, height: 100 }),
      item({ id: "lg", kind: "image", hasAudio: false, hasVideo: false, width: 4000, height: 3000 }),
    ]);
    expect(pickGrab(r).id).toBe("lg");
  });
});

describe("pickBest", () => {
  it("weights a verified original above a bigger resize", () => {
    const r = result([
      item({ id: "resize", kind: "image", hasVideo: false, hasAudio: false, width: 900, height: 900 }),
      item({ id: "orig", kind: "image", hasVideo: false, hasAudio: false, width: 800, height: 800, original: true }),
    ]);
    expect(pickBest(r, "image").id).toBe("orig");
  });
});
