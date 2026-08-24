export type Platform =
  | "youtube"
  | "twitter"
  | "tiktok"
  | "instagram"
  | "threads"
  | "reddit"
  | "vimeo"
  | "soundcloud"
  | "bluesky"
  | "twitch"
  | "facebook"
  | "direct"
  | "generic";

const HOST: Array<[RegExp, Platform]> = [
  [/(^|\.)youtube\.com$|(^|\.)youtu\.be$|(^|\.)youtube-nocookie\.com$|(^|\.)music\.youtube\.com$/, "youtube"],
  [/(^|\.)twitter\.com$|(^|\.)x\.com$|(^|\.)t\.co$|(^|\.)fxtwitter\.com$|(^|\.)vxtwitter\.com$|(^|\.)fixupx\.com$/, "twitter"],
  [/(^|\.)tiktok\.com$|(^|\.)vm\.tiktok\.com$|(^|\.)vt\.tiktok\.com$/, "tiktok"],
  [/(^|\.)instagram\.com$|(^|\.)instagr\.am$/, "instagram"],
  [/(^|\.)threads\.net$|(^|\.)threads\.com$/, "threads"],
  [/(^|\.)reddit\.com$|(^|\.)redd\.it$/, "reddit"],
  [/(^|\.)vimeo\.com$|(^|\.)player\.vimeo\.com$/, "vimeo"],
  [/(^|\.)soundcloud\.com$|(^|\.)on\.soundcloud\.com$/, "soundcloud"],
  [/(^|\.)bsky\.app$|(^|\.)bsky\.social$/, "bluesky"],
  [/(^|\.)twitch\.tv$|(^|\.)clips\.twitch\.tv$/, "twitch"],
  [/(^|\.)facebook\.com$|(^|\.)fb\.watch$|(^|\.)fb\.com$/, "facebook"],
];

export function detectPlatform(url: URL): Platform {
  const host = url.hostname.replace(/^www\./, "").toLowerCase();
  for (const [re, platform] of HOST) {
    if (re.test(host)) return platform;
  }
  if (/\.(mp4|m4v|mov|webm|mkv|mp3|m4a|aac|wav|flac|ogg|opus|jpg|jpeg|png|webp|gif|avif)(\?|#|$)/i.test(url.href)) {
    return "direct";
  }
  return "generic";
}
