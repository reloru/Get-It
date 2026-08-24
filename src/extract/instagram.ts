import { ExtractError, type ExtractResult, type MediaItem } from "./types";
import { extFromUrl, fetchOk, fetchText, slug, UA } from "./http";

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
        url: unescapeIg(video),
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
          url: unescapeIg(display),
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

function unescapeIg(s: string) {
  return s
    .replace(/\\u0026/g, "&")
    .replace(/\\u0025/g, "%")
    .replace(/\\\//g, "/")
    .replace(/&/g, "&");
}

const IG_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
function shortcodeToId(code: string) {
  let n = 0n;
  for (const c of code) {
    const i = IG_ALPHABET.indexOf(c);
    if (i < 0) return null;
    n = n * 64n + BigInt(i);
  }
  return n.toString();
}

function harvestHtml(text: string, items: MediaItem[], title: string) {
  const context =
    text.match(/window\.__additionalDataLoaded\('[^']+',(\{[\s\S]*?\})\);/)?.[1] ||
    text.match(/"gql_data":(\{[\s\S]*?\})\s*[,}]/)?.[1];
  if (context) {
    try {
      collect(JSON.parse(context), items, title);
    } catch {
      /* ignore */
    }
  }

  for (const m of text.matchAll(/"video_url":"([^"]+)"/g)) {
    const url = unescapeIg(m[1]!);
    if (!items.some((i) => i.url === url) && url.startsWith("http")) {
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
  for (const m of text.matchAll(/"display_url":"([^"]+)"/g)) {
    const url = unescapeIg(m[1]!);
    if (!url.startsWith("http") || items.some((i) => i.url === url)) continue;
    if (items.some((i) => i.kind === "video")) continue;
    items.push({
      id: `ig-${items.length}`,
      kind: "image",
      url,
      filename: `${slug(title)}.jpg`,
      ext: "jpg",
      quality: "original",
      hasAudio: false,
      hasVideo: false,
      original: true,
    });
  }

  const ogVideo =
    text.match(/property="og:video(?::secure_url|:url)?"[^>]+content="([^"]+)"/i)?.[1] ||
    text.match(/content="([^"]+)"[^>]+property="og:video/i)?.[1];
  const ogImage =
    text.match(/property="og:image"[^>]+content="([^"]+)"/i)?.[1] ||
    text.match(/content="([^"]+)"[^>]+property="og:image"/i)?.[1];
  if (ogVideo && ogVideo.startsWith("http") && !items.some((i) => i.url === ogVideo)) {
    items.push({
      id: "ig-og-video",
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
  if (ogImage && ogImage.startsWith("http") && items.length === 0 && !/rsrc\.php|static\.cdninstagram/.test(ogImage)) {
    items.push({
      id: "ig-og-image",
      kind: "image",
      url: ogImage,
      filename: `${slug(title)}.jpg`,
      ext: extFromUrl(ogImage, "jpg"),
      quality: "original",
      hasAudio: false,
      hasVideo: false,
      original: true,
    });
  }
}

async function tryInfoApi(id: string, items: MediaItem[], title: string) {
  const urls = [
    `https://i.instagram.com/api/v1/media/${id}/info/`,
    `https://www.instagram.com/api/v1/media/${id}/info/`,
  ];
  const headersList: Record<string, string>[] = [
    {
      "user-agent":
        "Instagram 192.168.2.4.123 Android (33/13; 420dpi; 1080x1920; Google; Pixel 7; panther; qcom; en_US; 458229237)",
      accept: "application/json",
    },
    {
      "user-agent": UA.desktop,
      "x-ig-app-id": "936619743392459",
      accept: "application/json",
      referer: "https://www.instagram.com/",
    },
  ];
  for (const url of urls) {
    for (const headers of headersList) {
      try {
        const res = await fetchOk(url, { headers, timeoutMs: 8000 });
        if (!res.ok) continue;
        const json = (await res.json()) as { items?: unknown[] };
        if (json.items) collect(json, items, title);
        if (items.length) return;
      } catch {
        /* next */
      }
    }
  }
}

export async function extractInstagram(pageUrl: URL): Promise<ExtractResult> {
  const code = shortcode(pageUrl);
  const items: MediaItem[] = [];
  let title = code ? `Instagram ${code}` : "Instagram";

  const pages = [
    code ? `https://www.instagram.com/p/${code}/embed/captioned/` : null,
    code ? `https://www.instagram.com/p/${code}/embed/` : null,
    code ? `https://www.instagram.com/reel/${code}/` : null,
    pageUrl.toString(),
    code ? `https://www.ddinstagram.com/p/${code}/` : null,
    code ? `https://d.ddinstagram.com/p/${code}/` : null,
  ].filter(Boolean) as string[];

  for (const page of pages) {
    try {
      const bot = /ddinstagram/.test(page);
      const { text } = await fetchText(page, {
        headers: {
          "user-agent": bot ? UA.bot : UA.desktop,
          referer: "https://www.instagram.com/",
          accept: "text/html,application/xhtml+xml",
        },
        timeoutMs: 10000,
      });
      const nextTitle =
        text.match(/property="og:title"[^>]+content="([^"]+)"/i)?.[1]?.trim() || title;
      title = nextTitle || title;
      harvestHtml(text, items, title);
      if (items.length) break;
    } catch {
      /* next host */
    }
  }

  if (!items.length && code) {
    const id = shortcodeToId(code);
    if (id) await tryInfoApi(id, items, title);
  }

  if (!items.length) {
    throw new ExtractError(
      "blocked",
      "Instagram hid this post. It has to be public — open it, tap Share, and copy the post/reel link (not a profile).",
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
  if (ogImage && !/rsrc\.php/.test(ogImage)) {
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

function unescapeFb(s: string) {
  return s
    .replace(/\\u0025/g, "%")
    .replace(/\\u0026/g, "&")
    .replace(/\\u003d/g, "=")
    .replace(/\\\//g, "/")
    .replace(/&/g, "&");
}

function isJunkFb(url: string) {
  return /rsrc\.php|static\.xx\.fbcdn\.net\/rsrc|emoji\.php|safetycheck/i.test(url);
}

function pushFb(
  items: MediaItem[],
  kind: MediaItem["kind"],
  url: string | undefined,
  title: string,
  quality: string,
) {
  if (!url || !url.startsWith("http") || isJunkFb(url)) return;
  const clean = unescapeFb(url);
  if (items.some((i) => i.url === clean)) return;
  const ext = extFromUrl(clean, kind === "image" ? "jpg" : "mp4");
  items.push({
    id: `fb-${items.length}`,
    kind,
    url: clean,
    filename: `${slug(title)}-${quality}.${ext}`,
    ext,
    quality,
    hasAudio: kind === "video",
    hasVideo: kind === "video",
    original: quality === "HD" || quality === "original",
  });
}

function harvestFacebook(text: string, items: MediaItem[], title: string) {
  const keys: Array<[string, string]> = [
    ["hd_src_no_ratelimit", "HD"],
    ["hd_src", "HD"],
    ["playable_url_quality_hd", "HD"],
    ["browser_native_hd_url", "HD"],
    ["sd_src_no_ratelimit", "SD"],
    ["sd_src", "SD"],
    ["playable_url", "SD"],
    ["browser_native_sd_url", "SD"],
  ];
  for (const [key, quality] of keys) {
    const re = new RegExp(`"${key}"\\s*:\\s*"([^"]+)"`, "g");
    for (const m of text.matchAll(re)) {
      pushFb(items, "video", m[1], title, quality);
    }
  }
  const ogVideo =
    text.match(/property="og:video(?::secure_url|:url)?"[^>]+content="([^"]+)"/i)?.[1] ||
    text.match(/content="([^"]+)"[^>]+property="og:video/i)?.[1];
  pushFb(items, "video", ogVideo, title, "source");

  const ogImage =
    text.match(/property="og:image"[^>]+content="([^"]+)"/i)?.[1] ||
    text.match(/content="([^"]+)"[^>]+property="og:image"/i)?.[1];
  if (items.filter((i) => i.kind === "video").length === 0) {
    pushFb(items, "image", ogImage, title, "original");
  }

  if (items.filter((i) => i.kind === "image").length === 0 && items.filter((i) => i.kind === "video").length === 0) {
    const photos = [...text.matchAll(/https:\\\/\\\/scontent[^"]+\.(?:jpg|png|webp)/g)].map((m) => unescapeFb(m[0]));
    const ranked = photos
      .filter((u) => !/s40x40|s50x50|s24x24|cp0_dst-jpg_s40/i.test(u))
      .sort((a, b) => b.length - a.length);
    for (const u of ranked.slice(0, 6)) {
      pushFb(items, "image", u, title, "original");
    }
  }
}

export async function extractFacebook(pageUrl: URL): Promise<ExtractResult> {
  const items: MediaItem[] = [];
  let title = "Facebook";
  const hrefs = Array.from(
    new Set(
      [
        pageUrl.toString(),
        pageUrl.pathname.match(/\/reel\/(\d+)/)
          ? `https://www.facebook.com/reel/${pageUrl.pathname.match(/\/reel\/(\d+)/)?.[1]}/`
          : "",
        pageUrl.searchParams.get("v")
          ? `https://www.facebook.com/watch/?v=${pageUrl.searchParams.get("v")}`
          : "",
        pageUrl.searchParams.get("fbid")
          ? `https://www.facebook.com/photo.php?fbid=${pageUrl.searchParams.get("fbid")}`
          : "",
      ].filter(Boolean),
    ),
  );

  const pages = [
    ...hrefs,
    ...hrefs.map(
      (h) =>
        `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(h)}&show_text=false`,
    ),
    ...hrefs.map(
      (h) => `https://www.facebook.com/plugins/post.php?href=${encodeURIComponent(h)}&show_text=true`,
    ),
  ];

  for (const page of pages) {
    try {
      const plugin = page.includes("/plugins/");
      const { text } = await fetchText(page, {
        headers: {
          "user-agent": plugin ? UA.desktop : UA.bot,
          accept: "text/html,application/xhtml+xml",
        },
        timeoutMs: 10000,
      });
      const next = text.match(/property="og:title"[^>]+content="([^"]+)"/i)?.[1]?.trim();
      if (next && !/^(Facebook|connection_quality)$/i.test(next)) {
        title = next.replace(/&#xb7;/g, "·").replace(/&/g, "&");
      }
      harvestFacebook(text, items, title);
      if (items.some((i) => i.kind === "video")) {
        const videos = items.filter((i) => i.kind === "video");
        items.length = 0;
        items.push(...videos);
        break;
      }
    } catch {
      /* next */
    }
  }

  if (!items.length) {
    throw new ExtractError(
      "blocked",
      "Facebook hid this photo or reel. Use the public Share link (reel, watch, or photo), not a private post.",
    );
  }

  return { source: "facebook", sourceUrl: pageUrl.toString(), title, items };
}
