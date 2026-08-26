export type Platform =
  | "youtube"
  | "twitter"
  | "facebook"
  | "reddit"
  | "vimeo"
  | "soundcloud"
  | "wikipedia"
  | "instagram"
  | "threads"
  | "tiktok"
  | "direct"
  | "generic";

/**
 * Two kinds of entry here.
 *
 * Most name a platform we have a working server-side extractor for. The last
 * group — instagram, threads, tiktok — have no extractor on purpose: a
 * logged-out datacenter request cannot reach their content, and pretending
 * otherwise is what made this app feel broken. They are still detected so the
 * dispatcher can skip the pointless round trip and say what will actually work.
 */
const HOST: Array<[RegExp, Platform]> = [
  [/(^|\.)youtube\.com$|(^|\.)youtu\.be$|(^|\.)youtube-nocookie\.com$/, "youtube"],
  [/(^|\.)twitter\.com$|(^|\.)x\.com$|(^|\.)t\.co$|(^|\.)fxtwitter\.com$|(^|\.)vxtwitter\.com$|(^|\.)fixupx\.com$/, "twitter"],
  [/(^|\.)facebook\.com$|(^|\.)fb\.watch$|(^|\.)fb\.com$|(^|\.)fb\.me$/, "facebook"],
  [/(^|\.)reddit\.com$|(^|\.)redd\.it$/, "reddit"],
  [/(^|\.)vimeo\.com$/, "vimeo"],
  [/(^|\.)soundcloud\.com$|(^|\.)on\.soundcloud\.com$/, "soundcloud"],
  [/(^|\.)wikipedia\.org$|(^|\.)wikimedia\.org$|(^|\.)wikidata\.org$/, "wikipedia"],
  [/(^|\.)instagram\.com$|(^|\.)instagr\.am$|(^|\.)ddinstagram\.com$|(^|\.)kkinstagram\.com$/, "instagram"],
  [/(^|\.)threads\.net$|(^|\.)threads\.com$/, "threads"],
  [/(^|\.)tiktok\.com$/, "tiktok"],
];

export function detectPlatform(url: URL): Platform {
  const host = url.hostname.replace(/^www\./, "").toLowerCase();
  // Wikimedia binaries are files, not File: description pages.
  if (host === "upload.wikimedia.org") return "direct";
  for (const [re, platform] of HOST) {
    if (re.test(host)) return platform;
  }
  if (/\.(mp4|m4v|mov|webm|mkv|mp3|m4a|aac|wav|flac|ogg|opus|jpe?g|png|webp|gif|avif)(\?|#|$)/i.test(url.href)) {
    return "direct";
  }
  return "generic";
}
