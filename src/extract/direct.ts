import {
  ExtractError,
  extFromMime,
  extFromUrl,
  kindFromMimeOrUrl,
  sniffMime,
  baseMime,
  type ExtractResult,
} from "../shared/media";
import { fetchOk, UA } from "./http";

/** A URL that points straight at a media file. Verified, not assumed. */
export async function extractDirect(target: URL): Promise<ExtractResult> {
  let mime: string | null = null;
  let size: number | undefined;
  let sniffed: string | null = null;

  try {
    // A ranged GET tells us the type, the size, and the first bytes in one trip.
    const probe = await fetchOk(target.toString(), {
      headers: { "user-agent": UA.desktop, accept: "*/*", range: "bytes=0-2047" },
      timeoutMs: 15000,
    });
    mime = probe.headers.get("content-type");
    const len = probe.headers.get("content-range")?.split("/")[1] || probe.headers.get("content-length");
    if (len && Number.isFinite(Number(len))) size = Number(len);
    const buf = new Uint8Array(await probe.arrayBuffer());
    sniffed = sniffMime(buf);
    if (!probe.ok && probe.status !== 206) {
      throw new ExtractError("upstream", `That URL returned HTTP ${probe.status}.`);
    }
  } catch (err) {
    if (err instanceof ExtractError) throw err;
    // Some CDNs refuse ranged requests; fall back to classifying by URL.
  }

  // Trust the bytes over the header: CDNs mislabel constantly, and an HTML
  // error page served as "video/mp4" is exactly how you end up with a 2 KB
  // ".mp4" that will not play.
  const effective = sniffed ?? mime;
  if (effective && /^(text\/html|application\/(json|xml|javascript))/i.test(baseMime(effective))) {
    throw new ExtractError("no_media", "That link returns a web page, not a media file.");
  }

  const kind = kindFromMimeOrUrl(effective, target.toString());
  if (!kind) throw new ExtractError("no_media", "That link is not a recognised image, video, or audio file.");

  const ext = extFromMime(effective, extFromUrl(target.toString(), kind === "image" ? "jpg" : kind === "audio" ? "mp3" : "mp4"));
  const name = decodeURIComponent(target.pathname.split("/").pop() || "").split("?")[0] || `file.${ext}`;

  return {
    source: "direct",
    sourceUrl: target.toString(),
    title: name,
    items: [
      {
        id: "direct",
        kind,
        url: target.toString(),
        filename: /\.[a-z0-9]{2,5}$/i.test(name) ? name : `${name}.${ext}`,
        ext,
        mime: baseMime(effective) || undefined,
        quality: "original",
        size,
        hasAudio: kind !== "image",
        hasVideo: kind === "video",
        original: true,
        via: "direct",
      },
    ],
  };
}
