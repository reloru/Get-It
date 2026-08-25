import { existsSync, readdirSync } from "node:fs";

/** Locate a Chromium: $CHROME_PATH, a Playwright install, or a system browser. */
export function findChrome() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const roots = ["/opt/pw-browsers", `${process.env.HOME}/.cache/ms-playwright`];
  for (const parent of roots) {
    let entries = [];
    try {
      entries = readdirSync(parent);
    } catch {
      continue;
    }
    for (const e of entries) {
      if (!e.startsWith("chromium-")) continue;
      const candidate = `${parent}/${e}/chrome-linux/chrome`;
      if (existsSync(candidate)) return candidate;
    }
  }
  for (const p of ["/usr/bin/chromium", "/usr/bin/google-chrome", "/usr/bin/chromium-browser"]) {
    if (existsSync(p)) return p;
  }
  throw new Error("No Chromium found. Set CHROME_PATH to a Chrome or Chromium binary.");
}
