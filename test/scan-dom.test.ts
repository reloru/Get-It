/**
 * The in-page scanner is the piece a server cannot replicate, so it gets a
 * real DOM to run against rather than string assertions.
 */
import { Window } from "happy-dom";
import { beforeEach, describe, expect, it } from "vitest";
import { cssUrls, largestFromSrcset, scanDocument } from "../src/inpage/scan";

const BASE = "https://example.com/gallery";

function docFrom(body: string): Document {
  const win = new Window({ url: BASE });
  win.document.write(`<!doctype html><html><head><title>Gallery</title></head><body>${body}</body></html>`);
  return win.document as unknown as Document;
}

const urlsOf = (body: string) => scanDocument(docFrom(body)).items.map((i) => i.url);

describe("largestFromSrcset", () => {
  it("picks the widest w descriptor", () => {
    expect(largestFromSrcset("a.jpg 320w, b.jpg 1600w, c.jpg 800w", BASE)).toMatchObject({
      url: "https://example.com/b.jpg",
      width: 1600,
    });
  });
  it("picks the highest density when there are no widths", () => {
    expect(largestFromSrcset("a.png 1x, b.png 3x", BASE)?.url).toBe("https://example.com/b.png");
  });
  it("tolerates commas inside urls", () => {
    expect(largestFromSrcset("https://cdn.x/a,b/c.jpg 400w", BASE)?.url).toBe("https://cdn.x/a,b/c.jpg");
  });
  it("returns null on junk", () => {
    expect(largestFromSrcset("   ", BASE)).toBeNull();
  });
});

describe("cssUrls", () => {
  it("reads quoted and unquoted url()", () => {
    expect(cssUrls(`url("a.jpg"), url(b.png), url('c.webp')`, BASE)).toEqual([
      "https://example.com/a.jpg",
      "https://example.com/b.png",
      "https://example.com/c.webp",
    ]);
  });
});

describe("scanDocument", () => {
  it("finds images the page is actually displaying", () => {
    const found = urlsOf(`<img src="/one.jpg"><img src="/two.png">`);
    expect(found).toContain("https://example.com/one.jpg");
    expect(found).toContain("https://example.com/two.png");
  });

  it("descends into shadow DOM, which no HTML scraper can reach", () => {
    const doc = docFrom(`<div id="host"></div>`);
    const host = doc.getElementById("host")!;
    const root = host.attachShadow({ mode: "open" });
    root.innerHTML = `<img src="/inside-shadow.jpg">`;
    const found = scanDocument(doc).items.map((i) => i.url);
    expect(found).toContain("https://example.com/inside-shadow.jpg");
  });

  it("reports a MediaSource video as a note instead of a broken url", () => {
    const doc = docFrom(`<video id="v" poster="/p.jpg"></video>`);
    const v = doc.getElementById("v")! as HTMLVideoElement;
    Object.defineProperty(v, "currentSrc", { value: "blob:https://example.com/abcd", configurable: true });
    const items = scanDocument(doc).items;
    const blob = items.find((i) => i.url.startsWith("blob:"))!;
    expect(blob.note).toMatch(/MediaSource/i);
    // The poster still comes back as a real, savable file.
    expect(items.some((i) => i.url === "https://example.com/p.jpg")).toBe(true);
  });

  it("offers the full-resolution twin of a resized CDN image", () => {
    const found = urlsOf(
      `<img src="https://upload.wikimedia.org/wikipedia/commons/thumb/1/15/Cat.jpg/330px-Cat.jpg">`,
    );
    expect(found).toContain("https://upload.wikimedia.org/wikipedia/commons/1/15/Cat.jpg");
  });

  it("filters out icons and tracking pixels once dimensions are known", () => {
    const doc = docFrom(`<img id="px" src="/pixel.gif"><img id="big" src="/photo.jpg">`);
    const px = doc.getElementById("px")!;
    const big = doc.getElementById("big")!;
    Object.defineProperty(px, "naturalWidth", { value: 1 });
    Object.defineProperty(px, "naturalHeight", { value: 1 });
    Object.defineProperty(big, "naturalWidth", { value: 2400 });
    Object.defineProperty(big, "naturalHeight", { value: 1600 });
    const found = scanDocument(doc).items.map((i) => i.url);
    expect(found).not.toContain("https://example.com/pixel.gif");
    expect(found).toContain("https://example.com/photo.jpg");
  });

  it("ignores JSON-embedded images once the DOM shows a real one of that kind", () => {
    // Feed-style SPAs (Instagram et al.) ship one big state blob that carries
    // prefetched data for other posts alongside the one on screen. When the
    // current post already rendered as a real <img>, that JSON noise — other
    // accounts' photos — must not leak into the result.
    const doc = docFrom(
      `<img src="https://cdn.example.com/current-post.jpg">
       <script type="application/json">{"feed":[{"display_url":"https://cdn.example.com/someone-elses-post.jpg"}]}</script>`,
    );
    const found = scanDocument(doc).items.map((i) => i.url);
    expect(found).toContain("https://cdn.example.com/current-post.jpg");
    expect(found).not.toContain("https://cdn.example.com/someone-elses-post.jpg");
  });

  it("still falls back to JSON when the DOM has no media of that kind at all", () => {
    const doc = docFrom(
      `<script type="application/json">{"gallery":[{"url":"https://cdn.example.com/only-in-json.jpg"}]}</script>`,
    );
    const found = scanDocument(doc).items.map((i) => i.url);
    expect(found).toContain("https://cdn.example.com/only-in-json.jpg");
  });

  it("warns when a cross-origin iframe blocks the scan", () => {
    const payload = scanDocument(docFrom(`<iframe src="https://other.example/embed"></iframe>`));
    expect(payload.warnings.join(" ")).toMatch(/cross-origin iframe/i);
  });

  it("records where each item came from", () => {
    const payload = scanDocument(docFrom(`<img src="/a.jpg" data-src="/b.jpg">`));
    expect(payload.items.map((i) => i.via)).toEqual(expect.arrayContaining(["img", "img[data-src]"]));
    expect(payload.counts["img"]).toBeGreaterThan(0);
  });

  it("carries the page url so downloads can send a Referer", () => {
    const payload = scanDocument(docFrom(`<img src="/a.jpg">`));
    expect(payload.items[0]!.referer).toBe(BASE + "");
    expect(payload.pageUrl).toContain("example.com");
  });

  it("returns an explanation rather than an empty result on a bare page", () => {
    const payload = scanDocument(docFrom(`<p>nothing here</p>`));
    expect(payload.items).toEqual([]);
    expect(payload.warnings.join(" ")).toMatch(/rendered page/i);
  });
});
