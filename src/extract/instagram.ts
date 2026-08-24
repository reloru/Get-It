import { ExtractError, type ExtractResult, type MediaItem } from "./types";
import { decodeEntities, extFromMime, extFromUrl, fetchOk, fetchText, slug, UA } from "./http";

function shortcode(url: URL): string | null {
  const path = url.pathname;
  const m = path.match(/\/(p|reel|reels|tv)\/([^/?#]+)/);
  if (m?.[2]) return m[2];
  const share = path.match(/\/share\/(?:(?:p|reel|reels)\/)?([^/?#]+)/);
  return share?.[1] ?? null;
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
  return decodeEntities(
    s
      .replace(/\\u0026/g, "&")
      .replace(/\\u0025/g, "%")
      .replace(/\\u003d/g, "=")
      .replace(/\\\//g, "/"),
  );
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

async function tryMediaEndpoint(code: string, items: MediaItem[], title: string) {
  const url = `https://www.instagram.com/p/${code}/media/?size=l`;
  try {
    const res = await fetchOk(url, {
      redirect: "manual",
      headers: {
        "user-agent": UA.desktop,
        accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
      },
      timeoutMs: 8000,
    });
    const loc = res.headers.get("location") || (res.url && res.url !== url ? res.url : "");
    const ct = (res.headers.get("content-type") || "").split(";")[0] ?? "";
    try {
      await res.body?.cancel();
    } catch {
      /* ignore */
    }
    const final = loc || res.url;
    const isImage =
      /^image\//i.test(ct) || /cdninstagram|scontent[^/]*\.(cdninstagram|fbcdn)/i.test(final);
    if (final && /^https?:/i.test(final) && isImage && /cdninstagram|scontent|fbcdn/i.test(final)) {
      const ext = extFromMime(ct, extFromUrl(final, "jpg"));
      if (!items.some((i) => i.url === final)) {
        items.push({
          id: "ig-media",
          kind: "image",
          url: final.split("#")[0]!,
          filename: `${slug(title)}.${ext}`,
          ext,
          mime: ct.startsWith("image/") ? ct : undefined,
          quality: "large",
          hasAudio: false,
          hasVideo: false,
          original: true,
        });
      }
    }
  } catch {
    /* next */
  }
}

export async function extractInstagram(pageUrl: URL): Promise<ExtractResult> {
  let resolved = pageUrl;
  if (/\/share\//i.test(pageUrl.pathname)) {
    try {
      const res = await fetchOk(pageUrl.toString(), {
        redirect: "follow",
        headers: { "user-agent": UA.desktop },
        timeoutMs: 8000,
      });
      if (res.url) resolved = new URL(res.url);
    } catch {
      /* keep original */
    }
  }
  const code = shortcode(resolved) || shortcode(pageUrl);
  const items: MediaItem[] = [];
  let title = code ? `Instagram ${code}` : "Instagram";
  const wantVideo = /\/(reel|reels|tv)\//i.test(resolved.pathname + pageUrl.pathname);

  if (code) await tryMediaEndpoint(code, items, title);

  const pages = [
    code ? `https://www.instagram.com/p/${code}/embed/captioned/` : null,
    code ? `https://www.instagram.com/p/${code}/embed/` : null,
    code ? `https://www.instagram.com/reel/${code}/embed/` : null,
    code ? `https://www.instagram.com/reel/${code}/` : null,
    resolved.toString(),
    pageUrl.toString(),
    code ? `https://www.ddinstagram.com/p/${code}/` : null,
    code ? `https://d.ddinstagram.com/p/${code}/` : null,
    code ? `https://www.kkinstagram.com/p/${code}/` : null,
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
      if (items.some((i) => i.kind === "video") || (items.length && !wantVideo)) break;
    } catch {
      /* next host */
    }
  }

  if (!items.some((i) => i.kind === "video") && code) {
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
  return decodeEntities(
    s
      .replace(/\\u0025/g, "%")
      .replace(/\\u0026/g, "&")
      .replace(/\\u003d/g, "=")
      .replace(/\\u003f/g, "?")
      .replace(/\\\//g, "/"),
  );
}

function isJunkFb(url: string) {
  return /rsrc\.php|static\.xx\.fbcdn\.net\/rsrc|emoji\.php|safetycheck|hsts-pixel|\/safe_image\.php/i.test(
    url,
  );
}

function pushFb(
  items: MediaItem[],
  kind: MediaItem["kind"],
  url: string | undefined,
  title: string,
  quality: string,
) {
  if (!url) return;
  const clean = unescapeFb(url).trim();
  if (!clean.startsWith("http") || isJunkFb(clean)) return;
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

  const decoded = unescapeFb(text);
  for (const m of decoded.matchAll(/https:\/\/video[^"'\s<>]+?\.mp4[^"'\s<>]*/gi)) {
    pushFb(items, "video", m[0], title, "HD");
  }

  const ogVideo =
    text.match(/property="og:video(?::secure_url|:url)?"[^>]+content="([^"]+)"/i)?.[1] ||
    text.match(/content="([^"]+)"[^>]+property="og:video/i)?.[1];
  pushFb(items, "video", ogVideo, title, "source");

  for (const m of decoded.matchAll(/"(?:full_image|image|photo_image)"\s*:\s*\{\s*"uri"\s*:\s*"([^"]+)"/g)) {
    pushFb(items, "image", m[1], title, "original");
  }

  const ogImage =
    text.match(/property="og:image"[^>]+content="([^"]+)"/i)?.[1] ||
    text.match(/content="([^"]+)"[^>]+property="og:image"/i)?.[1];
  if (items.filter((i) => i.kind === "video").length === 0) {
    pushFb(items, "image", ogImage, title, "original");
  }

  if (items.length === 0) {
    const photos = [...decoded.matchAll(/https:\/\/scontent[^"'\s]+?\.(?:jpg|png|webp)[^"'\s]*/gi)].map(
      (m) => m[0],
    );
    const ranked = photos
      .filter((u) => !/s40x40|s50x50|s24x24|cp0_dst-jpg_s40|p32x32|p36x36|_s\.jpg/i.test(u))
      .sort((a, b) => b.length - a.length);
    for (const u of ranked.slice(0, 8)) {
      pushFb(items, "image", u, title, "original");
    }
  }
}

async function resolveFacebookUrl(url: URL): Promise<URL> {
  const host = url.hostname.replace(/^www\./, "").toLowerCase();
  const needs =
    host === "fb.watch" ||
    host === "fb.me" ||
    /\/share\/[rpv]\//i.test(url.pathname) ||
    /\/l\.php$/i.test(url.pathname);
  if (!needs) return url;
  try {
    const res = await fetchOk(url.toString(), {
      redirect: "follow",
      headers: { "user-agent": UA.desktop, accept: "text/html" },
      timeoutMs: 10000,
    });
    if (res.url) return new URL(res.url);
  } catch {
    /* keep */
  }
  return url;
}

export async function extractFacebook(pageUrl: URL): Promise<ExtractResult> {
  const resolved = await resolveFacebookUrl(pageUrl);
  const items: MediaItem[] = [];
  let title = "Facebook";
  const reelId =
    resolved.pathname.match(/\/reel\/(\d+)/)?.[1] || pageUrl.pathname.match(/\/reel\/(\d+)/)?.[1];
  const videoId =
    resolved.searchParams.get("v") ||
    pageUrl.searchParams.get("v") ||
    resolved.pathname.match(/\/videos\/(\d+)/)?.[1];
  const fbid =
    resolved.searchParams.get("fbid") ||
    pageUrl.searchParams.get("fbid") ||
    resolved.pathname.match(/\/photos\/[^/]+\/(\d+)/)?.[1];

  const hrefs = Array.from(
    new Set(
      [
        resolved.toString(),
        pageUrl.toString(),
        reelId ? `https://www.facebook.com/reel/${reelId}/` : "",
        videoId ? `https://www.facebook.com/watch/?v=${videoId}` : "",
        videoId ? `https://www.facebook.com/facebook/videos/${videoId}/` : "",
        fbid ? `https://www.facebook.com/photo.php?fbid=${fbid}` : "",
        fbid ? `https://www.facebook.com/photo/?fbid=${fbid}` : "",
      ].filter(Boolean),
    ),
  );

  const pages = [
    ...hrefs.flatMap((h) => [
      `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(h)}&show_text=false`,
      `https://www.facebook.com/plugins/post.php?href=${encodeURIComponent(h)}&show_text=true`,
    ]),
    ...hrefs,
  ];

  const uas = [UA.desktop, UA.bot];
  for (const page of pages) {
    for (const ua of uas) {
      try {
        const { text } = await fetchText(page, {
          headers: {
            "user-agent": ua,
            accept: "text/html,application/xhtml+xml",
            referer: "https://www.facebook.com/",
          },
          timeoutMs: 10000,
        });
        const next = text.match(/property="og:title"[^>]+content="([^"]+)"/i)?.[1]?.trim();
        if (next && !/^(Facebook|connection_quality|Log in|Error)$/i.test(next)) {
          title = decodeEntities(next.replace(/&#xb7;/g, "·"));
        }
        harvestFacebook(text, items, title);
        if (items.some((i) => i.kind === "video")) {
          const videos = items.filter((i) => i.kind === "video");
          items.length = 0;
          items.push(...videos);
          break;
        }
        if (items.some((i) => i.kind === "image") && !reelId && !videoId) break;
      } catch {
        /* next */
      }
    }
    if (items.some((i) => i.kind === "video") || (items.length && !reelId && !videoId)) break;
  }

  if (!items.length) {
    throw new ExtractError(
      "blocked",
      "Facebook hid this photo or reel. Use the public Share link (reel, watch, or photo), not a private post.",
    );
  }

  return { source: "facebook", sourceUrl: pageUrl.toString(), title, items };
}
