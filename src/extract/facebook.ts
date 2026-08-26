/**
 * Facebook — public videos and reels only.
 *
 * Salvaged from the Meta extractor this replaces, which brute-forced up to 28
 * HTTP requests across seven URL shapes and two user-agents. Exactly one of
 * those attempts ever mattered: the public embed player at plugins/video.php,
 * which Facebook serves logged-out because it is meant to be iframed into other
 * people's sites. Everything else was noise.
 *
 * Anything not public is out of reach from a server by definition. The
 * dispatcher points those at the in-page scanner instead of guessing.
 */

import { ExtractError, slug, type ExtractResult, type MediaItem } from "../shared/media";
import { decodeEntities } from "../shared/html";
import { fetchText, UA } from "./http";

/** Video source keys Facebook embeds expose, best quality first. */
const SRC_KEYS: Array<[key: string, quality: string]> = [
  ["hd_src_no_ratelimit", "HD"],
  ["playable_url_quality_hd", "HD"],
  ["browser_native_hd_url", "HD"],
  ["hd_src", "HD"],
  ["sd_src_no_ratelimit", "SD"],
  ["playable_url", "SD"],
  ["browser_native_sd_url", "SD"],
  ["sd_src", "SD"],
];

/** Facebook escapes URLs as \/ and % inside its inline JSON. */
function unescapeJson(text: string): string {
  return text
    .replace(/\\\//g, "/")
    .replace(/\\u0025/gi, "%")
    .replace(/\\u0026/gi, "&")
    .replace(/\\u003[dD]/g, "=");
}

/** The canonical public permalink for whatever shape of Facebook URL we got. */
export function canonicalFacebookUrl(pageUrl: URL): string {
  const reel = pageUrl.pathname.match(/\/reel\/(\d+)/)?.[1];
  if (reel) return `https://www.facebook.com/reel/${reel}/`;
  const video =
    pageUrl.searchParams.get("v") || pageUrl.pathname.match(/\/videos\/(?:[^/]+\/)?(\d+)/)?.[1];
  if (video) return `https://www.facebook.com/watch/?v=${video}`;
  return pageUrl.toString();
}

export async function extractFacebook(pageUrl: URL): Promise<ExtractResult> {
  const href = canonicalFacebookUrl(pageUrl);
  const embed = `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(href)}&show_text=false`;

  let text: string;
  try {
    const res = await fetchText(embed, {
      headers: {
        "user-agent": UA.desktop,
        accept: "text/html,application/xhtml+xml",
        referer: "https://www.facebook.com/",
      },
      timeoutMs: 15000,
    });
    text = res.text;
  } catch {
    throw new ExtractError("upstream", "Facebook's embed player did not respond.");
  }

  const decoded = unescapeJson(text);
  const title =
    decodeEntities(text.match(/property="og:title"[^>]+content="([^"]+)"/i)?.[1] ?? "").trim() || "Facebook video";
  const clean = /^(facebook|connection_quality|log in|error)$/i.test(title) ? "Facebook video" : title;

  const items: MediaItem[] = [];
  const seen = new Set<string>();
  for (const [key, quality] of SRC_KEYS) {
    for (const m of decoded.matchAll(new RegExp(`"${key}"\\s*:\\s*"([^"]+)"`, "g"))) {
      const url = m[1]!;
      if (!/^https?:\/\//.test(url) || seen.has(url)) continue;
      seen.add(url);
      items.push({
        id: `fb-${items.length}`,
        kind: "video",
        url,
        filename: `${slug(clean)}${quality === "HD" ? "" : "-sd"}.mp4`,
        ext: "mp4",
        quality,
        hasAudio: true,
        hasVideo: true,
        original: quality === "HD",
        via: `facebook:${key}`,
        referer: "https://www.facebook.com/",
      });
    }
  }

  if (!items.length) {
    throw new ExtractError(
      "private",
      "Facebook's public embed player returned no video for that link.",
      "Either it is not a public video, or it needs your session. Run the Get It bookmarklet on the post, or shortcut B from Safari.",
    );
  }

  return { source: "facebook", sourceUrl: href, title: clean, items };
}
