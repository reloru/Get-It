import { describe, expect, it } from "vitest";
import { scanHtml, looksJsRendered } from "../src/extract/page";

const BASE = "https://example.com/post/1";

function urls(html: string, base = BASE) {
  return scanHtml(html, base).items.map((i) => i.url);
}

describe("scanHtml", () => {
  it("finds plain <img src>, resolving relative paths", () => {
    expect(urls(`<img src="/a.jpg"><img src="b.png">`)).toEqual(
      expect.arrayContaining(["https://example.com/a.jpg", "https://example.com/post/b.png"]),
    );
  });

  it("picks the largest candidate out of a srcset", () => {
    const items = scanHtml(`<img src="s.jpg" srcset="s.jpg 320w, m.jpg 800w, l.jpg 1600w">`, BASE).items;
    const l = items.find((i) => i.url.endsWith("l.jpg"));
    expect(l).toBeDefined();
    expect(l!.width).toBe(1600);
  });

  it("handles srcset with pixel-density descriptors", () => {
    const items = scanHtml(`<img srcset="a.png 1x, b.png 3x">`, BASE).items;
    expect(items.some((i) => i.url.endsWith("b.png"))).toBe(true);
  });

  it("reads lazy-loading data attributes", () => {
    const found = urls(`<img src="placeholder.gif" data-src="/real.jpg" data-original="/orig.jpg">`);
    expect(found).toContain("https://example.com/real.jpg");
    expect(found).toContain("https://example.com/orig.jpg");
  });

  it("reads <picture><source srcset>", () => {
    expect(urls(`<picture><source srcset="/hi.webp 2x" type="image/webp"><img src="/lo.jpg"></picture>`)).toEqual(
      expect.arrayContaining(["https://example.com/hi.webp", "https://example.com/lo.jpg"]),
    );
  });

  it("reads video src, poster, and nested sources", () => {
    const items = scanHtml(
      `<video poster="/thumb.jpg" src="/movie.mp4"><source src="/movie.webm" type="video/webm"></video>`,
      BASE,
    ).items;
    const byUrl = Object.fromEntries(items.map((i) => [i.url, i]));
    expect(byUrl["https://example.com/movie.mp4"]?.kind).toBe("video");
    expect(byUrl["https://example.com/movie.webm"]?.kind).toBe("video");
    expect(byUrl["https://example.com/thumb.jpg"]?.kind).toBe("image");
  });

  it("classifies <audio> and its sources as audio", () => {
    const items = scanHtml(`<audio src="/song.mp3"></audio><audio><source src="/x.m4a"></audio>`, BASE).items;
    expect(items.every((i) => i.kind === "audio")).toBe(true);
  });

  it("follows anchors that point at media files but ignores ordinary links", () => {
    const found = urls(`<a href="/full.jpg">big</a><a href="/about">about</a><a href="/doc.pdf">pdf</a>`);
    expect(found).toContain("https://example.com/full.jpg");
    expect(found).not.toContain("https://example.com/about");
    expect(found).not.toContain("https://example.com/doc.pdf");
  });

  it("reads og: and twitter: media tags with dimensions", () => {
    const r = scanHtml(
      `<meta property="og:image" content="https://cdn.example.com/og.jpg">
       <meta property="og:image:width" content="1200">
       <meta property="og:image:height" content="630">
       <meta property="og:video" content="https://cdn.example.com/v.mp4">`,
      BASE,
    );
    const og = r.items.find((i) => i.url.endsWith("og.jpg"))!;
    expect(og.width).toBe(1200);
    expect(og.height).toBe(630);
    expect(r.items.some((i) => i.url.endsWith("v.mp4") && i.kind === "video")).toBe(true);
  });

  it("reads CSS background-image from style attributes and <style> blocks", () => {
    const found = urls(
      `<div style="background-image:url('/bg1.jpg')"></div><style>.hero{background:url(/bg2.png) no-repeat}</style>`,
    );
    expect(found).toContain("https://example.com/bg1.jpg");
    expect(found).toContain("https://example.com/bg2.png");
  });

  it("reads link rel=preload as=image and imagesrcset", () => {
    const found = urls(
      `<link rel="preload" as="image" href="/pre.jpg" imagesrcset="/pre-2x.jpg 2x"><link rel="image_src" href="/legacy.png">`,
    );
    expect(found).toContain("https://example.com/pre.jpg");
    expect(found).toContain("https://example.com/pre-2x.jpg");
    expect(found).toContain("https://example.com/legacy.png");
  });

  it("walks JSON-LD and __NEXT_DATA__ for media urls", () => {
    const found = urls(
      `<script type="application/ld+json">{"@type":"VideoObject","contentUrl":"https://cdn.example.com/ld.mp4"}</script>
       <script id="__NEXT_DATA__" type="application/json">{"props":{"deep":{"gallery":[{"url":"https://cdn.example.com/n1.jpg","width":900,"height":600}]}}}</script>`,
    );
    expect(found).toContain("https://cdn.example.com/ld.mp4");
    expect(found).toContain("https://cdn.example.com/n1.jpg");
  });

  it("recovers escaped urls out of inline state blobs", () => {
    const found = urls(`<script>window.__S={"v":"https:\\/\\/cdn.example.com\\/escaped.mp4"}</script>`);
    expect(found).toContain("https://cdn.example.com/escaped.mp4");
  });

  it("decodes HTML entities in attributes", () => {
    expect(urls(`<img src="/a.jpg?x=1&amp;y=2">`)).toContain("https://example.com/a.jpg?x=1&y=2");
  });

  it("collapses duplicates that differ only by cache-busting params", () => {
    const r = scanHtml(`<img src="/a.jpg?_nc_ohc=1"><img src="/a.jpg?_nc_ohc=2">`, BASE);
    expect(r.items.filter((i) => i.url.includes("/a.jpg")).length).toBe(1);
  });

  it("keeps the richest metadata when the same file appears twice", () => {
    const r = scanHtml(`<img src="/a.jpg"><img src="/a.jpg" width="800" height="600">`, BASE);
    const a = r.items.find((i) => i.url.includes("/a.jpg"))!;
    expect(a.width).toBe(800);
  });

  it("ignores javascript:, about:, and tiny data URIs", () => {
    const found = urls(
      `<a href="javascript:void(0)">x</a><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw="><iframe src="about:blank"></iframe>`,
    );
    expect(found).toEqual([]);
  });

  it("sorts video first, then by pixel area", () => {
    const r = scanHtml(
      `<img src="/small.jpg" width="100" height="100"><img src="/big.jpg" width="4000" height="3000"><video src="/v.mp4"></video>`,
      BASE,
    );
    expect(r.items[0]!.kind).toBe("video");
    expect(r.items[1]!.url).toContain("big.jpg");
  });

  it("returns nothing rather than guessing on a page with no media", () => {
    expect(scanHtml(`<html><body><p>just words</p></body></html>`, BASE).items).toEqual([]);
  });

  it("gives each item a sensible filename and extension", () => {
    const r = scanHtml(`<title>My Post</title><img src="/photos/sunset-over-water.jpg">`, BASE);
    const item = r.items[0]!;
    expect(item.ext).toBe("jpg");
    expect(item.filename).toBe("sunset-over-water.jpg");
  });
});

