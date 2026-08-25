/**
 * Network-backed checks. Skipped by default so `npm test` stays hermetic.
 * Run with: npm run test:live
 *
 * These exist because the previous build's failures were all of the kind unit
 * tests cannot catch: a UA that real sites refuse, and media URLs that resolve
 * but 403 on download.
 */
import { describe, expect, it } from "vitest";
import { extractPage, scanHtml } from "../src/extract/page";
import { fetchBest } from "../src/extract/http";

const live = process.env.LIVE === "1" ? describe : describe.skip;

live("live extraction", () => {
  it("finds the images on a Wikipedia article", async () => {
    const r = await extractPage(new URL("https://en.wikipedia.org/wiki/Cat"));
    expect(r.items.length).toBeGreaterThan(20);
    expect(r.items.some((i) => i.kind === "image")).toBe(true);
    // The upgrade rules should surface at least one Commons original.
    expect(r.items.some((i) => /upload\.wikimedia\.org/.test(i.url) && !/\/thumb\//.test(i.url))).toBe(true);
  }, 40000);

  it("does not get a near-empty body from a real browser UA", async () => {
    const { text, status } = await fetchBest("https://en.wikipedia.org/wiki/Cat");
    expect(status).toBe(200);
    // The old crawler UA got 105 bytes here.
    expect(text.length).toBeGreaterThan(100_000);
  }, 40000);

  it("extracts media from a news homepage", async () => {
    const r = await extractPage(new URL("https://www.nasa.gov/"));
    expect(r.items.length).toBeGreaterThan(3);
  }, 40000);

  it("explains itself instead of returning nothing on a JS-only page", async () => {
    // Unsplash ships a ~7 KB shell; there is no honest server-side answer.
    await expect(extractPage(new URL("https://unsplash.com/"))).rejects.toMatchObject({
      hint: expect.stringMatching(/bookmarklet|JavaScript|login/i),
    });
  }, 40000);

  it("scans a fetched page consistently with what the HTML contains", async () => {
    const { text, finalUrl } = await fetchBest("https://en.wikipedia.org/wiki/Cat");
    const imgTags = (text.match(/<img\b/gi) ?? []).length;
    const found = scanHtml(text, finalUrl).items.filter((i) => i.kind === "image").length;
    // We should be within reach of the raw tag count, not an order of magnitude below.
    expect(found).toBeGreaterThan(imgTags * 0.5);
  }, 40000);
});
