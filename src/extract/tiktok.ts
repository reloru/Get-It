import { ExtractError, type ExtractResult, type MediaItem } from "./types";
import { fetchOk, fetchText, slug, UA } from "./http";

export function tiktokId(url: URL): string | null {
  const m = url.pathname.match(/\/video\/(\d+)/) || url.pathname.match(/\/photo\/(\d+)/);
  if (m) return m[1]!;
  const short = url.pathname.split("/").filter(Boolean)[0];
  if (short && /^[A-Za-z0-9]+$/.test(short) && url.hostname.includes("tiktok")) return short;
  return null;
}

async function resolveFinal(url: URL): Promise<URL> {
  if (!/vm\.tiktok\.com|vt\.tiktok\.com|tiktok\.com\/t\//.test(url.hostname + url.pathname)) {
    return url;
  }
  const res = await fetchOk(url.toString(), {
    headers: { "user-agent": UA.mobile },
    redirect: "follow",
  });
  return new URL(res.url);
}

function collectPlayUrls(obj: unknown, into: MediaItem[], title: string) {
  const walk = (node: unknown) => {
    if (!node) return;
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    if (typeof node !== "object") return;
    const o = node as Record<string, unknown>;
    const download = pickAddr(o.downloadAddr) || pickAddr(o.download_addr);
    const play = pickAddr(o.playAddr) || pickAddr(o.play_addr);
    const url = download || play;
    if (typeof url === "string" && url.startsWith("http")) {
      const w = num(o.width);
      const h = num(o.height);
      const q = h ? `${h}p` : "source";
      if (!into.some((i) => i.url === url)) {
        into.push({
          id: `tt-${into.length}`,
          kind: "video",
          url,
          filename: `${slug(title)}-${q}.mp4`,
          ext: "mp4",
          quality: download ? `${q} · original` : q,
          width: w,
          height: h,
          hasAudio: true,
          hasVideo: true,
          original: Boolean(download),
        });
      }
    }
    const imageUrl =
      (typeof o.display_image === "object" && pickAddr((o.display_image as Record<string, unknown>)?.url_list)) ||
      (typeof o.imageURL === "object" && pickAddr((o.imageURL as Record<string, unknown>)?.urlList)) ||
      (typeof o.url_list === "object" ? pickAddr(o.url_list) : null);
    if (typeof imageUrl === "string" && /tiktokcdn|muscdn|\.jpeg|\.jpg|\.webp|\.png/i.test(imageUrl)) {
      if (!into.some((i) => i.url === imageUrl) && !/aweme\/v1\/play/.test(imageUrl)) {
        into.push({
          id: `tt-${into.length}`,
          kind: "image",
          url: imageUrl,
          filename: `${slug(title)}-${into.length + 1}.jpg`,
          ext: "jpg",
          quality: "original",
          hasAudio: false,
          hasVideo: false,
          original: true,
        });
      }
    }
    const music =
      (typeof o.play_url === "object" && pickAddr((o.play_url as Record<string, unknown>)?.url_list)) ||
      (typeof o.playUrl === "string" ? o.playUrl : null);
    if (typeof music === "string" && /\.mp3(\?|$)/i.test(music) && !into.some((i) => i.url === music)) {
      into.push({
        id: `tt-${into.length}`,
        kind: "audio",
        url: music,
        filename: `${slug(title)}-audio.mp3`,
        ext: "mp3",
        quality: "audio",
        hasAudio: true,
        hasVideo: false,
        original: true,
      });
    }
    for (const v of Object.values(o)) walk(v);
  };
  walk(obj);
}

function pickAddr(value: unknown): string | null {
  if (typeof value === "string" && value.startsWith("http")) return value;
  if (Array.isArray(value) && typeof value[0] === "string") return value[0];
  if (value && typeof value === "object") {
    const o = value as Record<string, unknown>;
    if (typeof o.Url === "string") return o.Url;
    if (typeof o.url === "string") return o.url;
    const list = o.url_list ?? o.urlList ?? o.UrlList;
    if (Array.isArray(list) && typeof list[0] === "string") return list[0];
  }
  return null;
}

function num(v: unknown) {
  return typeof v === "number" ? v : undefined;
}

export async function extractTikTok(pageUrl: URL): Promise<ExtractResult> {
  const resolved = await resolveFinal(pageUrl);
  const { res, text } = await fetchText(resolved.toString(), {
    headers: {
      "user-agent": UA.mobile,
      referer: "https://www.tiktok.com/",
    },
  });
  if (res.status === 404) throw new ExtractError("not_found", "TikTok couldn't find that post.");

  const uni = text.match(
    /<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>([\s\S]*?)<\/script>/,
  )?.[1];
  const sigi = text.match(/<script id="SIGI_STATE"[^>]*>([\s\S]*?)<\/script>/)?.[1];
  let data: unknown = null;
  for (const raw of [uni, sigi]) {
    if (!raw) continue;
    try {
      data = JSON.parse(raw);
      break;
    } catch {
      /* next */
    }
  }

  const titleMatch =
    text.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1]?.replace(/\s*\| TikTok.*$/i, "") ?? "TikTok";
  const title = titleMatch.trim();
  const items: MediaItem[] = [];
  if (data) collectPlayUrls(data, items, title);

  if (!items.length) {
    const ogVideo = text.match(/property="og:video:url"[^>]+content="([^"]+)"/i)?.[1]
      ?? text.match(/property="og:video"[^>]+content="([^"]+)"/i)?.[1];
    if (ogVideo) {
      items.push({
        id: "tt-og",
        kind: "video",
        url: ogVideo,
        filename: `${slug(title)}.mp4`,
        ext: "mp4",
        quality: "source",
        hasAudio: true,
        hasVideo: true,
        original: true,
      });
    }
  }

  if (!items.length) {
    throw new ExtractError("no_media", "Couldn't read media from that TikTok.");
  }

  const author = text.match(/"uniqueId":"([^"]+)"/)?.[1];
  const thumb = text.match(/property="og:image"[^>]+content="([^"]+)"/i)?.[1];

  return {
    source: "tiktok",
    sourceUrl: resolved.toString(),
    title,
    author: author ? `@${author}` : undefined,
    thumbnail: thumb,
    items,
  };
}
