/**
 * Media primitives shared by the in-page scanner and the server-side extractor.
 * This file must stay dependency-free and DOM-free so it can run in a Worker,
 * in a browser page, and under Node in tests.
 */

export type MediaKind = "video" | "audio" | "image";

export type MediaItem = {
  id: string;
  kind: MediaKind;
  url: string;
  filename: string;
  ext: string;
  mime?: string;
  /** Human label: "1920x1080", "source", "poster", "displayed". */
  quality: string;
  width?: number;
  height?: number;
  bitrate?: number;
  size?: number;
  fps?: number;
  hasAudio: boolean;
  hasVideo: boolean;
  /** True when we believe this is the source file rather than a resize/transcode. */
  original: boolean;
  /** Where in the page/response this came from, for debugging a miss. */
  via?: string;
  /** Page URL to send as Referer when fetching this. */
  referer?: string;
  /** Set when the media cannot be fetched by URL alone (MSE/blob/DRM). */
  note?: string;
};

export type ExtractResult = {
  source: string;
  sourceUrl: string;
  title: string;
  author?: string;
  thumbnail?: string;
  duration?: number;
  items: MediaItem[];
  /** Non-fatal notes: things we saw but could not turn into a file. */
  warnings?: string[];
};

export type ExtractErrorCode =
  | "invalid_url"
  | "unsupported"
  | "not_found"
  | "blocked"
  | "no_media"
  | "live"
  | "private"
  | "upstream"
  | "failed";

export class ExtractError extends Error {
  code: ExtractErrorCode;
  /** Optional hint the UI shows underneath the message. */
  hint?: string;
  constructor(code: ExtractErrorCode, message: string, hint?: string) {
    super(message);
    this.name = "ExtractError";
    this.code = code;
    this.hint = hint;
  }
}

export type Prefer = "auto" | "video" | "audio" | "image";

const IMAGE_EXT = /^(jpg|jpeg|png|webp|gif|avif|bmp|tif|tiff|heic|heif|svg|ico)$/i;
const AUDIO_EXT = /^(mp3|m4a|aac|wav|flac|ogg|oga|opus|weba|aiff|alac)$/i;
const VIDEO_EXT = /^(mp4|m4v|mov|webm|mkv|avi|flv|ts|m3u8|mpd|3gp|ogv)$/i;

