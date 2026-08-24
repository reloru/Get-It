import { ExtractError, type ExtractResult, type MediaItem } from "./types";
import { extractJsonObject, extFromMime, fetchOk, fetchText, slug, UA } from "./http";

const YT_ID = /^[a-zA-Z0-9_-]{11}$/;

export function youtubeId(url: URL): string | null {
  if (url.hostname === "youtu.be") {
    const id = url.pathname.split("/").filter(Boolean)[0];
    return id && YT_ID.test(id) ? id : null;
  }
  const v = url.searchParams.get("v");
  if (v && YT_ID.test(v)) return v;
  const parts = url.pathname.split("/").filter(Boolean);
  const kind = parts[0];
  const maybe = parts[1];
  if (
    maybe &&
    YT_ID.test(maybe) &&
    (kind === "shorts" || kind === "embed" || kind === "live" || kind === "v" || kind === "watch")
  ) {
    return maybe;
  }
  if (kind && YT_ID.test(kind)) return kind;
  return null;
}

type YtFormat = {
  itag?: number;
  url?: string;
  mimeType?: string;
  qualityLabel?: string;
  quality?: string;
  audioQuality?: string;
  width?: number;
  height?: number;
  fps?: number;
  bitrate?: number;
  averageBitrate?: number;
  contentLength?: string;
  audioSampleRate?: string;
  audioChannels?: number;
};

type PlayerResponse = {
  playabilityStatus?: { status?: string; reason?: string };
  videoDetails?: {
    title?: string;
    author?: string;
    lengthSeconds?: string;
    thumbnail?: { thumbnails?: { url: string; width?: number; height?: number }[] };
    isLiveContent?: boolean;
  };
  streamingData?: {
    formats?: YtFormat[];
    adaptiveFormats?: YtFormat[];
    hlsManifestUrl?: string;
  };
};

const CLIENTS = [
  {
    name: "ANDROID_VR",
    clientId: "28",
    ua: "com.google.android.apps.youtube.vr.oculus/1.65.10 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip",
    ctx: {
      clientName: "ANDROID_VR",
      clientVersion: "1.65.10",
      deviceMake: "Oculus",
      deviceModel: "Quest 3",
      androidSdkVersion: 32,
      osName: "Android",
      osVersion: "12L",
      hl: "en",
      gl: "US",
    },
  },
  {
    name: "ANDROID",
    clientId: "3",
    ua: "com.google.android.youtube/21.26.364 (Linux; U; Android 11) gzip",
    ctx: {
      clientName: "ANDROID",
      clientVersion: "21.26.364",
      androidSdkVersion: 30,
      hl: "en",
      gl: "US",
      osName: "Android",
      osVersion: "11",
    },
  },
  {
    name: "IOS",
    clientId: "5",
    ua: "com.google.ios.youtube/21.26.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)",
    ctx: {
      clientName: "IOS",
      clientVersion: "21.26.4",
      deviceMake: "Apple",
      deviceModel: "iPhone16,2",
      osName: "iPhone",
      osVersion: "18.3.2",
      hl: "en",
      gl: "US",
    },
  },
  {
    name: "TVHTML5",
    clientId: "7",
    ua: "Mozilla/5.0 (ChromiumStyle TV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36",
    ctx: {
      clientName: "TVHTML5",
      clientVersion: "7.20250312.16.00",
      hl: "en",
      gl: "US",
    },
  },
  {
    name: "TVHTML5_SIMPLY_EMBEDDED_PLAYER",
    clientId: "85",
    ua: "Mozilla/5.0 (ChromiumStyle TV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36",
    ctx: {
      clientName: "TVHTML5_SIMPLY_EMBEDDED_PLAYER",
      clientVersion: "2.0",
      hl: "en",
      gl: "US",
    },
    thirdParty: { embedUrl: "https://www.youtube.com/" },
  },
  {
    name: "WEB",
    clientId: "1",
    ua: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36",
    ctx: {
      clientName: "WEB",
      clientVersion: "2.20250321.01.00",
      hl: "en",
      gl: "US",
    },
  },
] as const;

type YtClient = (typeof CLIENTS)[number];

