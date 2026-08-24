import { ExtractError, type ExtractResult, type MediaItem } from "./types";
import { extFromUrl, fetchJson, fetchText, slug, UA } from "./http";

export function tweetId(url: URL): string | null {
  const m = url.pathname.match(/\/status(?:es)?\/(\d+)/);
  if (m) return m[1]!;
  if (/^\d+$/.test(url.pathname.slice(1))) return url.pathname.slice(1);
  return url.searchParams.get("id");
}

function syndicationToken(id: string) {
  return ((Number(id) / 1e15) * Math.PI).toString(36).replace(/(0+|\.)/g, "");
}

type FxMedia = {
  type?: string;
  url?: string;
  thumbnail_url?: string;
  duration?: number;
  size?: { width?: number; height?: number };
};

type FxTweet = {
  tweet?: {
    id?: string;
    text?: string;
    author?: { name?: string; screen_name?: string };
    media?: {
      videos?: {
        url?: string;
        thumbnail_url?: string;
        duration?: number;
        width?: number;
        height?: number;
      }[];
      photos?: { url?: string; width?: number; height?: number }[];
    };
    media_extended?: FxMedia[];
  };
};

type SynVariant = { content_type?: string; url?: string; bitrate?: number };
type SynMedia = {
  type?: string;
  media_url_https?: string;
  video_info?: { duration_millis?: number; variants?: SynVariant[] };
};

type SynTweet = {
  text?: string;
  user?: { name?: string; screen_name?: string };
  mediaDetails?: SynMedia[];
};

