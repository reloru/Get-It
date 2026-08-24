import { ExtractError, type ExtractResult, type MediaItem } from "./types";
import {
  extFromMime,
  extFromUrl,
  fetchOk,
  fetchText,
  isProbablyMediaUrl,
  jsonLdBlocks,
  kindFromMimeOrUrl,
  metaTags,
  pickJsonLdMedia,
  slug,
  UA,
} from "./http";

export async function extractDirect(pageUrl: URL): Promise<ExtractResult> {
  let mime: string | null = null;
  let size: number | undefined;
  try {
    const head = await fetchOk(pageUrl.toString(), {
      method: "HEAD",
      headers: { "user-agent": UA.desktop },
    });
    mime = head.headers.get("content-type");
    const sizeHeader = head.headers.get("content-length");
    if (sizeHeader) size = Number(sizeHeader);
    const useful = Boolean(mime && /^(image|video|audio)\//i.test(mime.split(";")[0] ?? ""));
    if (!head.ok || !useful) {
      const probe = await fetchOk(pageUrl.toString(), {
        method: "GET",
        headers: { "user-agent": UA.desktop, range: "bytes=0-0" },
      });
      mime = probe.headers.get("content-type") ?? mime;
      const len = probe.headers.get("content-length") || probe.headers.get("content-range")?.split("/")[1];
      if (len && Number.isFinite(Number(len))) size = Number(len);
    }
  } catch {
    /* classify from the URL if the host refuses HEAD */
  }

  const kind = kindFromMimeOrUrl(mime, pageUrl.toString());
  const htmlish = Boolean(mime && /html|xml|javascript|json/i.test(mime.split(";")[0] ?? "") && !/^(image|video|audio)\//i.test(mime));
  if (htmlish) {
    throw new ExtractError("no_media", "That link is a web page, not a media file.");
  }
  const ext = extFromMime(
    mime,
    extFromUrl(pageUrl.toString(), kind === "image" ? "jpg" : kind === "audio" ? "mp3" : "mp4"),
  );
  const name =
    decodeURIComponent(pageUrl.pathname.split("/").pop() || `file.${ext}`).split("?")[0] || `file.${ext}`;
  return {
    source: "direct",
    sourceUrl: pageUrl.toString(),
    title: name,
    items: [
      {
        id: "direct",
        kind,
        url: pageUrl.toString(),
        filename: name,
        ext,
        mime: mime?.split(";")[0] ?? undefined,
        quality: "original",
        size,
        hasAudio: kind !== "image",
        hasVideo: kind === "video",
        original: true,
      },
    ],
  };
}

export async function extractGeneric(pageUrl: URL): Promise<ExtractResult> {
  if (isProbablyMediaUrl(pageUrl.href)) {
    try {
      return await extractDirect(pageUrl);
    } catch {
      /* fall through to html */
    }
  }

  const { res, text } = await fetchText(pageUrl.toString(), {
    headers: { "user-agent": UA.bot, accept: "text/html,application/xhtml+xml" },
  });
  const finalUrl = res.url || pageUrl.toString();
  const meta = metaTags(text);
  const title = meta["og:title"] || meta["twitter:title"] || meta["og:title"] || "Media";
  const items: MediaItem[] = [];

  const videoKeys = ["og:video:secure_url", "og:video:url", "og:video", "twitter:player:stream"];
  for (const key of videoKeys) {
    const url = meta[key];
    if (url && url.startsWith("http") && !items.some((i) => i.url === url)) {
      items.push({
        id: `g-${items.length}`,
        kind: "video",
        url,
        filename: `${slug(title)}.${extFromUrl(url, "mp4")}`,
        ext: extFromUrl(url, "mp4"),
        quality: meta["og:video:height"] ? `${meta["og:video:height"]}p` : "source",
        width: meta["og:video:width"] ? Number(meta["og:video:width"]) : undefined,
        height: meta["og:video:height"] ? Number(meta["og:video:height"]) : undefined,
        hasAudio: true,
        hasVideo: true,
        original: true,
      });
    }
  }

  for (const found of pickJsonLdMedia(jsonLdBlocks(text))) {
    if (items.some((i) => i.url === found.url)) continue;
    items.push({
      id: `g-${items.length}`,
      kind: found.kind,
      url: found.url,
      filename: `${slug(found.name || title)}.${extFromUrl(found.url, found.kind === "image" ? "jpg" : "mp4")}`,
      ext: extFromUrl(found.url, found.kind === "image" ? "jpg" : "mp4"),
      quality: found.kind === "image" ? "original" : "source",
      hasAudio: found.kind !== "image",
      hasVideo: found.kind === "video",
      original: true,
    });
  }

  const sourceTags = [...text.matchAll(/<source[^>]+src=["']([^"']+)["'][^>]*>/gi)];
  for (const m of sourceTags) {
    const url = new URL(m[1]!, finalUrl).toString();
    if (!isProbablyMediaUrl(url) && !/video|audio/.test(m[0])) continue;
    if (items.some((i) => i.url === url)) continue;
    const video = /video/.test(m[0]) || /\.mp4|\.webm/.test(url);
    items.push({
      id: `g-${items.length}`,
      kind: video ? "video" : "audio",
      url,
      filename: `${slug(title)}.${extFromUrl(url, video ? "mp4" : "mp3")}`,
      ext: extFromUrl(url, video ? "mp4" : "mp3"),
      quality: "source",
      hasAudio: true,
      hasVideo: video,
      original: true,
    });
  }

  const img = meta["og:image:secure_url"] || meta["og:image"] || meta["twitter:image"];
  if (img && items.filter((i) => i.kind !== "image").length === 0) {
    items.push({
      id: `g-image`,
      kind: "image",
      url: img,
      filename: `${slug(title)}.${extFromUrl(img, "jpg")}`,
      ext: extFromUrl(img, "jpg"),
      quality: "original",
      width: meta["og:image:width"] ? Number(meta["og:image:width"]) : undefined,
      height: meta["og:image:height"] ? Number(meta["og:image:height"]) : undefined,
      hasAudio: false,
      hasVideo: false,
      original: true,
    });
  }

  if (!items.length) {
    throw new ExtractError(
      "no_media",
      "Couldn't find a video, photo, or audio file on that page.",
    );
  }

  return {
    source: "generic",
    sourceUrl: finalUrl,
    title,
    author: meta["og:site_name"],
    thumbnail: meta["og:image"],
    items,
  };
}
