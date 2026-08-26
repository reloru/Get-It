import { ExtractError, type ExtractResult, type MediaItem } from "./types";
import { fetchBest, fetchJson, slug } from "./http";
import { scanHtml } from "./page";

type RedditPost = {
  title?: string;
  author?: string;
  url?: string;
  permalink?: string;
  is_video?: boolean;
  domain?: string;
  preview?: {
    images?: {
      source?: { url?: string; width?: number; height?: number };
      variants?: { gif?: { source?: { url?: string } }; mp4?: { source?: { url?: string } } };
    }[];
    reddit_video_preview?: RedditVideo;
  };
  media?: { reddit_video?: RedditVideo };
  secure_media?: { reddit_video?: RedditVideo };
  gallery_data?: { items?: { media_id: string }[] };
  media_metadata?: Record<
    string,
    { m?: string; s?: { u?: string; gif?: string; mp4?: string; x?: number; y?: number } }
  >;
};

type RedditVideo = {
  fallback_url?: string;
  dash_url?: string;
  hls_url?: string;
  width?: number;
  height?: number;
  duration?: number;
  has_audio?: boolean;
};

type Listing = { data?: { children?: { data?: RedditPost }[] } };

export async function extractReddit(pageUrl: URL): Promise<ExtractResult> {
  if (pageUrl.hostname.endsWith("redd.it") && !pageUrl.hostname.includes("reddit")) {
    if (pageUrl.hostname === "i.redd.it") {
      const name = pageUrl.pathname.split("/").pop() || "image.jpg";
      return {
        source: "reddit",
        sourceUrl: pageUrl.toString(),
        title: name,
        items: [
          {
            id: "rd-direct",
            kind: "image",
            url: pageUrl.toString(),
            filename: name,
            ext: name.split(".").pop() || "jpg",
            quality: "original",
            hasAudio: false,
            hasVideo: false,
            original: true,
          },
        ],
      };
    }
  }

  const permalink = pageUrl.pathname.replace(/\/$/, "");
  const candidates = [
    `https://old.reddit.com${permalink}.json`,
    `https://www.reddit.com${permalink}.json`,
  ];

  let post: RedditPost | null = null;
  for (const candidate of candidates) {
    try {
      const { res, json } = await fetchJson<Listing[] | Listing>(candidate, {
        headers: {
          "user-agent": "GetIt/1.0 (personal media fetcher)",
          accept: "application/json",
        },
      });
      if (!res.ok) continue;
      const listing = Array.isArray(json) ? json[0] : json;
      post = listing?.data?.children?.[0]?.data ?? null;
      if (post) break;
    } catch {
      /* next */
    }
  }

  if (!post) {
    // v.redd.it without a permalink: try DASH files directly
    if (pageUrl.hostname === "v.redd.it") {
      return vredditDirect(pageUrl);
    }
    // Reddit 403s its own .json API for datacenter IPs, but old.reddit still
    // serves complete server-rendered HTML. Scan that instead of giving up.
    return oldRedditFallback(pageUrl, permalink);
  }

  const title = post.title?.trim() || "Reddit";
  const items: MediaItem[] = [];
  const video = post.secure_media?.reddit_video ?? post.media?.reddit_video ?? post.preview?.reddit_video_preview;

  if (video?.fallback_url) {
    items.push({
      id: "rd-video",
      kind: "video",
      url: video.fallback_url,
      filename: `${slug(title)}-${video.height ?? "video"}.mp4`,
      ext: "mp4",
      quality: video.height ? `${video.height}p` : "source",
      width: video.width,
      height: video.height,
      hasAudio: Boolean(video.has_audio),
      hasVideo: true,
      original: true,
    });
    const audio = video.fallback_url.replace(/DASH_\d+(\.mp4)?/, "DASH_AUDIO_128.mp4");
    if (audio !== video.fallback_url) {
      items.push({
        id: "rd-audio",
        kind: "audio",
        url: audio,
        filename: `${slug(title)}-audio.m4a`,
        ext: "m4a",
        quality: "audio",
        hasAudio: true,
        hasVideo: false,
        original: true,
      });
    }
  }

  if (post.gallery_data?.items && post.media_metadata) {
    for (const item of post.gallery_data.items) {
      const meta = post.media_metadata[item.media_id];
      const url = decode(meta?.s?.u || meta?.s?.gif || meta?.s?.mp4);
      if (!url) continue;
      const isGif = Boolean(meta?.s?.gif) || meta?.m === "image/gif";
      const isVid = Boolean(meta?.s?.mp4);
      items.push({
        id: `rd-${item.media_id}`,
        kind: isVid ? "video" : "image",
        url,
        filename: `${slug(title)}-${item.media_id}.${isVid ? "mp4" : isGif ? "gif" : "jpg"}`,
        ext: isVid ? "mp4" : isGif ? "gif" : "jpg",
        quality: "original",
        width: meta?.s?.x,
        height: meta?.s?.y,
        hasAudio: false,
        hasVideo: isVid,
        original: true,
      });
    }
  }

  const previewMp4 = decode(post.preview?.images?.[0]?.variants?.mp4?.source?.url);
  const previewGif = decode(post.preview?.images?.[0]?.variants?.gif?.source?.url);
  const previewStill = decode(post.preview?.images?.[0]?.source?.url);
  if (previewMp4 && !items.some((i) => i.kind === "video")) {
    items.push({
      id: "rd-preview-mp4",
      kind: "video",
      url: previewMp4,
      filename: `${slug(title)}.mp4`,
      ext: "mp4",
      quality: "source",
      hasAudio: false,
      hasVideo: true,
      original: true,
    });
  }
  if (previewGif && items.length === 0) {
    items.push({
      id: "rd-gif",
      kind: "image",
      url: previewGif,
      filename: `${slug(title)}.gif`,
      ext: "gif",
      quality: "original",
      hasAudio: false,
      hasVideo: false,
      original: true,
    });
  }

  if (post.url && /\.(jpg|jpeg|png|webp|gif)(\?|$)/i.test(post.url)) {
    if (!items.some((i) => i.url === post.url)) {
      items.push({
        id: "rd-url",
        kind: "image",
        url: post.url,
        filename: `${slug(title)}.${post.url.split(".").pop()?.split("?")[0] ?? "jpg"}`,
        ext: post.url.split(".").pop()?.split("?")[0] ?? "jpg",
        quality: "original",
        hasAudio: false,
        hasVideo: false,
        original: true,
      });
    }
  }

  if (previewStill && items.length === 0) {
    items.push({
      id: "rd-still",
      kind: "image",
      url: previewStill,
      filename: `${slug(title)}.jpg`,
      ext: "jpg",
      quality: "original",
      hasAudio: false,
      hasVideo: false,
      original: true,
    });
  }

  if (!items.length) {
    throw new ExtractError("no_media", "That Reddit post doesn't have downloadable media.");
  }

  return {
    source: "reddit",
    sourceUrl: post.permalink ? `https://www.reddit.com${post.permalink}` : pageUrl.toString(),
    title,
    author: post.author ? `u/${post.author}` : undefined,
    thumbnail: previewStill,
    duration: video?.duration,
    items,
  };
}

