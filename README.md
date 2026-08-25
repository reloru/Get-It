# Get It

A personal media grabber: **a scanner that runs inside the page you are looking at**, plus a Cloudflare Worker that handles link-pasting, downloads, and the iOS share sheet.

---

## Why there are two halves

The first version of this app was only a Worker: you gave it a URL, it fetched that URL, and it looked for media. That approach has a ceiling it cannot get past, and hitting that ceiling is what made it feel broken.

When a Worker fetches a page it is:

- **logged out** — no cookies, no session, so anything private or follower-only is invisible;
- **on a datacenter IP** — which many sites answer with a captcha, a login wall, or a plain 403;
- **not running JavaScript** — so a modern single-page app returns an empty shell with no media in it at all.

Measured, not guessed:

| Page | What the Worker's fetch sees |
| --- | --- |
| `en.wikipedia.org/wiki/Cat` with the old crawler User-Agent | **105 bytes** — Wikipedia's "Unauthorized request… contact bot-traffic@wikimedia.org" |
| `en.wikipedia.org/wiki/Cat` with a browser User-Agent | 1.5 MB, 56 `<img>`, 51 `srcset`, 38 media links |
| `unsplash.com` | HTTP 401 and a 7 KB shell — the photos are all client-side |
| `reddit.com/…/.json` | HTTP 403, a 189 KB block page |
| A YouTube media URL, fetched server-side | HTTP 403 — the URL is bound to the IP and session that requested it |

So: **the in-page scanner is the real product**, and the Worker is the useful supporting cast.

---

## The two paths

### 1. In-page scanner — use this one

Runs in the page you are actually looking at, so it sees the rendered DOM, your session, and lazy-loaded images that have already painted. It collects:

- `<img>` — including `currentSrc` (the variant the browser actually chose), full `srcset` parsing, and eight different lazy-load `data-*` attributes
- `<picture><source>`, `<video>`, `<audio>`, `<source>`, and `poster` frames
- CSS `background-image`, `mask-image`, and `border-image` from **computed** styles
- `<a href>` pointing at media, `<link rel=preload as=image>`, `imagesrcset`
- Open Graph / Twitter Card / JSON-LD / `__NEXT_DATA__` / `__NUXT__` / Apollo and Redux state blobs
- inline `<svg>` (serialised) and `<canvas>` (via `toDataURL`, when not cross-origin tainted)
- **shadow DOM** and **same-origin iframes**, recursively

Then it upgrades what it found to full resolution where the CDN allows it — Wikimedia `/thumb/`, Twitter `name=orig`, Reddit `preview` → `i.redd.it`, WordPress, Shopify, Cloudinary, YouTube thumbnails, and generic `?width=` knobs — and de-duplicates so a thumbnail and its original collapse into one entry.

Install it from **`/scan`** on your deployed Worker: drag the button to your bookmarks bar, or follow the iPhone instructions on the same page.

### 2. Paste a link — works on ordinary pages

`/` takes a URL and scans the HTML server-side using the same selectors. Good for news sites, blogs, wikis, Reddit, and most public posts. When it cannot work it says which wall it hit rather than returning an empty list.

There is also **`/scan` → "Paste the page source"**: copy a page's HTML (⌘⌥U / Ctrl+U, select all, copy) and paste it in. That gets you logged-in pages without installing anything.

---

## What it will not do

- **DRM.** Netflix, Spotify, Disney+, Apple TV+, Audible and similar use Widevine/FairPlay/PlayReady. Get It does not touch protected content and there is no plan to add it.
- **Native apps.** Nothing running on a server or in a browser can read another app's screen. The share sheet gives you a *link*, and from there the normal limits apply.
- **YouTube video reliably.** Extraction works and returns real format URLs, but the download 403s from any server that did not originate the session. Use the bookmarklet, or `yt-dlp` locally.
- **Live streams.** HLS/DASH manifests are listed, but reassembling segments into a file needs ffmpeg, which a Worker does not have.
- **MediaSource (`blob:`) video.** The player builds the file in JavaScript from segment requests, so there is no single URL. The scanner reports these explicitly instead of handing you a dead link.

Only use it on media you have the right to keep.

---

## Setup

### Secrets

| Secret | What it is |
| --- | --- |
| `CF_ID` | Cloudflare account ID |
| `CF_KEY` | Cloudflare API token with **Workers Scripts: Edit** |
| `ACCESS_TOKEN` | A long random string — `openssl rand -hex 32` |

`CF_ID` and `CF_KEY` publish the Worker. `ACCESS_TOKEN` unlocks `/api/*`.

### What `ACCESS_TOKEN` is actually for

The Worker fetches arbitrary URLs and streams the bytes back. Without a secret, anyone who found your `workers.dev` address would have a free anonymous proxy running on your Cloudflare account — your bandwidth, your rate limits, your abuse reports. The token is one shared secret so that only you can call it. That is its entire job; it is not encryption and it does not protect the files themselves.

Paste the same value into the web app's **Settings** page and into your iOS shortcut.

### Deploy

Push to `main` and the GitHub Action runs typecheck, tests, and the in-page bundle build before it deploys. Locally:

```bash
npm install
npm run check          # build + typecheck + 110 unit tests
npx wrangler secret put ACCESS_TOKEN
npm run deploy
```

Two extra suites, both opt-in because they need the network or a browser:

```bash
npm run test:live      # hits real sites; asserts the UA and JS-render behaviour above
npm run test:browser   # loads the built bookmarklet into Chromium and checks all 24 collectors
```

---

## API

All `/api/*` routes need `Authorization: Bearer <ACCESS_TOKEN>` or `?access_token=`.

| Route | Does |
| --- | --- |
| `POST /api/extract` `{url}` | metadata + every media file found, with `via` showing where each came from |
| `GET /api/grab?url=` | streams the single best file — for the iOS shortcut |
| `POST /api/grab` | same, accepting JSON, form, raw body, or an `X-Grab-Url` header |
| `GET /api/download?src=&filename=&referer=` | streams one chosen file |
| `POST /api/scan-html` `{html, url}` | scans HTML you pasted |
| `GET /health` | `{ok:true}`, no auth |
| `GET /bookmarklet.js` | the in-page scanner bundle, no auth |

Failures return JSON with a `code`, a `message`, and usually a `hint` — **they never save a file**. The previous build attached whatever the upstream returned, so a 403 error page got written to your camera roll as a `.mp4`.

---

## iOS shortcut

1. **Show in Share Sheet** on. Accept **URLs**, **Text**, **Safari web pages**.
2. **Get Contents of URL** → type `https://get-it.<you>.workers.dev/api/grab?access_token=TOKEN` literally. No variable pill in the address.
3. **Show More → Headers →** key `X-Grab-Url`, value = **Shortcut Input** inserted as a *variable* (a blue pill). Typed text like `[URL]` is the most common mistake, and the Worker will tell you so by name if you make it.
4. **Save File** or **Save to Photo Album**.

Add `&prefer=audio` or `&prefer=image` for variant shortcuts.

---

## Layout

```
src/shared/     media types, magic-byte sniffing, CDN upgrade rules, HTML primitives
                — shared verbatim by the browser and Worker halves
src/inpage/     the in-page scanner and its overlay UI (bundled to /bookmarklet.js)
src/extract/    server-side: page scanner, direct files, per-platform extractors
src/index.ts    Worker routes, auth, download proxy
src/ui.ts       the Worker's own pages
test/           110 unit tests, 5 network tests, and the browser fixture
scripts/        in-page bundler, and the Chromium verification for the bookmarklet
```