async function player(videoId: string, client: YtClient) {
  try {
    const res = await fetchOk("https://www.youtube.com/youtubei/v1/player?prettyPrint=false", {
      method: "POST",
      timeoutMs: 10000,
      headers: {
        "content-type": "application/json",
        "user-agent": client.ua,
        "x-youtube-client-name": client.clientId,
        "x-youtube-client-version": client.ctx.clientVersion,
      },
      body: JSON.stringify({
        context: {
          client: client.ctx,
          ...("thirdParty" in client ? { thirdParty: client.thirdParty } : {}),
        },
        videoId,
        contentCheckOk: true,
        racyCheckOk: true,
      }),
    });
    if (!res.ok) return null;
    return (await res.json()) as PlayerResponse;
  } catch {
    return null;
  }
}

function parseMime(mime?: string) {
  const type = mime?.split(";")[0]?.trim().toLowerCase() ?? "";
  const codecs = mime?.match(/codecs="([^"]+)"/)?.[1] ?? "";
  const hasVideo = type.startsWith("video/") || /avc1|vp9|vp09|av01|hvc1|hev1/.test(codecs);
  const hasAudio =
    type.startsWith("audio/") || /mp4a|opus|vorbis|ac-3|ec-3|flac/.test(codecs);
  return { type, codecs, hasVideo: hasVideo && !type.startsWith("audio/"), hasAudio };
}

function qualityLabel(f: YtFormat, parsed: ReturnType<typeof parseMime>) {
  if (f.qualityLabel) return f.qualityLabel;
  if (parsed.hasVideo && f.height) {
    const fps = f.fps && f.fps >= 48 ? `${f.fps}` : "";
    return `${f.height}p${fps}`;
  }
  if (parsed.hasAudio) {
    if (/AUDIO_QUALITY_HIGH/i.test(f.audioQuality ?? "")) return "audio high";
    if (/AUDIO_QUALITY_MEDIUM/i.test(f.audioQuality ?? "")) return "audio";
    if (/AUDIO_QUALITY_LOW/i.test(f.audioQuality ?? "")) return "audio low";
    return "audio";
  }
  return f.quality ?? "source";
}

async function playerFromHtml(videoId: string): Promise<PlayerResponse | null> {
  const pages = [
    `https://www.youtube.com/watch?v=${videoId}&hl=en&bpctr=9999999999&has_verified=1`,
    `https://m.youtube.com/watch?v=${videoId}&hl=en`,
    `https://www.youtube.com/embed/${videoId}`,
    `https://www.youtube-nocookie.com/embed/${videoId}`,
  ];
  for (const page of pages) {
    try {
      const { res, text } = await fetchText(page, {
        headers: {
          "user-agent": /m\.youtube/.test(page) ? UA.mobile : UA.desktop,
          accept: "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
          "accept-language": "en-US,en;q=0.9",
          "cache-control": "no-cache",
          "sec-fetch-dest": "document",
          "sec-fetch-mode": "navigate",
          "sec-fetch-site": "none",
          "upgrade-insecure-requests": "1",
          cookie: "CONSENT=YES+; SOCS=CAI",
        },
        timeoutMs: 12000,
      });
      if (res.status === 429 || res.status === 403) break;
      const data = extractJsonObject(text, "ytInitialPlayerResponse") as PlayerResponse | null;
      if (!data) continue;
      const formats = [
        ...(data.streamingData?.formats ?? []),
        ...(data.streamingData?.adaptiveFormats ?? []),
      ].filter((f) => f.url);
      if (data.playabilityStatus?.status === "OK" && formats.length) return data;
    } catch {
      /* next page */
    }
  }
  return null;
}

