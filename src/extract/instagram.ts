import { ExtractError, type ExtractResult, type MediaItem } from "./types";
import { extFromUrl, fetchText, slug, UA } from "./http";

function shortcode(url: URL): string | null {
  const m = url.pathname.match(/\/(p|reel|reels|tv|share)\/([^/?#]+)/);
  return m?.[2] ?? null;
}

function collect(obj: unknown, items: MediaItem[], title: string) {
  const walk = (node: unknown) => {
    if (!node) return;
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    if (typeof node !== "object") return;
    const o = node as Record<string, unknown>;
    const video =
      (typeof o.video_url === "string" && o.video_url) ||
      (typeof o.videoUrl === "string" && o.videoUrl) ||
      (typeof o.video_versions === "object" && bestVersion(o.video_versions));
    if (typeof video === "string" && video.startsWith("http") && !items.some((i) => i.url === video)) {
      items.push({
        id: `ig-${items.length}`,
        kind: "video",
        url: video,
        filename: `${slug(title)}-${items.length + 1}.mp4`,
        ext: "mp4",
        quality: "source",
        width: num(o.original_width ?? o.width),
        height: num(o.original_height ?? o.height),
        hasAudio: true,
        hasVideo: true,
        original: true,
      });
    }
    const display =
      (typeof o.display_url === "string" && o.display_url) ||
      (typeof o.displayUrl === "string" && o.displayUrl) ||
      (typeof o.image_versions2 === "object" && bestImage(o.image_versions2));
    if (typeof display === "string" && display.startsWith("http") && !items.some((i) => i.url === display)) {
      const isVideoThumb = Boolean(video);
      if (!isVideoThumb) {
        items.push({
          id: `ig-${items.length}`,
          kind: "image",
          url: display,
          filename: `${slug(title)}-${items.length + 1}.jpg`,
          ext: extFromUrl(display, "jpg"),
          quality: "original",
          width: num(o.original_width ?? o.width),
          height: num(o.original_height ?? o.height),
          hasAudio: false,
          hasVideo: false,
          original: true,
        });
      }
    }
    for (const v of Object.values(o)) walk(v);
  };
  walk(obj);
}

function bestVersion(v: unknown): string | null {
  if (!Array.isArray(v) || v.length === 0) return null;
  const sorted = [...v].sort((a, b) => num((b as { width?: number }).width) - num((a as { width?: number }).width));
  const url = (sorted[0] as { url?: string })?.url;
  return typeof url === "string" ? url : null;
}

function bestImage(v: unknown): string | null {
  if (v && typeof v === "object" && "candidates" in (v as object)) {
    return bestVersion((v as { candidates?: unknown }).candidates);
  }
  return null;
}

function num(v: unknown) {
  return typeof v === "number" ? v : 0;
}

export async function extractInstagram(pageUrl: URL): Promise<ExtractResult> {
  const code = shortcode(pageUrl);
  const embedUrl = code
    ? `https://www.instagram.com/p/${code}/embed/captioned/`
    : pageUrl.toString();

  const { text } = await fetchText(embedUrl, {
    headers: { "user-agent": UA.desktop, referer: "https://www.instagram.com/" },
  });

  const title =
    text.match(/property="og:title"[^>]+content="([^"]+)"/i)?.[1]?.trim() ||
    (code ? `Instagram ${code}` : "Instagram");

  const items: MediaItem[] = [];

  const context = text.match(/window\.__additionalDataLoaded\('[^']+',(\{[\s\S]*?\})\);/)?.[1]
    || text.match(/"gql_data":(\{[\s\S]*?\})\s*[,}]/)?.[1];
  if (context) {
    try {
      collect(JSON.parse(context), items, title);
    } catch {
      /* ignore */
    }
  }

  // Embed pages often inline a JSON blob with video_url.
  const videoUrls = [...text.matchAll(/"video_url":"([^"]+)"/g)].map((m) =>
    m[1]!.replace(/\\u0026/g, "&").replace(/\\\//g, "/"),
  );
  for (const url of videoUrls) {
    if (!items.some((i) => i.url === url)) {
      items.push({
        id: `ig-${items.length}`,
        kind: "video",
        url,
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
    const ogVideo = text.match(/property="og:video"[^>]+content="([^"]+)"/i)?.[1];
    const ogImage = text.match(/property="og:image"[^>]+content="([^"]+)"/i)?.[1];
    if (ogVideo) {
      items.push({
        id: "ig-og-video",
        kind: "video",
        url: ogVideo,
        filename: `${slug(title)}.mp4`,
        ext: "mp4",
        quality: "source",
        hasAudio: true,
        hasVideo: true,
        original: true,
      });
    } else if (ogImage) {
      items.push({
        id: "ig-og-image",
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
  }

  if (!items.length) {
    throw new ExtractError(
      "blocked",
      "Instagram hid this post from downloaders. Try opening it and using a public share link.",
    );
  }

  return {
    source: "instagram",
    sourceUrl: pageUrl.toString(),
    title,
    thumbnail: items.find((i) => i.kind === "image")?.url,
    items,
  };
}

export async function extractThreads(pageUrl: URL): Promise<ExtractResult> {
  const { text } = await fetchText(pageUrl.toString(), {
    headers: { "user-agent": UA.bot },
  });
  const title =
    text.match(/property="og:title"[^>]+content="([^"]+)"/i)?.[1]?.trim() || "Threads";
  const items: MediaItem[] = [];
  const ogVideo = text.match(/property="og:video"[^>]+content="([^"]+)"/i)?.[1];
  const ogImage = text.match(/property="og:image"[^>]+content="([^"]+)"/i)?.[1];
  if (ogVideo) {
    items.push({
      id: "th-video",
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
  if (ogImage) {
    items.push({
      id: "th-image",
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
  if (!items.length) throw new ExtractError("no_media", "No media on that Threads post.");
  return { source: "threads", sourceUrl: pageUrl.toString(), title, items };
}

export async function extractFacebook(pageUrl: URL): Promise<ExtractResult> {
  const { text } = await fetchText(pageUrl.toString(), {
    headers: { "user-agent": UA.bot },
  });
  const title =
    text.match(/property="og:title"[^>]+content="([^"]+)"/i)?.[1]?.trim() || "Facebook";
  const hd = text.match(/"hd_src":"([^"]+)"/)?.[1]?.replace(/\\u0025/g, "%").replace(/\\\//g, "/");
  const sd = text.match(/"sd_src":"([^"]+)"/)?.[1]?.replace(/\\u0025/g, "%").replace(/\\\//g, "/");
  const ogVideo = text.match(/property="og:video"[^>]+content="([^"]+)"/i)?.[1];
  const items: MediaItem[] = [];
  for (const [label, url] of [
    ["hd", hd],
    ["sd", sd],
    ["source", ogVideo],
  ] as const) {
    if (!url) continue;
    if (items.some((i) => i.url === url)) continue;
    items.push({
      id: `fb-${label}`,
      kind: "video",
      url,
      filename: `${slug(title)}-${label}.mp4`,
      ext: "mp4",
      quality: label === "hd" ? "HD" : label === "sd" ? "SD" : "source",
      hasAudio: true,
      hasVideo: true,
      original: label === "hd",
    });
  }
  if (!items.length) {
    throw new ExtractError("blocked", "Facebook didn't expose a video URL for this link.");
  }
  return { source: "facebook", sourceUrl: pageUrl.toString(), title, items };
}