export async function extractTwitter(pageUrl: URL): Promise<ExtractResult> {
  const id = tweetId(pageUrl);
  if (!id) throw new ExtractError("invalid_url", "Couldn't find a post id in that X link.");

  const fxHosts = ["https://api.fxtwitter.com/status/", "https://api.vxtwitter.com/Twitter/status/"];
  let fx: FxTweet | null = null;
  for (const host of fxHosts) {
    try {
      const { res, json } = await fetchJson<FxTweet>(host + id, {
        headers: { "user-agent": UA.desktop, accept: "application/json" },
      });
      if (res.ok && json?.tweet) {
        fx = json;
        break;
      }
    } catch {
      /* next */
    }
  }

  let syn: SynTweet | null = null;
  try {
    const token = syndicationToken(id);
    const { res, json } = await fetchJson<SynTweet>(
      `https://cdn.syndication.twimg.com/tweet-result?id=${id}&lang=en&token=${token}`,
      { headers: { "user-agent": UA.desktop, accept: "application/json" } },
    );
    if (res.ok) syn = json;
  } catch {
    /* ignore */
  }

  const title = fx?.tweet?.text?.trim() || syn?.text?.trim() || `X post ${id}`;
  const author =
    fx?.tweet?.author?.name ||
    (fx?.tweet?.author?.screen_name ? `@${fx.tweet.author.screen_name}` : undefined) ||
    syn?.user?.name;

  const items: MediaItem[] = [];

  for (const m of fx?.tweet?.media_extended ?? []) {
    if (!m.url) continue;
    if (m.type === "photo" || /\.(jpg|jpeg|png|webp)(\?|$)/i.test(m.url)) {
      const orig = m.url.replace(/name=\w+/, "name=orig");
      items.push({
        id: `x-${items.length}`,
        kind: "image",
        url: orig,
        filename: `${slug(title)}-${items.length + 1}.jpg`,
        ext: extFromUrl(m.url, "jpg"),
        quality: "original",
        width: m.size?.width,
        height: m.size?.height,
        hasAudio: false,
        hasVideo: false,
        original: true,
      });
    } else {
      items.push({
        id: `x-${items.length}`,
        kind: "video",
        url: m.url,
        filename: `${slug(title)}-${m.size?.height ?? "video"}.mp4`,
        ext: extFromUrl(m.url, "mp4"),
        quality: m.size?.height ? `${m.size.height}p` : "source",
        width: m.size?.width,
        height: m.size?.height,
        hasAudio: true,
        hasVideo: true,
        original: true,
      });
    }
  }

  for (const v of fx?.tweet?.media?.videos ?? []) {
    if (!v.url || items.some((i) => i.url === v.url)) continue;
    items.push({
      id: `x-${items.length}`,
      kind: "video",
      url: v.url,
      filename: `${slug(title)}-${v.height ?? "video"}.mp4`,
      ext: extFromUrl(v.url, "mp4"),
      quality: v.height ? `${v.height}p` : "source",
      width: v.width,
      height: v.height,
      hasAudio: true,
      hasVideo: true,
      original: true,
    });
  }

  for (const p of fx?.tweet?.media?.photos ?? []) {
    if (!p.url) continue;
    const orig = p.url.replace(/name=\w+/, "name=orig");
    if (items.some((i) => i.url === orig || i.url === p.url)) continue;
    items.push({
      id: `x-${items.length}`,
      kind: "image",
      url: orig,
      filename: `${slug(title)}-${items.length + 1}.jpg`,
      ext: extFromUrl(orig, "jpg"),
      quality: "original",
      width: p.width,
      height: p.height,
      hasAudio: false,
      hasVideo: false,
      original: true,
    });
  }

  for (const m of syn?.mediaDetails ?? []) {
    if (m.video_info?.variants) {
      for (const v of m.video_info.variants) {
        if (!v.url || v.content_type === "application/x-mpegURL") continue;
        if (items.some((i) => i.url === v.url)) continue;
        const h = bitrateToHint(v.bitrate);
        items.push({
          id: `x-${items.length}`,
          kind: "video",
          url: v.url,
          filename: `${slug(title)}-${h}.mp4`,
          ext: "mp4",
          mime: v.content_type,
          quality: h,
          bitrate: v.bitrate,
          hasAudio: true,
          hasVideo: true,
          original: true,
        });
      }
    } else if (m.media_url_https) {
      const orig = m.media_url_https.replace(/name=\w+/, "name=orig");
      if (!items.some((i) => i.url === orig)) {
        items.push({
          id: `x-${items.length}`,
          kind: "image",
          url: orig,
          filename: `${slug(title)}-${items.length + 1}.jpg`,
          ext: "jpg",
          quality: "original",
          hasAudio: false,
          hasVideo: false,
          original: true,
        });
      }
    }
  }

  if (!items.length) {
    try {
      const { text } = await fetchText(`https://x.com/i/status/${id}`, {
        headers: { "user-agent": UA.bot },
      });
      const ogVideo =
        text.match(/property="og:video(?::url|:secure_url)?"[^>]+content="([^"]+)"/i)?.[1] ??
        text.match(/content="([^"]+)"[^>]+property="og:video/i)?.[1];
      const ogImage = text.match(/property="og:image"[^>]+content="([^"]+)"/i)?.[1];
      if (ogVideo) {
        items.push({
          id: "x-og-video",
          kind: "video",
          url: ogVideo,
          filename: `${slug(title)}.mp4`,
          ext: extFromUrl(ogVideo, "mp4"),
          quality: "source",
          hasAudio: true,
          hasVideo: true,
          original: true,
        });
      }
      if (ogImage && items.length === 0) {
        items.push({
          id: "x-og-image",
          kind: "image",
          url: ogImage,
          filename: `${slug(title)}.jpg`,
          ext: "jpg",
          quality: "original",
          hasAudio: false,
          hasVideo: false,
          original: true,
        });
      }
    } catch {
      /* ignore */
    }
  }

  if (!items.length) {
    throw new ExtractError("no_media", "That post doesn't have downloadable video or photos.");
  }

  items.sort((a, b) => (b.height ?? b.bitrate ?? 0) - (a.height ?? a.bitrate ?? 0));
  const thumb =
    fx?.tweet?.media_extended?.[0]?.thumbnail_url ||
    fx?.tweet?.media?.videos?.[0]?.thumbnail_url ||
    items.find((i) => i.kind === "image")?.url;

  return {
    source: "twitter",
    sourceUrl: `https://x.com/i/status/${id}`,
    title,
    author,
    thumbnail: thumb,
    items,
  };
}

function bitrateToHint(bitrate?: number) {
  if (!bitrate) return "source";
  if (bitrate >= 5_000_000) return "1080p";
  if (bitrate >= 2_000_000) return "720p";
  if (bitrate >= 1_000_000) return "480p";
  if (bitrate >= 500_000) return "360p";
  return `${Math.round(bitrate / 1000)}kbps`;
}
