import { detectPlatform } from "./detect";
import { extractDirect } from "./direct";
import { assertPublicUrl, describeBadUrl, isProbablyMediaUrl } from "./http";
import { extractFacebook, extractInstagram, extractThreads } from "./instagram";
import { extractBluesky, extractSoundCloud, extractTwitch, extractVimeo } from "./more";
import { extractPage } from "./page";
import { extractReddit } from "./reddit";
import { extractTikTok } from "./tiktok";
import { extractTwitter } from "./twitter";
import { extractWikipedia } from "./wikipedia";
import { extractYouTube } from "./youtube";
import { ExtractError, type ExtractResult, type Prefer } from "../shared/media";
import { normalizeForDedupe } from "../shared/upgrade";

export { ExtractError } from "../shared/media";
export type { ExtractResult, MediaItem, Prefer, MediaKind } from "../shared/media";
export { pickBest, pickGrab, scoreItem } from "./pick";
export { extractPage, scanHtml } from "./page";

/**
 * Platforms that authenticate and fingerprint aggressively. From a Cloudflare
 * Worker we are an anonymous datacenter IP with no session, so these fail in
 * ways that look like bugs. When they do, say which wall we hit and point at
 * the in-page scanner rather than returning an empty result.
 */
const HARD: Record<string, string> = {
  instagram:
    "Instagram serves logged-out datacenter requests a login wall. Run the Get It bookmarklet on the post in your browser — it reads the page with your session.",
  facebook:
    "Facebook requires a session for almost everything now. Run the Get It bookmarklet on the post in your browser.",
  tiktok:
    "TikTok answers datacenter IPs with a captcha/verification page. Run the Get It bookmarklet on the video page in your browser.",
  youtube:
    "YouTube issues media URLs that are bound to the IP and session that asked for them, so a Worker-fetched link returns 403 when you download it. Use the bookmarklet, or a local yt-dlp, for YouTube video.",
  threads: "Threads requires a session for most posts. Run the Get It bookmarklet on the post.",
};

/** A result worth widening: stills only, and not many of them. */
function shouldWiden(result: ExtractResult): boolean {
  return result.items.length < 8 && result.items.every((i) => i.kind === "image");
}

async function widen(result: ExtractResult, url: URL): Promise<ExtractResult> {
  let page: ExtractResult;
  try {
    page = await extractPage(url);
  } catch {
    return result; // the narrow answer is still a correct answer
  }
  const seen = new Set(result.items.map((i) => normalizeForDedupe(i.url)));
  const extra = page.items.filter((i) => {
    const key = normalizeForDedupe(i.url);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  if (!extra.length) return result;
  return {
    ...result,
    items: [...result.items, ...extra],
    warnings: [...(result.warnings ?? []), ...(page.warnings ?? [])].length
      ? [...new Set([...(result.warnings ?? []), ...(page.warnings ?? [])])]
      : undefined,
  };
}

export async function extract(rawUrl: string, opts?: { prefer?: Prefer }): Promise<ExtractResult> {
  let url: URL;
  try {
    url = assertPublicUrl(String(rawUrl ?? "").trim());
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (msg === "blocked") throw new ExtractError("blocked", "That address is not a public web host.");
    throw new ExtractError("invalid_url", describeBadUrl(rawUrl));
  }

  const platform = detectPlatform(url);

  const runPlatform = async (): Promise<ExtractResult | null> => {
    switch (platform) {
      case "youtube":
        return extractYouTube(url);
      case "twitter":
        return extractTwitter(url);
      case "tiktok":
        return extractTikTok(url);
      case "instagram":
        return extractInstagram(url);
      case "threads":
        return extractThreads(url);
      case "facebook":
        return extractFacebook(url);
      case "reddit":
        return extractReddit(url);
      case "vimeo":
        return extractVimeo(url);
      case "soundcloud":
        return extractSoundCloud(url);
      case "bluesky":
        return extractBluesky(url);
      case "twitch":
        return extractTwitch(url);
      case "wikipedia":
        return extractWikipedia(url);
      case "direct":
        return extractDirect(url);
      default:
        return null;
    }
  };

  let primaryError: ExtractError | null = null;
  try {
    const result = await runPlatform();
    if (result?.items.length) {
      if (HARD[platform] && platform === "youtube") {
        result.warnings = [...(result.warnings ?? []), HARD.youtube!];
      }
      // A platform extractor that returns a handful of stills has usually found
      // the post's headline media and nothing else. On an article or gallery
      // that is a fraction of what is on screen, so widen with a page scan and
      // merge. Platform items stay first: they are the higher-confidence ones.
      if (platform !== "direct" && shouldWiden(result)) {
        return await widen(result, url);
      }
      return result;
    }
  } catch (err) {
    primaryError =
      err instanceof ExtractError ? err : new ExtractError("failed", err instanceof Error ? err.message : "Extract failed.");
  }

  // Every platform extractor falls through to a full page scan. The old build
  // gave up here, which is why so many links came back with nothing.
  if (platform !== "direct") {
    try {
      const page = await extractPage(url);
      if (page.items.length) {
        if (HARD[platform]) page.warnings = [...(page.warnings ?? []), HARD[platform]!];
        return page;
      }
    } catch (pageErr) {
      if (!primaryError && pageErr instanceof ExtractError) primaryError = pageErr;
    }
  } else if (isProbablyMediaUrl(url.href)) {
    // A file-looking URL that failed the direct probe is worth one page scan.
    try {
      const page = await extractPage(url);
      if (page.items.length) return page;
    } catch {
      /* keep the direct error */
    }
  }

  if (HARD[platform]) {
    throw new ExtractError(
      primaryError?.code === "invalid_url" ? "invalid_url" : "private",
      primaryError?.message ?? `Could not read that ${platform} link from the server.`,
      HARD[platform],
    );
  }
  throw (
    primaryError ??
    new ExtractError(
      "no_media",
      "No media was found at that link.",
      "If you can see it on screen, run the Get It bookmarklet on the page — the server only sees the raw HTML.",
    )
  );
}
