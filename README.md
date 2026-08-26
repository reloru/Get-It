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

## Platform support, measured

Every one of these was run end to end — extract, then actually fetch the file. "Extracts" is not the test; producing a playable file is.

| Platform | Extracts | Downloads | Notes |
| --- | --- | --- | --- |
| Wikipedia / Commons | ✅ | ✅ | 227 items on one article |
| Twitter / X | ✅ | ✅ | public tweets, via the syndication API |
| Facebook | ✅ | ✅ | **public** videos and reels, via the embed player |
| SoundCloud | ✅ | ✅ | |
| Reddit | ✅ | ✅ | via old.reddit; the JSON API 403s datacenter IPs |
| TikTok | ✅ | ✅ | via the generic page scan |
| Vimeo | ✅ | ⚠️ | HLS manifest only — labelled, not offered as a file |
| YouTube | ✅ | ❌ 403 | see below |
| Instagram | ❌ | — | needs your session |
| Threads | ❌ | — | needs your session |

Instagram, Threads, and (for anything non-public) Facebook have **no server-side extractor on purpose**. A logged-out datacenter request cannot see a post you can only see because you are signed in, and no amount of impersonation changes that. Those links skip straight to a page scan and then tell you to use the bookmarklet or shortcut B, which read the page with your actual session.

TikTok is worth calling out: deleting its bespoke extractor *improved* it. The hand-written version returned a 512-byte stub; the generic page scan returns a playable mp4.

### YouTube

Extraction works and returns real format URLs. Two things stop it being useful from a server:

1. **The URLs are bound to the requesting IP and session**, so downloading one from the Worker returns 403.
2. **Quality and audio are separate streams.** Of 27 formats, exactly **one** is muxed — 360p. The other 22 video streams are silent. Joining them needs ffmpeg, which a Worker does not have.

So it is 360p-with-sound or silent-1080p, and both 403 anyway. Use `yt-dlp` locally for YouTube.

## What it will not do

- **DRM.** Netflix, Spotify, Disney+, Apple TV+, Audible use Widevine/FairPlay/PlayReady. Get It does not touch protected content and there is no plan to add it.
- **Native app screens.** Nothing on a server or in a browser can read another app's screen. The share sheet gives you a *link*, and from there the limits above apply.
- **Live streams.** HLS/DASH manifests are listed and labelled, but reassembling segments needs ffmpeg.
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
npm run test:browser   # runs both in real Chromium: all 24 bookmarklet collectors,
                       # and the Shortcuts payload's dictionary shape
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
| `GET /bookmarklet.js` | the scanner plus its picker panel, no auth |
| `GET /shortcut.js` | the scanner alone, returns a dictionary via `completion()`, no auth |

Failures return JSON with a `code`, a `message`, and usually a `hint` — **they never save a file**. The previous build attached whatever the upstream returned, so a 403 error page got written to your camera roll as a `.mp4`.

---

## iOS shortcuts

Two of them, because they reach different things. Full click-by-click steps are on **`/shortcut`** in the deployed app, with your token already filled in.

### A · Save from a shared link

Works from any app's share sheet. **Get Contents of URL** pointed at `/api/grab?access_token=…`, with the shared link passed in an `X-Grab-Url` header (insert **Shortcut Input** as a variable — a blue pill, not typed text), then **Save File**. Add `&prefer=audio` or `&prefer=image` for variants.

Limited to what a logged-out server can fetch.

### B · Scan the page you're on

**Run JavaScript on Web Page** runs the same scanner the bookmarklet uses, inside the Safari page, with your session. It returns a dictionary — `urls`, `images`, `videos`, `audio`, `best`, `notes` — which **Get Dictionary Value** → **Repeat with Each** → **URL Encode** → **Get Contents of URL** on `/api/download?src=…` → **Save File** turns into files.

**This is Safari-only, and that is Apple's constraint, not ours.** A "Safari web page" is an item type only Safari produces:

| Shared from | Shortcuts receives | Recipe B |
| --- | --- | --- |
| Safari | a Safari web page | works |
| Instagram / X / TikTok app | a plain URL | receives nothing, does nothing |
| Shortcuts app play button, Home Screen | nothing | does nothing |

So for an app: share the post to Safari (or copy the link and open it there), then run B from Safari's share sheet. Set the shortcut's Share Sheet Types to **Safari web pages only** so it stops offering itself where it cannot work.

`/api/download` derives the filename from the URL when you don't pass one, so B does not need an extra action to name files.

### C · No setup at all

Apple's own **Get Contents of Webpage** → **Get Images from Input** → **Save to Photo Album** needs neither this Worker nor a token. It only returns images, only the ones Apple's extraction finds, at whatever size the page referenced. Worth knowing; use B when C comes back thin.

## Layout

```
src/shared/     media types, magic-byte sniffing, CDN upgrade rules, HTML primitives
                — shared verbatim by the browser and Worker halves
src/inpage/     the in-page scanner, its overlay UI (/bookmarklet.js), and the
                iOS Shortcuts payload (/shortcut.js) — one scanner, two front ends
src/extract/    server-side: page scanner, direct files, per-platform extractors
src/index.ts    Worker routes, auth, download proxy
src/ui.ts       the Worker's own pages
test/           110 unit tests, 5 network tests, and the browser fixture
scripts/        in-page bundler, and the Chromium verification for the bookmarklet
```