function decode(url?: string) {
  return url ? url.replace(/&amp;/g, "&") : undefined;
}

async function vredditDirect(url: URL): Promise<ExtractResult> {
  const base = url.toString().replace(/\/$/, "");
  const heights = [1080, 720, 480, 360, 240];
  const items: MediaItem[] = heights.map((h) => ({
    id: `rd-${h}`,
    kind: "video" as const,
    url: `${base}/DASH_${h}.mp4`,
    filename: `reddit-${h}p.mp4`,
    ext: "mp4",
    quality: `${h}p`,
    height: h,
    hasAudio: false,
    hasVideo: true,
    original: true,
  }));
  items.push({
    id: "rd-audio",
    kind: "audio",
    url: `${base}/DASH_AUDIO_128.mp4`,
    filename: "reddit-audio.m4a",
    ext: "m4a",
    quality: "audio",
    hasAudio: true,
    hasVideo: false,
    original: true,
  });
  return {
    source: "reddit",
    sourceUrl: url.toString(),
    title: "Reddit video",
    items,
  };
}


/** Server-rendered old.reddit HTML: the reliable path when the API refuses. */
async function oldRedditFallback(pageUrl: URL, permalink: string): Promise<ExtractResult> {
  const target = `https://old.reddit.com${permalink}`;
  let html: string;
  let finalUrl: string;
  try {
    const best = await fetchBest(target);
    if (best.status >= 400) throw new Error(String(best.status));
    html = best.text;
    finalUrl = best.finalUrl;
  } catch {
    throw new ExtractError(
      "blocked",
      "Reddit refused both its JSON API and old.reddit from this server.",
      "Run the Get It bookmarklet on the post in your browser instead.",
    );
  }

  const { items, meta } = scanHtml(html, finalUrl);
  // Comment threads carry hundreds of avatars and award icons; the post's own
  // media lives on i.redd.it / v.redd.it / preview.redd.it.
  const media = items.filter((i) => /(^|\.)(i|v|preview|external-preview)\.redd\.it$/.test(hostOf(i.url)));
  const chosen = media.length ? media : items;
  if (!chosen.length) {
    throw new ExtractError("no_media", "No media found on that Reddit post.");
  }
  return {
    source: "reddit",
    sourceUrl: pageUrl.toString(),
    title: (meta["og:title"] || meta["__title"] || "Reddit").replace(/\s*:\s*r\/\w+.*$/, "").trim() || "Reddit",
    author: meta["og:site_name"],
    items: chosen,
  };
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
}