export async function extractYouTube(pageUrl: URL): Promise<ExtractResult> {
  const id = youtubeId(pageUrl);
  if (!id) throw new ExtractError("invalid_url", "Couldn't find a YouTube video id in that link.");

  let data: PlayerResponse | null = await playerFromHtml(id);
  const merged: YtFormat[] = [];
  const seenUrl = new Set<string>();
  const take = (next: PlayerResponse | null) => {
    const formats = [
      ...(next?.streamingData?.formats ?? []),
      ...(next?.streamingData?.adaptiveFormats ?? []),
    ].filter((f) => f.url);
    if (!formats.length) return false;
    if (!data) data = next;
    for (const f of formats) {
      if (seenUrl.has(f.url!)) continue;
      seenUrl.add(f.url!);
      merged.push(f);
    }
    return merged.some((f) => {
      const p = parseMime(f.mimeType);
      return p.hasVideo && p.hasAudio;
    });
  };
  take(data);

  const htmlMuxed = merged.some((f) => {
    const p = parseMime(f.mimeType);
    return p.hasVideo && p.hasAudio;
  });
  const clients = htmlMuxed ? CLIENTS.slice(0, 2) : CLIENTS;
  for (const client of clients) {
    const next = await player(id, client);
    const ok = next?.playabilityStatus?.status === "OK";
    if (ok) {
      const gotMuxed = take(next);
      if (gotMuxed && merged.length > 4) break;
    }
    if (!data) data = next;
  }

  if (!data) throw new ExtractError("failed", "YouTube didn't return a player response.");
  const status = data.playabilityStatus?.status;
  if (status === "LIVE_STREAM_OFFLINE" || data.videoDetails?.isLiveContent) {
    const hasVod =
      (data.streamingData?.formats?.length ?? 0) + (data.streamingData?.adaptiveFormats?.length ?? 0) >
      0;
    if (!hasVod) throw new ExtractError("live", "Live streams can't be saved until they end.");
  }
  if (status && status !== "OK") {
    const reason = data.playabilityStatus?.reason ?? status;
    if (/private|unavailable/i.test(reason)) {
      throw new ExtractError("private", reason);
    }
    if (youtubeBotBlock(status, reason)) {
      throw new ExtractError(
        "blocked",
        "YouTube is treating this network as a bot. Share the watch link again in a minute — combined video+audio shows as “with sound”.",
      );
    }
    throw new ExtractError("failed", reason);
  }

  const details = data.videoDetails ?? {};
  const title = details.title?.trim() || `YouTube ${id}`;
  const thumbs = details.thumbnail?.thumbnails ?? [];
  const thumbnail = thumbs.length
    ? thumbs.reduce((a, b) => ((a.width ?? 0) >= (b.width ?? 0) ? a : b)).url
    : undefined;

  const raw = merged.length
    ? merged
    : [
        ...(data.streamingData?.formats ?? []),
        ...(data.streamingData?.adaptiveFormats ?? []),
      ].filter((f) => f.url);

  const items: MediaItem[] = [];
  const seen = new Set<string>();
  for (const f of raw) {
    const parsed = parseMime(f.mimeType);
    const kind: MediaItem["kind"] = parsed.hasVideo ? "video" : "audio";
    const ext = extFromMime(f.mimeType, parsed.hasVideo ? "mp4" : "m4a");
    const q = qualityLabel(f, parsed);
    const key = `${kind}:${q}:${ext}:${f.height ?? 0}:${f.itag ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const muxed = parsed.hasVideo && parsed.hasAudio;
    items.push({
      id: `yt-${f.itag ?? items.length}`,
      kind,
      url: f.url!,
      filename: `${slug(title)}-${q.replace(/\s+/g, "")}.${ext}`,
      ext,
      mime: f.mimeType?.split(";")[0],
      quality: muxed ? `${q} · with sound` : parsed.hasVideo ? `${q} · video only` : q,
      width: f.width,
      height: f.height,
      bitrate: f.averageBitrate ?? f.bitrate,
      size: f.contentLength ? Number(f.contentLength) : undefined,
      fps: f.fps,
      hasAudio: parsed.hasAudio,
      hasVideo: parsed.hasVideo,
      original: true,
    });
  }

  items.sort((a, b) => score(b) - score(a));
  if (!items.length) throw new ExtractError("no_media", "No downloadable streams on this video.");

  return {
    source: "youtube",
    sourceUrl: `https://www.youtube.com/watch?v=${id}`,
    title,
    author: details.author,
    thumbnail,
    duration: details.lengthSeconds ? Number(details.lengthSeconds) : undefined,
    items,
  };
}

function youtubeBotBlock(status?: string, reason?: string) {
  const blob = `${status ?? ""} ${reason ?? ""}`;
  return /LOGIN_REQUIRED|sign in to confirm|confirm you.?re not|bot check|not a bot/i.test(blob);
}

function score(item: MediaItem) {
  let n = (item.height ?? 0) * 10 + (item.fps ?? 0);
  if (item.kind === "audio") n = (item.bitrate ?? 0) / 1000;
  if (item.hasAudio && item.hasVideo) n += 4000; // muxed first among equals for grab
  if (item.ext === "mp4" || item.ext === "m4a") n += 80;
  return n;
}
