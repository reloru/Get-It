import { readFileSync } from "node:fs";

/**
 * Pull one bundle out of the generated src/bookmarklet-source.ts.
 * The file holds several exported string literals, so match the named one
 * rather than slicing on the first "=" and last ";".
 */
export function readBundle(name) {
  const raw = readFileSync("src/bookmarklet-source.ts", "utf8");
  const m = raw.match(new RegExp(`export const ${name} = ("(?:[^"\\\\]|\\\\.)*");`, "s"));
  if (!m) throw new Error(`No export named ${name} in src/bookmarklet-source.ts — run npm run build:inpage`);
  return JSON.parse(m[1]);
}
