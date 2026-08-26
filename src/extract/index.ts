import { detectPlatform, type Platform } from "./detect";
import { extractDirect } from "./direct";
import { assertPublicUrl, describeBadUrl, isProbablyMediaUrl } from "./http";
import { extractFacebook } from "./facebook";
import { extractSoundCloud, extractVimeo } from "./more";
import { extractPage } from "./page";
import { extractReddit } from "./reddit";
import { extractTwitter } from "./twitter";
import { extractWikipedia } from "./wikipedia";
import { extractYouTube } from "./youtube";
import { ExtractError, noteManifests, type ExtractResult, type Prefer } from "../shared/media";
import { normalizeForDedupe } from "../shared/upgrade";

export { ExtractError } from "../shared/media";
export type { ExtractResult, MediaItem, Prefer, MediaKind } from "../shared/media";
export { pickBest, pickGrab, scoreItem } from "./pick";
export { extractPage, scanHtml } from "./page";

/**
 * Platforms with no server-side extractor, and why.
 *
 * Each of these was tested end to end and could not produce a file: Instagram
 * and Threads answer a logged-out datacenter request with a login wall, and
 * TikTok hands back a 512-byte stub instead of the video. Reaching them needs
 * the session that is in your browser, not on this server — so the dispatcher
 * skips straight to a page scan (og: cards sometimes yield a thumbnail) and
 * says what actually works instead of guessing.
 */
const NEEDS_SESSION: Partial<Record<Platform, string>> = {
  instagram:
    "Instagram shows a logged-out server a login wall, so nothing here can reach a post you can only see because you are signed in. Run the Get It bookmarklet on the post, or shortcut B from Safari — those read the page with your session.",
  threads:
    "Threads requires a session for almost every post. Run the Get It bookmarklet on it, or shortcut B from Safari.",
  tiktok:
    "TikTok answers datacenter IPs with a verification page and serves a 512-byte stub in place of the video. Run the Get It bookmarklet on the video page, or shortcut B from Safari.",
};

/** Extraction works, but the file itself is unreachable from a server. */
const DOWNLOAD_BLOCKED: Partial<Record<Platform, string>> = {
  youtube:
    "YouTube binds media URLs to the IP and session that requested them, so downloading one from this Worker returns 403. It also splits high quality into separate video and audio streams — only the 360p format has both. For YouTube, use yt-dlp locally.",
};

/** A result worth widening: stills only, and not many of them. */
function shouldWiden(result: ExtractResult): boolean {
  return result.items.length < 8 && result.items.every((i) => i.kind === "image");
}

/**
 * A platform extractor returning a handful of stills has usually found the
 * post's headline media and nothing else. On an article or gallery that is a
 * fraction of what is on screen, so merge in a page scan. Platform items keep
 * their position: they are the higher-confidence ones.
 */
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
  const warnings = [...new Set([...(result.warnings ?? []), ...(page.warnings ?? [])])];
  return { ...result, items: [...result.items, ...extra], warnings: warnings.length ? warnings : undefined };
}

export async function extract(rawUrl: string, opts?: { prefer?: Prefer }): Promise<ExtractResult> {
  const result = await runExtract(rawUrl, opts);
  return { ...result, items: noteManifests(result.items) };
}

async function runExtract(rawUrl: string, _opts?: { prefer?: Prefer }): Promise<ExtractResult> {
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
      case "facebook":
        return extractFacebook(url);
      case "reddit":
        return extractReddit(url);
      case "vimeo":
        return extractVimeo(url);
      case "soundcloud":
        return extractSoundCloud(url);
      case "wikipedia":
        return extractWikipedia(url);
      case "direct":
        return extractDirect(url);
      default:
        return null;
    }
  };

  // No extractor to try, and no point spending a round trip pretending.
  const sessionHint = NEEDS_SESSION[platform];
  if (sessionHint) {
    try {
      const page = await extractPage(url);
      if (page.items.length) {
        return { ...page, warnings: [...(page.warnings ?? []), sessionHint] };
      }
    } catch {
      /* fall through to the honest message */
    }
    throw new ExtractError("private", `Nothing on that ${platform} link is reachable without your session.`, sessionHint);
  }

  let primaryError: ExtractError | null = null;
  try {
    const result = await runPlatform();
    if (result?.items.length) {
      const blocked = DOWNLOAD_BLOCKED[platform];
      if (blocked) result.warnings = [...(result.warnings ?? []), blocked];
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
      if (page.items.length) return page;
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

  throw (
    primaryError ??
    new ExtractError(
      "no_media",
      "No media was found at that link.",
      "If you can see it on screen, run the Get It bookmarklet on the page — the server only sees the raw HTML.",
    )
  );
}
