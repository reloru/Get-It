import { detectPlatform } from "./detect";
import { extractDirect, extractGeneric } from "./generic";
import { assertPublicUrl, describeBadUrl, isProbablyMediaUrl } from "./http";
import { extractFacebook, extractInstagram, extractThreads } from "./instagram";
import { extractBluesky, extractSoundCloud, extractTwitch, extractVimeo } from "./more";
import { extractReddit } from "./reddit";
import { extractTikTok } from "./tiktok";
import { extractTwitter } from "./twitter";
import { ExtractError, type ExtractResult, type Prefer } from "./types";
import { extractWikipedia } from "./wikipedia";
import { extractYouTube } from "./youtube";

export { ExtractError } from "./types";
export type { ExtractResult, MediaItem, Prefer, MediaKind } from "./types";
export { pickBest, pickGrab, scoreItem } from "./pick";

export async function extract(rawUrl: string, _opts?: { prefer?: Prefer }): Promise<ExtractResult> {
  let url: URL;
  try {
    url = assertPublicUrl(rawUrl.trim());
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (msg === "blocked") throw new ExtractError("blocked", "That host isn't allowed.");
    throw new ExtractError("invalid_url", describeBadUrl(rawUrl));
  }

  const platform = detectPlatform(url);
  try {
    switch (platform) {
      case "youtube":
        return await extractYouTube(url);
      case "twitter":
        return await extractTwitter(url);
      case "tiktok":
        return await extractTikTok(url);
      case "instagram":
        return await extractInstagram(url);
      case "threads":
        return await extractThreads(url);
      case "facebook":
        return await extractFacebook(url);
      case "reddit":
        return await extractReddit(url);
      case "vimeo":
        return await extractVimeo(url);
      case "soundcloud":
        return await extractSoundCloud(url);
      case "bluesky":
        return await extractBluesky(url);
      case "twitch":
        return await extractTwitch(url);
      case "wikipedia":
        return await extractWikipedia(url);
      case "direct":
        try {
          return await extractDirect(url);
        } catch (err) {
          if (err instanceof ExtractError && err.code === "no_media") {
            return await extractGeneric(url);
          }
          throw err;
        }
      default:
        if (isProbablyMediaUrl(url.href)) {
          try {
            return await extractDirect(url);
          } catch {
            /* page with a file-like path */
          }
        }
        return await extractGeneric(url);
    }
  } catch (err) {
    if (err instanceof ExtractError) throw err;
    throw new ExtractError("failed", err instanceof Error ? err.message : "Extract failed.");
  }
}