export const MEDIA_EXT_RE =
  /\.(jpe?g|png|webp|gif|avif|bmp|tiff?|heic|heif|svg|ico|mp4|m4v|mov|webm|mkv|avi|flv|ogv|3gp|mp3|m4a|aac|wav|flac|ogg|oga|opus|weba)(\?|#|$)/i;

export function isProbablyMediaUrl(url: string): boolean {
  return MEDIA_EXT_RE.test(url);
}

const MIME_TO_EXT: Record<string, string> = {
  "video/mp4": "mp4",
  "video/webm": "webm",
  "video/quicktime": "mov",
  "video/x-matroska": "mkv",
  "video/mp2t": "ts",
  "video/ogg": "ogv",
  "application/vnd.apple.mpegurl": "m3u8",
  "application/x-mpegurl": "m3u8",
  "application/dash+xml": "mpd",
  "audio/mpeg": "mp3",
  "audio/mp3": "mp3",
  "audio/mp4": "m4a",
  "audio/x-m4a": "m4a",
  "audio/aac": "aac",
  "audio/webm": "weba",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/flac": "flac",
  "audio/x-flac": "flac",
  "audio/ogg": "ogg",
  "audio/opus": "opus",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/avif": "avif",
  "image/svg+xml": "svg",
  "image/heic": "heic",
  "image/heif": "heif",
  "image/bmp": "bmp",
  "image/tiff": "tif",
  "image/x-icon": "ico",
  "image/vnd.microsoft.icon": "ico",
};

export function baseMime(mime?: string | null): string {
  return (mime ?? "").split(";")[0]!.trim().toLowerCase();
}

export function extFromMime(mime?: string | null, fallback = "bin"): string {
  return MIME_TO_EXT[baseMime(mime)] ?? fallback;
}

export function extFromUrl(url: string, fallback = "bin"): string {
  try {
    const path = new URL(url, "https://x.invalid").pathname;
    const m = path.match(/\.([a-z0-9]{2,5})$/i);
    if (m && (IMAGE_EXT.test(m[1]!) || AUDIO_EXT.test(m[1]!) || VIDEO_EXT.test(m[1]!))) {
      return m[1]!.toLowerCase();
    }
  } catch {
    /* fall through */
  }
  const m = url.match(/\.([a-z0-9]{2,5})(?:\?|#|$)/i);
  if (m && (IMAGE_EXT.test(m[1]!) || AUDIO_EXT.test(m[1]!) || VIDEO_EXT.test(m[1]!))) {
    return m[1]!.toLowerCase();
  }
  return fallback;
}

export function kindFromMimeOrUrl(mime: string | null | undefined, url: string): MediaKind | null {
  const m = baseMime(mime);
  if (m.startsWith("audio/")) return "audio";
  if (m.startsWith("image/")) return "image";
  if (m.startsWith("video/")) return "video";
  if (m === "application/vnd.apple.mpegurl" || m === "application/x-mpegurl" || m === "application/dash+xml") {
    return "video";
  }
  const ext = extFromUrl(url, "");
  if (IMAGE_EXT.test(ext)) return "image";
  if (AUDIO_EXT.test(ext)) return "audio";
  if (VIDEO_EXT.test(ext)) return "video";
  return null;
}

export function slug(input: string, max = 72): string {
  const cleaned = input
    .normalize("NFKD")
    .replace(/[^\w\s.-]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
  return cleaned.replace(/\s/g, "-").replace(/-+/g, "-").replace(/^[-.]+|[-.]+$/g, "") || "media";
}

export function filenameFor(title: string, url: string, kind: MediaKind, mime?: string | null): string {
  const fallback = kind === "image" ? "jpg" : kind === "audio" ? "mp3" : "mp4";
  const ext = extFromUrl(url, extFromMime(mime, fallback));
  let stem = "";
  try {
    const last = decodeURIComponent(new URL(url, "https://x.invalid").pathname.split("/").pop() || "");
    stem = last.replace(/\.[a-z0-9]{2,5}$/i, "");
  } catch {
    /* ignore */
  }
  if (!stem || stem.length < 3 || /^[0-9a-f]{16,}$/i.test(stem)) stem = title;
  return `${slug(stem)}.${ext}`;
}

/** Magic-byte sniffing, so we never hand back an HTML error page named ".mp4". */
export function sniffMime(head: Uint8Array): string | null {
  const b = head;
  const ascii = (n: number) => String.fromCharCode(...b.slice(0, n));
  if (b.length < 4) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (ascii(8) === "\x89PNG\r\n\x1a\n") return "image/png";
  if (ascii(6) === "GIF87a" || ascii(6) === "GIF89a") return "image/gif";
  if (ascii(4) === "RIFF" && ascii(12).slice(8) === "WEBP") return "image/webp";
  if (ascii(4) === "RIFF" && ascii(12).slice(8) === "WAVE") return "audio/wav";
  if (ascii(4) === "OggS") return "audio/ogg";
  if (ascii(4) === "fLaC") return "audio/flac";
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return "video/webm";
  if (ascii(3) === "ID3" || (b[0] === 0xff && (b[1]! & 0xe0) === 0xe0)) return "audio/mpeg";
  if (b.length >= 12 && ascii(12).slice(4, 8) === "ftyp") {
    const brand = ascii(12).slice(8, 12);
    if (brand === "qt  ") return "video/quicktime";
    if (/^(M4A|M4B)/.test(brand)) return "audio/mp4";
    if (/^(avif|avis)/.test(brand)) return "image/avif";
    if (/^(heic|heix|hevc|mif1)/.test(brand)) return "image/heic";
    return "video/mp4";
  }
  const text = ascii(Math.min(b.length, 512)).trimStart().toLowerCase();
  if (text.startsWith("<!doctype html") || text.startsWith("<html")) return "text/html";
  if (text.startsWith("#extm3u")) return "application/vnd.apple.mpegurl";
  if (text.startsWith("<?xml") && text.includes("<mpd")) return "application/dash+xml";
  if (text.startsWith("<svg") || (text.startsWith("<?xml") && text.includes("<svg"))) return "image/svg+xml";
  return null;
}

/**
 * A .m3u8 or .mpd is a playlist of segments, not something you can hand to
 * Photos. Joining it needs ffmpeg, which a Worker does not have — so label it
 * rather than offering it as the download and letting it save as junk.
 */
export function noteManifests(items: MediaItem[]): MediaItem[] {
  return items.map((item) =>
    item.note || (item.ext !== "m3u8" && item.ext !== "mpd")
      ? item
      : {
          ...item,
          note: "Streaming manifest, not a file — it lists segments that need ffmpeg to join into something playable.",
        },
  );
}
