import { describe, expect, it } from "vitest";
import { extFromMime, extFromUrl, filenameFor, kindFromMimeOrUrl, isProbablyMediaUrl, noteManifests, slug, sniffMime } from "../src/shared/media";
import type { MediaItem } from "../src/shared/media";

const bytes = (...n: number[]) => new Uint8Array(n);
const ascii = (s: string) => new Uint8Array([...s].map((c) => c.charCodeAt(0)));

describe("sniffMime", () => {
  it("identifies real media by magic bytes", () => {
    expect(sniffMime(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe("image/jpeg");
    expect(sniffMime(ascii("\x89PNG\r\n\x1a\n"))).toBe("image/png");
    expect(sniffMime(ascii("GIF89a...."))).toBe("image/gif");
    expect(sniffMime(ascii("RIFF____WEBP"))).toBe("image/webp");
    expect(sniffMime(ascii("RIFF____WAVE"))).toBe("audio/wav");
    expect(sniffMime(ascii("OggS"))).toBe("audio/ogg");
    expect(sniffMime(ascii("fLaC"))).toBe("audio/flac");
    expect(sniffMime(bytes(0x1a, 0x45, 0xdf, 0xa3))).toBe("video/webm");
    expect(sniffMime(ascii("ID3\x03"))).toBe("audio/mpeg");
    expect(sniffMime(ascii("____ftypisom"))).toBe("video/mp4");
    expect(sniffMime(ascii("____ftypqt  "))).toBe("video/quicktime");
    expect(sniffMime(ascii("____ftypM4A "))).toBe("audio/mp4");
    expect(sniffMime(ascii("____ftypavif"))).toBe("image/avif");
  });

  it("catches an HTML error page pretending to be a download", () => {
    expect(sniffMime(ascii("<!DOCTYPE html><html><body>403 Forbidden"))).toBe("text/html");
    expect(sniffMime(ascii("   <html>oops"))).toBe("text/html");
  });

  it("recognises streaming manifests", () => {
    expect(sniffMime(ascii("#EXTM3U\n#EXT-X"))).toBe("application/vnd.apple.mpegurl");
  });

  it("returns null when it cannot tell", () => {
    expect(sniffMime(bytes(1, 2, 3, 4, 5, 6, 7, 8))).toBeNull();
    expect(sniffMime(bytes(1))).toBeNull();
  });
});

describe("kind and extension detection", () => {
  it("trusts the mime type first", () => {
    expect(kindFromMimeOrUrl("audio/mpeg", "https://x/a.mp4")).toBe("audio");
    expect(kindFromMimeOrUrl("image/png; charset=binary", "https://x/a")).toBe("image");
  });
  it("falls back to the extension", () => {
    expect(kindFromMimeOrUrl(null, "https://x/a.webm")).toBe("video");
    expect(kindFromMimeOrUrl(null, "https://x/a.flac")).toBe("audio");
    expect(kindFromMimeOrUrl(null, "https://x/a.avif")).toBe("image");
  });
  it("treats HLS and DASH manifests as video", () => {
    expect(kindFromMimeOrUrl("application/vnd.apple.mpegurl", "https://x/p.m3u8")).toBe("video");
  });
  it("returns null when there is nothing to go on", () => {
    expect(kindFromMimeOrUrl(null, "https://x/page")).toBeNull();
  });
  it("does not mistake a non-media extension for media", () => {
    expect(extFromUrl("https://x/a.html", "bin")).toBe("bin");
    expect(isProbablyMediaUrl("https://x/a.pdf")).toBe(false);
    expect(isProbablyMediaUrl("https://x/a.mp4?token=1")).toBe(true);
  });
  it("maps mime types to sensible extensions", () => {
    expect(extFromMime("audio/mp4")).toBe("m4a");
    expect(extFromMime("video/quicktime")).toBe("mov");
    expect(extFromMime("image/svg+xml")).toBe("svg");
  });
});

describe("filenames", () => {
  it("prefers the real filename from the path", () => {
    expect(filenameFor("Page Title", "https://x/photos/red-barn.jpg", "image")).toBe("red-barn.jpg");
  });
  it("falls back to the title for opaque hashed paths", () => {
    expect(filenameFor("My Post", "https://x/a1b2c3d4e5f60718293a.jpg", "image")).toBe("My-Post.jpg");
  });
  it("strips characters that break filesystems", () => {
    expect(slug('a/b\\c:d*e?f"g<h>i|j')).not.toMatch(/[/\\:*?"<>|]/);
  });
  it("never produces an empty name", () => {
    expect(slug("!!!")).toBe("media");
  });
});

describe("noteManifests", () => {
  const item = (p: Partial<MediaItem>): MediaItem => ({
    id: "x", kind: "video", url: "https://x/a", filename: "a", ext: "mp4",
    quality: "q", hasAudio: true, hasVideo: true, original: false, ...p,
  });

  it("labels m3u8 and mpd, which are playlists rather than files", () => {
    const [hls, dash] = noteManifests([item({ ext: "m3u8" }), item({ ext: "mpd" })]);
    expect(hls!.note).toMatch(/manifest/i);
    expect(dash!.note).toMatch(/manifest/i);
  });

  it("leaves real files alone", () => {
    expect(noteManifests([item({ ext: "mp4" })])[0]!.note).toBeUndefined();
  });

  it("does not overwrite a more specific note", () => {
    const kept = noteManifests([item({ ext: "m3u8", note: "MediaSource stream" })]);
    expect(kept[0]!.note).toBe("MediaSource stream");
  });
});
