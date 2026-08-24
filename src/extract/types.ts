export type MediaKind = "video" | "audio" | "image";

export type MediaItem = {
  id: string;
  kind: MediaKind;
  url: string;
  filename: string;
  ext: string;
  mime?: string;
  quality: string;
  width?: number;
  height?: number;
  bitrate?: number;
  size?: number;
  fps?: number;
  hasAudio: boolean;
  hasVideo: boolean;
  /** True when this is the source file, not a transcode. */
  original: boolean;
};

export type ExtractResult = {
  source: string;
  sourceUrl: string;
  title: string;
  author?: string;
  thumbnail?: string;
  duration?: number;
  items: MediaItem[];
};

export type ExtractErrorCode =
  | "invalid_url"
  | "unsupported"
  | "not_found"
  | "blocked"
  | "no_media"
  | "live"
  | "private"
  | "failed";

export class ExtractError extends Error {
  code: ExtractErrorCode;
  constructor(code: ExtractErrorCode, message: string) {
    super(message);
    this.name = "ExtractError";
    this.code = code;
  }
}

export type Prefer = "auto" | "video" | "audio" | "image";
