import { ExtractError, type ExtractResult, type MediaItem } from "./types";
import { extFromUrl, fetchJson, fetchText, slug, UA } from "./http";

type VimeoConfig = {
  video?: {
    title?: string;
    owner?: { name?: string };
    duration?: number;
    thumbs?: Record<string, string>;
  };
  request?: {
    files?: {
      progressive?: { url: string; width?: number; height?: number; quality?: string; mime?: string }[];
      hls?: { cdns?: Record<string, { url?: string }>; default_cdn?: string };
    };
  };
};

export async function extractVimeo(pageUrl: URL): Promise<ExtractResult> {
  const id = pageUrl.pathname.match(/(\d{6,})/)?.[1];
  if (!id) throw new ExtractError("invalid_url", "Couldn't find a Vimeo id.");

  const headers = {
    "user-agent": UA.desktop,
    referer: `https://vimeo.com/${id}`,
    accept: "application/json,text/javascript,text/html;q=0.9,*/*;q=0.8",
  };

  const candidates = [
    `https://player.vimeo.com/video/${id}/config`,
    `https://player.vimeo.com/video/${id}`,
    `https://vimeo.com/${id}`,
  ];

  let json: VimeoConfig | null = null;
  let sawNotFound = false;
  for (const url of candidates) {
    try {
      const { res, text } = await fetchText(url, { headers });
      if (res.status === 404) {
        sawNotFound = true;
        continue;
      }
      if (!res.ok) continue;
      const parsed = parseVimeoPayload(text);
      if (parsed?.request?.files || parsed?.video) {
        json = parsed;
        if ((parsed.request?.files?.progressive?.length ?? 0) > 0) break;
      }
    } catch {
      /* next */
    }
  }

  if (!json) {
    throw new ExtractError(
      sawNotFound ? "not_found" : "blocked",
      sawNotFound
        ? "That Vimeo video isn't available."
        : "Vimeo didn't return a player config from this network.",
    );
  }
  const title = json.video?.title || `Vimeo ${id}`;
  const files = json.request?.files?.progressive ?? [];
  const items: MediaItem[] = files
    .filter((f) => f.url)
    .map((f, i) => ({
      id: `vm-${i}`,
      kind: "video" as const,
      url: f.url,
      filename: `${slug(title)}-${f.quality ?? f.height ?? i}.mp4`,
      ext: "mp4",
      mime: f.mime,
      quality: f.quality ?? (f.height ? `${f.height}p` : "source"),
      width: f.width,
      height: f.height,
      hasAudio: true,
      hasVideo: true,
      original: true,
    }));
  items.sort((a, b) => (b.height ?? 0) - (a.height ?? 0));

  if (!items.length) {
    const hls = json.request?.files?.hls;
    const cdn = hls?.default_cdn;
    const hlsUrl = (cdn && hls?.cdns?.[cdn]?.url) || Object.values(hls?.cdns ?? {})[0]?.url;
    if (hlsUrl) {
      items.push({
        id: "vm-hls",
        kind: "video",
        url: hlsUrl,
        filename: `${slug(title)}.m3u8`,
        ext: "m3u8",
        quality: "hls",
        hasAudio: true,
        hasVideo: true,
        original: true,
      });
    }
  }

  if (!items.length) throw new ExtractError("no_media", "No progressive files on this Vimeo.");
  const thumbs = json.video?.thumbs ?? {};
  const thumbnail = thumbs["1280"] || thumbs["960"] || Object.values(thumbs)[0];
  return {
    source: "vimeo",
    sourceUrl: `https://vimeo.com/${id}`,
    title,
    author: json.video?.owner?.name,
    thumbnail,
    duration: json.video?.duration,
    items,
  };
}

function parseVimeoPayload(text: string): VimeoConfig | null {
  const trimmed = text.trim();
  if (trimmed.startsWith("{")) {
    try {
      return JSON.parse(trimmed) as VimeoConfig;
    } catch {
      /* fall through to HTML */
    }
  }
  for (const needle of ["window.playerConfig", "playerConfig", '"request"']) {
    const extracted = extractJsonObject(text, needle);
    if (extracted && typeof extracted === "object") {
      const obj = extracted as VimeoConfig;
      if (obj.request || obj.video) return obj;
      const nested = (extracted as { playerConfig?: VimeoConfig }).playerConfig;
      if (nested?.request || nested?.video) return nested;
    }
  }
  return null;
}