describe("identifying the original file", () => {
  it("marks an already-present upgrade target as the original", () => {
    // The page links the full-size file and displays a thumbnail of it. The
    // upgrade rule pointing thumbnail -> full is what proves which is which.
    const r = scanHtml(
      `<a href="https://i.redd.it/abc.jpg">full</a>
       <img src="https://preview.redd.it/abc.jpg?width=1024&s=sig" width="1024" height="733">`,
      BASE,
    );
    const original = r.items.find((i) => i.url === "https://i.redd.it/abc.jpg")!;
    expect(original.original).toBe(true);
    // and it inherits the thumbnail's dimensions rather than scoring as unknown
    expect(original.width).toBe(1024);
    expect(original.height).toBe(733);
  });

  it("does not invent an original when no rule points at one", () => {
    const r = scanHtml(`<img src="https://plain.example/a.jpg" width="800" height="600">`, BASE);
    expect(r.items[0]!.original).toBe(false);
  });

  it("rounds fractional og: dimensions", () => {
    const r = scanHtml(
      `<meta property="og:image" content="https://cdn.x/a.jpg">
       <meta property="og:image:width" content="1200">
       <meta property="og:image:height" content="628.272251309">`,
      BASE,
    );
    expect(r.items[0]!.height).toBe(628);
    expect(r.items[0]!.quality).toBe("1200x628");
  });
});

describe("looksJsRendered", () => {
  it("flags an empty SPA shell", () => {
    expect(looksJsRendered(`<html><body><div id="root"></div><script src="/app.js"></script></body></html>`, 0)).toBe(true);
  });
  it("does not flag a real article", () => {
    const article = `<html><body><article>${"real sentence content ".repeat(80)}</article></body></html>`;
    expect(looksJsRendered(article, 0)).toBe(false);
  });
  it("does not flag a page where we already found media", () => {
    expect(looksJsRendered(`<div id="root"></div>`, 9)).toBe(false);
  });
});
