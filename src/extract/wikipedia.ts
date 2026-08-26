import { ExtractError, type ExtractResult, type MediaItem } from "./types";
import { extFromMime, extFromUrl, fetchJson, slug } from "./http";

type ImageInfo = {
  url?: string;
  descriptionurl?: string;
  mime?: string;
  size?: number;
  width?: number;
  height?: number;
};

type QueryPage = {
  title?: string;
  missing?: string;
  imageinfo?: ImageInfo[];
  original?: { source?: string; width?: number; height?: number };
  pageimage?: string;
};

function wikiApiOrigin(url: URL) {
  const host = url.hostname.replace(/^www\./, "").toLowerCase();
  if (host === "upload.wikimedia.org") return "https://commons.wikimedia.org";
  if (host.endsWith("wikimedia.org") || host.endsWith("wikipedia.org")) {
    return `${url.protocol}//${url.host}`;
  }
  return "https://commons.wikimedia.org";
}

export function wikiFileTitle(url: URL): string | null {
  const q = url.searchParams.get("title");
  if (q && /^(File|Image|Media):/i.test(q)) {
    return `File:${q.replace(/^(File|Image|Media):/i, "").replace(/_/g, " ")}`;
  }
  const path = decodeURIComponent(url.pathname);
  const file = path.match(/\/(?:wiki\/)?(?:File|Image|Media):(.+)$/i);
  if (file?.[1]) return `File:${file[1].replace(/_/g, " ")}`;
  const special = path.match(/\/Special:FilePath\/(.+)$/i);
  if (special?.[1]) return `File:${special[1].replace(/_/g, " ")}`;
  return null;
}

function articleTitle(url: URL): string | null {
  const path = decodeURIComponent(url.pathname);
  const m = path.match(/\/wiki\/([^/]+)$/);
  if (!m?.[1]) return null;
  const title = m[1].replace(/_/g, " ");
  if (/^(Special|Help|User|Wikipedia|Talk|Template|Category|Portal):/i.test(title)) return null;
  return title;
}

function itemFromInfo(info: ImageInfo, title: string, id: string): MediaItem | null {
  if (!info.url) return null;
  const mime = info.mime?.split(";")[0];
  const kind: MediaItem["kind"] =
    mime?.startsWith("video/") || mime?.startsWith("audio/")
      ? mime.startsWith("audio/")
        ? "audio"
        : "video"
      : "image";
  if (mime === "application/ogg") {
    /* keep as audio unless it's a video container we can't tell */
  }
  const ext = extFromMime(mime, extFromUrl(info.url, kind === "image" ? "jpg" : "mp4"));
  const base = slug(title.replace(/\.[a-z0-9]{2,5}$/i, ""));
  if (ext === "svg") {
    /* still the original file */
  }
  return {
    id,
    kind: kind === "video" || kind === "audio" ? kind : "image",
    url: info.url.split("?")[0]!,
    filename: `${base}.${ext === "svg" ? "svg" : ext}`,
    ext: ext === "bin" ? "jpg" : ext,
    mime,
    quality: "original",
    width: info.width,
    height: info.height,
    size: info.size,
    hasAudio: kind === "audio" || kind === "video",
    hasVideo: kind === "video",
    original: true,
  };
}

async function query(origin: string, titles: string, props: string, extra = "") {
  const api = `${origin}/w/api.php?action=query&titles=${encodeURIComponent(titles)}&prop=${props}&format=json&origin=*${extra}`;
  const { res, json } = await fetchJson<{ query?: { pages?: Record<string, QueryPage> } }>(api, {
    headers: { accept: "application/json", "user-agent": "GetIt/1.0 (personal media fetcher)" },
  });
  if (!res.ok) return [] as QueryPage[];
  return Object.values(json.query?.pages ?? {});
}

export async function extractWikipedia(pageUrl: URL): Promise<ExtractResult> {
  const origin = wikiApiOrigin(pageUrl);
  const fileTitle = wikiFileTitle(pageUrl);
  const items: MediaItem[] = [];
  let title = fileTitle?.replace(/^File:/, "") || articleTitle(pageUrl) || "Wikipedia";
  let sourceUrl = pageUrl.toString();

  if (fileTitle) {
    const pages = await query(
      origin,
      fileTitle,
      "imageinfo",
      "&iiprop=url|size|mime|dimensions&iiurlwidth=10000",
    );
    const page = pages[0];
    if (page?.title) title = page.title.replace(/^File:/, "");
    const info = page?.imageinfo?.[0];
    const item = info ? itemFromInfo(info, title, "wiki-original") : null;
    if (item) items.push(item);
    if (page?.imageinfo?.[0]?.descriptionurl) sourceUrl = page.imageinfo[0].descriptionurl;
  } else {
    const pageTitle = articleTitle(pageUrl);
    if (!pageTitle) throw new ExtractError("invalid_url", "Not a Wikipedia file or article link.");
    const pages = await query(origin, pageTitle, "pageimages|info", "&piprop=original|name&inprop=url");
    const page = pages[0];
    if (page?.title) title = page.title;
    const original = page?.original?.source;
    if (original) {
      const ext = extFromUrl(original, "jpg");
      items.push({
        id: "wiki-lead",
        kind: "image",
        url: original.split("?")[0]!,
        filename: `${slug(title)}.${ext}`,
        ext,
        quality: "original",
        width: page?.original?.width,
        height: page?.original?.height,
        hasAudio: false,
        hasVideo: false,
        original: true,
      });
    }
  }

  if (!items.length) {
    throw new ExtractError("no_media", "Couldn't find an original file on that Wikipedia page.");
  }

  return {
    source: "wikipedia",
    sourceUrl,
    title,
    thumbnail: items[0]?.url,
    items,
  };
}