function extractJsonObject(text: string, needle: string): unknown | null {
  const i = text.indexOf(needle);
  if (i < 0) return null;
  const start = text.indexOf("{", i);
  if (start < 0) return null;
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let j = start; j < text.length; j++) {
    const c = text[j]!;
    if (inStr) {
      if (esc) {
        esc = false;
        continue;
      }
      if (c === "\\") {
        esc = true;
        continue;
      }
      if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === "{") depth += 1;
    else if (c === "}") {
      depth -= 1;
      if (depth === 0) {
        try {
          return JSON.parse(text.slice(start, j + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

export async function extractSoundCloud(pageUrl: URL): Promise<ExtractResult> {
  const { text } = await fetchText(pageUrl.toString(), { headers: { "user-agent": UA.desktop } });
  const clientId =
    text.match(/client_id["'=: ]+([a-zA-Z0-9]{16,})/)?.[1] ||
    (await discoverSoundCloudClientId());
  if (!clientId) throw new ExtractError("failed", "Couldn't read SoundCloud's client id.");

  const { res, json } = await fetchJson<{
    title?: string;
    user?: { username?: string };
    artwork_url?: string;
    duration?: number;
    media?: {
      transcodings?: {
        url: string;
        format?: { protocol?: string; mime_type?: string };
        quality?: string;
      }[];
    };
  }>(`https://api-v2.soundcloud.com/resolve?url=${encodeURIComponent(pageUrl.toString())}&client_id=${clientId}`);
  if (!res.ok) throw new ExtractError("not_found", "SoundCloud couldn't resolve that track.");
  const title = json.title || "SoundCloud";
  const trans = json.media?.transcodings ?? [];
  const progressive = trans.filter((t) => t.format?.protocol === "progressive");
  const pick = progressive[0] ?? trans.find((t) => t.quality === "hq") ?? trans[0];
  if (!pick) throw new ExtractError("no_media", "No stream on that track.");
  const stream = await fetchJson<{ url?: string }>(`${pick.url}?client_id=${clientId}`);
  if (!stream.json.url) throw new ExtractError("no_media", "SoundCloud stream URL was empty.");
  const ext = pick.format?.mime_type?.includes("mpeg") ? "mp3" : "ogg";
  return {
    source: "soundcloud",
    sourceUrl: pageUrl.toString(),
    title,
    author: json.user?.username,
    thumbnail: json.artwork_url?.replace("-large", "-t500x500"),
    duration: json.duration ? json.duration / 1000 : undefined,
    items: [
      {
        id: "sc-1",
        kind: "audio",
        url: stream.json.url,
        filename: `${slug(title)}.${ext}`,
        ext,
        quality: pick.quality ?? "source",
        hasAudio: true,
        hasVideo: false,
        original: pick.quality === "hq" || pick.quality === "sq",
      },
    ],
  };
}

async function discoverSoundCloudClientId() {
  const { text } = await fetchText("https://soundcloud.com", { headers: { "user-agent": UA.desktop } });
  const scripts = [...text.matchAll(/<script[^>]+src="(https:\/\/a-v2\.sndcdn\.com\/assets\/[^"]+\.js)"/g)].map(
    (m) => m[1]!,
  );
  for (const src of scripts.slice(-3)) {
    const { text: js } = await fetchText(src, { headers: { "user-agent": UA.desktop } });
    const id = js.match(/client_id:"([a-zA-Z0-9]{16,})"/)?.[1];
    if (id) return id;
  }
  return null;
}

export async function extractBluesky(pageUrl: URL): Promise<ExtractResult> {
  const m = pageUrl.pathname.match(/\/profile\/([^/]+)\/post\/([^/]+)/);
  if (!m) throw new ExtractError("invalid_url", "Not a Bluesky post link.");
  const actor = decodeURIComponent(m[1]!);
  const rkey = m[2]!;
  const profile = await fetchJson<{ did?: string }>(
    `https://public.api.bsky.app/xrpc/app.bsky.actor.getProfile?actor=${encodeURIComponent(actor)}`,
  );
  const did = profile.json.did;
  if (!did) throw new ExtractError("not_found", "Couldn't resolve that Bluesky profile.");
  const uri = `at://${did}/app.bsky.feed.post/${rkey}`;
  const thread = await fetchJson<{
    thread?: {
      post?: {
        author?: { displayName?: string; handle?: string };
        record?: { text?: string };
        embed?: Record<string, unknown>;
      };
    };
  }>(`https://public.api.bsky.app/xrpc/app.bsky.feed.getPostThread?uri=${encodeURIComponent(uri)}&depth=0`);
  const post = thread.json.thread?.post;
  if (!post) throw new ExtractError("not_found", "Bluesky post not found.");
  const title = post.record?.text?.trim() || "Bluesky";
  const items: MediaItem[] = [];
  collectBsky(post.embed, items, title, did);
  if (!items.length) throw new ExtractError("no_media", "That Bluesky post has no media.");
  return {
    source: "bluesky",
    sourceUrl: pageUrl.toString(),
    title,
    author: post.author?.displayName || post.author?.handle,
    thumbnail: items.find((i) => i.kind === "image")?.url,
    items,
  };
}

function collectBsky(embed: unknown, items: MediaItem[], title: string, did: string) {
  if (!embed || typeof embed !== "object") return;
  const o = embed as Record<string, unknown>;
  const images = o.images as {
    fullsize?: string;
    alt?: string;
    aspectRatio?: { width?: number; height?: number };
  }[] | undefined;
  if (Array.isArray(images)) {
    for (const img of images) {
      if (!img.fullsize) continue;
      items.push({
        id: `bsky-${items.length}`,
        kind: "image",
        url: img.fullsize,
        filename: `${slug(title)}-${items.length + 1}.jpg`,
        ext: extFromUrl(img.fullsize, "jpg"),
        quality: "original",
        width: img.aspectRatio?.width,
        height: img.aspectRatio?.height,
        hasAudio: false,
        hasVideo: false,
        original: true,
      });
    }
  }
  const playlist = typeof o.playlist === "string" ? o.playlist : null;
  const cid = (o.cid as string) || ((o.video as { ref?: { $link?: string } })?.ref?.$link);
  if (playlist) {
    items.push({
      id: `bsky-${items.length}`,
      kind: "video",
      url: playlist,
      filename: `${slug(title)}.m3u8`,
      ext: "m3u8",
      quality: "hls",
      hasAudio: true,
      hasVideo: true,
      original: true,
    });
  }
  if (cid) {
    const blob = `https://bsky.social/xrpc/com.atproto.sync.getBlob?did=${encodeURIComponent(did)}&cid=${encodeURIComponent(cid)}`;
    items.push({
      id: `bsky-blob`,
      kind: "video",
      url: blob,
      filename: `${slug(title)}.mp4`,
      ext: "mp4",
      quality: "original",
      hasAudio: true,
      hasVideo: true,
      original: true,
    });
  }
  if (o.media) collectBsky(o.media, items, title, did);
  if (o.record) collectBsky((o.record as { embed?: unknown }).embed ?? o.record, items, title, did);
}

export async function extractTwitch(pageUrl: URL): Promise<ExtractResult> {
  const clip = pageUrl.hostname.includes("clips.twitch.tv")
    ? pageUrl.pathname.split("/").filter(Boolean)[0]
    : pageUrl.pathname.match(/\/clip\/([^/]+)/)?.[1];
  if (!clip) throw new ExtractError("unsupported", "Only Twitch clips are supported, not live streams.");
  const res = await fetch("https://gql.twitch.tv/gql", {
    method: "POST",
    headers: {
      "client-id": "kimne78kx3ncx6brgo4mv6wki5h1ko",
      "content-type": "application/json",
      "user-agent": UA.desktop,
    },
    body: JSON.stringify({
      query: `query($slug: ID!) { clip(slug: $slug) { title broadcaster { displayName } thumbnailURL(width: 640, height: 360) durationSeconds videoQualities { quality sourceURL } } }`,
      variables: { slug: clip },
    }),
  });
  const json = (await res.json()) as {
    data?: {
      clip?: {
        title?: string;
        broadcaster?: { displayName?: string };
        thumbnailURL?: string;
        durationSeconds?: number;
        videoQualities?: { quality?: string; sourceURL?: string }[];
      };
    };
  };
  const clipData = json.data?.clip;
  if (!clipData) throw new ExtractError("not_found", "Twitch clip not found.");
  const title = clipData.title || clip;
  const items: MediaItem[] = (clipData.videoQualities ?? [])
    .filter((q) => q.sourceURL)
    .map((q, i) => ({
      id: `tw-${i}`,
      kind: "video" as const,
      url: q.sourceURL!,
      filename: `${slug(title)}-${q.quality ?? i}.mp4`,
      ext: "mp4",
      quality: q.quality ? `${q.quality}p` : "source",
      height: q.quality ? Number(q.quality) : undefined,
      hasAudio: true,
      hasVideo: true,
      original: true,
    }));
  items.sort((a, b) => (b.height ?? 0) - (a.height ?? 0));
  if (!items.length) throw new ExtractError("no_media", "No qualities on that clip.");
  return {
    source: "twitch",
    sourceUrl: pageUrl.toString(),
    title,
    author: clipData.broadcaster?.displayName,
    thumbnail: clipData.thumbnailURL,
    duration: clipData.durationSeconds,
    items,
  };
}
