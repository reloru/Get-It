/**
 * Browser verification for the built bookmarklet.
 *
 * Loads the generated /bookmarklet.js bundle into real Chromium against a
 * fixture that exercises every collector, and asserts each one found its
 * target. Opt-in (`npm run test:browser`) so `npm test` stays hermetic.
 */
import { chromium } from "playwright-core";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { readBundle } from "./read-bundle.mjs";
import { findChrome } from "./find-chrome.mjs";

const code = readBundle("bookmarkletSource");

const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAMgAAADICAIAAAAiOjnJAAABeElEQVR42u3SMQ0AAAgEsVeHMDQhEBMMDE2q4HKpHjgXCTAWxsJYYCyMhbHAWBgLY4GxMBbGAmNhLIwFxsJYGAuMhbEwFhgLY2EsMBbGwlhgLIyFscBYGAtjgbEwFsYCY2EsjAXGwlgYC4yFsTAWGAtjYSwwFsbCWGAsjIWxwFgYC2OBsTAWxgJjYSyMBcbCWBgLjIWxMBYYC2NhLDAWxsJYYCyMhbHAWBgLY4GxMBbGAmNhLIyFsVTAWBgLY4GxMBbGAmNhLIwFxsJYGAuMhbEwFhgLY2EsMBbGwlhgLIyFscBYGAtjgbEwFsYCY2EsjAXGwlgYC4yFsTAWGAtjYSwwFsbCWGAsjIWxwFgYC2OBsTAWxgJjYSyMBcbCWBgLjIWxMBYYC2NhLDAWxsJYYCyMhbHAWBgLY4GxMBbGAmNhLIwFxsJYGAtjqYCxMBbGAmNhLIwFxsJYGAuMhbEwFhgLY2EsMBbGwlhgLIyFscBYGAtjgbH4ZgHTqvyKw+KRzwAAAABJRU5ErkJggg==", "base64"); // a real 200x200 image, so naturalWidth is realistic
const onePixel = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

const server = createServer((req, res) => {
  const path = req.url.split("?")[0];
  if (path.endsWith(".html") || path === "/") {
    const f = path === "/" ? "/kitchen-sink.html" : path;
    res.writeHead(200, { "content-type": "text/html" });
    res.end(readFileSync("test/fixtures" + f));
    return;
  }
  // Everything is a real 200x200 image except the tracker, which is a true 1x1
  // so the icon/pixel filter is exercised honestly.
  res.writeHead(200, { "content-type": "image/png" });
  res.end(path === "/tracker.gif" ? onePixel : png);
});
await new Promise(r => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;

const browser = await chromium.launch({
  executablePath: findChrome(),
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});
const page = await browser.newPage();
page.on("pageerror", e => console.log("  PAGE ERROR:", e.message));
await page.goto(base + "/kitchen-sink.html", { waitUntil: "networkidle" });
await page.addScriptTag({ content: code });

const r = await page.evaluate(() => {
  const { payload } = window.__getIt({});
  return {
    urls: payload.items.map(i => i.url),
    kinds: payload.items.reduce((a, i) => (a[i.kind] = (a[i.kind] || 0) + 1, a), {}),
    counts: payload.counts,
    warnings: payload.warnings,
    overlay: !!document.getElementById("get-it-overlay"),
    total: payload.items.length,
  };
});

const want = {
  "plain <img>": "/plain.jpg",
  "srcset largest": "/large.jpg",
  "lazy data-src": "/lazy-real.jpg",
  "lazy data-original": "/lazy-orig.jpg",
  "comma in srcset url": "cdn.test/w_300,h_200/pic.jpg",
  "picture source": "/modern.webp",
  "video source mp4": "/movie.mp4",
  "video source webm": "/movie.webm",
  "video poster": "/poster.jpg",
  "audio": "/track.mp3",
  "anchor to media": "/download-me.png",
  "css <style> background": "/css-hero.jpg",
  "css inline background": "/inline-bg.png",
  "og:image": "/og-card.jpg",
  "og:video": "/promo.mp4",
  "link preload": "/preloaded.avif",
  "JSON-LD": "cdn.test/ld-video.mp4",
  "__NEXT_DATA__": "cdn.test/next-image.jpg",
  "shadow DOM img": "/inside-shadow.jpg",
  "shadow DOM video": "/shadow-clip.mp4",
  "same-origin iframe": "/inside-iframe.jpg",
  "wikimedia full-res upgrade": "commons/1/15/Cat.jpg",
  "inline SVG": "data:image/svg+xml",
  "canvas export": "data:image/png",
};
const joined = r.urls.join(" ");
let pass = 0, fail = 0;
console.log(`\nBundle ran in Chromium. ${r.total} items, ${JSON.stringify(r.kinds)}, overlay mounted: ${r.overlay}\n`);
for (const [label, needle] of Object.entries(want)) {
  const ok = joined.includes(needle);
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${label}`);
  ok ? pass++ : fail++;
}
console.log(`\n  excluded 1x1 tracking pixel: ${joined.includes("/tracker.gif") ? "FAIL (kept it)" : "PASS"}`);
console.log(`  excluded non-media anchor:   ${joined.includes("/not-media") ? "FAIL (kept it)" : "PASS"}`);
console.log(`\n  ${pass}/${pass + fail} collectors verified in a real browser`);
r.warnings.forEach(w => console.log(`  ! ${w.slice(0, 100)}`));

await browser.close();
server.close();
process.exit(fail ? 1 : 0);
