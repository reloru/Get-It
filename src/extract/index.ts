import { detectPlatform } from "./detect";
import { extractDirect, extractGeneric } from "./generic";
import { assertPublicUrl, isProbablyMediaUrl } from "./http";
import { extractFacebook, extractInstagram, extractThreads } from "./instagram";
import { extractBluesky, extractSoundCloud, extractTwitch, extractVimeo } from "./more";
import { extractReddit } from "./reddit";
import { extractTikTok } from "./tiktok";
import { extractTwitter } from "./twitter";
import { ExtractError, type ExtractResult, type Prefer } from "./types";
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
    throw new ExtractError("invalid_url", "Paste a full http(s) link.");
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
      case "direct":
        return await extractDirect(url);
      default:
        if (isProbablyMediaUrl(url.href)) return await extractDirect(url);
        return await extractGeneric(url);
    }
  } catch (err) {
    if (err instanceof ExtractError) {
      if (err.code === "no_media" && platform === "generic") {
        throw err;
      }
      // Don't paper over dedicated extractors with Open Graph embeds
      // (YouTube's og:video is the player, not a file).
      if (platform !== "generic" && platform !== "direct" && err.code === "no_media") {
        throw err;
      }
      throw err;
    }
    throw new ExtractError("failed", err instanceof Error ? err.message : "Extract failed.");
  }
}
