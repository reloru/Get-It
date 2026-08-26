/**
 * Verify the iOS Shortcuts payload.
 *
 * Simulates what "Run JavaScript on Web Page" does: define a global
 * completion(), inject the built script, and check the dictionary it hands
 * back is the shape the shortcut's later actions expect. Opt-in
 * (`npm run test:shortcut`) so `npm test` stays hermetic.
 *
 * This covers the JavaScript only. Whether Shortcuts wires the actions
 * together correctly can only be checked on an iOS device.
 */
import { chromium } from "playwright-core";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { readBundle } from "./read-bundle.mjs";
import { findChrome } from "./find-chrome.mjs";

const code = readBundle("shortcutSource");

const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAMgAAADIAQMAAACXljzdAAAAA1BMVEVGgrQnEnKtAAAAHUlEQVRoge3BAQ0AAADCoPdPbQ43oAAAAAAAAAB4DSQgAAGRnJ4nAAAAAElFTkSuQmCC","base64");
const onePixel = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==","base64");
const server = createServer((req,res)=>{
  const p = req.url.split("?")[0];
  if (p.endsWith(".html") || p === "/") {
    res.writeHead(200,{"content-type":"text/html"});
    res.end(readFileSync("test/fixtures" + (p === "/" ? "/kitchen-sink.html" : p)));
    return;
  }
  res.writeHead(200,{"content-type":"image/png"});
  res.end(p === "/tracker.gif" ? onePixel : png);
});
await new Promise(r=>server.listen(0,"127.0.0.1",r));
const base = `http://127.0.0.1:${server.address().port}`;

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? findChrome(), args:["--no-sandbox","--disable-dev-shm-usage"] });
const page = await browser.newPage();
page.on("pageerror", e => console.log("  PAGE ERROR:", e.message));
await page.goto(base + "/kitchen-sink.html", { waitUntil: "networkidle" });

// Shortcuts injects a global `completion`; the payload must call it exactly once.
await page.evaluate(() => {
  window.__calls = [];
  window.completion = (r) => window.__calls.push(r);
});
await page.addScriptTag({ content: code });

const out = await page.evaluate(() => ({ calls: window.__calls.length, payload: window.__calls[0] }));
const p = out.payload;
console.log(`completion() called: ${out.calls} time(s)  ${out.calls === 1 ? "PASS" : "FAIL"}\n`);
console.log(`  title        ${JSON.stringify(p.title)}`);
console.log(`  pageUrl      ${p.pageUrl}`);
console.log(`  count        ${p.count}`);
console.log(`  urls         ${p.urls.length}`);
console.log(`  images       ${p.images.length}    videos ${p.videos.length}    audio ${p.audio.length}`);
console.log(`  best         ${p.bestKind}  ${p.bestFilename}  ${p.best.slice(0,60)}`);
console.log(`  items[0]     ${JSON.stringify(p.items[0])}`);
p.notes.forEach(n => console.log(`  note         ${n.slice(0,95)}`));

const checks = [
  ["only fetchable http(s) urls", p.urls.every(u => /^https?:/.test(u))],
  ["no data: or blob: leaked",    !p.urls.some(u => /^(data|blob):/.test(u))],
  ["kind buckets sum to count",   p.images.length + p.videos.length + p.audio.length === p.count],
  ["best is one of urls",         p.urls.includes(p.best)],
  ["JSON-serialisable for Shortcuts", (() => { try { JSON.parse(JSON.stringify(p)); return true; } catch { return false; } })()],
  ["payload under 100 KB",        JSON.stringify(p).length < 100000],
];
console.log();
let bad = 0;
for (const [label, ok] of checks) { console.log(`  ${ok ? "PASS" : "FAIL"}  ${label}`); if (!ok) bad++; }
console.log(`\n  serialized payload: ${(JSON.stringify(p).length/1024).toFixed(1)} KB`);
await browser.close(); server.close();
process.exit(bad ? 1 : 0);
