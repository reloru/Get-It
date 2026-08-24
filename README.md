# Get It

Private personal media grabber. A Cloudflare Worker plus an iOS Shortcut that saves video, photos, and audio at **source quality**.

GitHub Pages cannot proxy or extract media. This deploys to **Cloudflare Workers** from `main` with Wrangler.

## Secrets (repo)

| Secret | What it is |
| --- | --- |
| `CF_ID` | Cloudflare account ID |
| `CF_KEY` | Cloudflare **API token** with Workers Scripts Edit |
| `ACCESS_TOKEN` | Long random string. The Worker rejects `/api` without it |

`CF_ID` and `CF_KEY` are enough to publish the Worker. Add `ACCESS_TOKEN` next — generate one with `openssl rand -hex 32` — then re-run **Deploy**. Until that secret exists, the Worker is up but every extract/download is locked.

Paste the same token into the Get It web app → Settings, and into the iOS shortcut.

## API

All `/api/*` routes need `Authorization: Bearer <ACCESS_TOKEN>` or `?access_token=`.

- `POST /api/extract` `{ "url": "https://..." }` → metadata + original file URLs
- `POST /api/grab` JSON `{ "url": "https://..." }` → streams the best single file (shortcut)
- `GET /api/grab?url=` → same, for a simple GET shortcut (URL-encode the link)
- `GET /api/download?src=&filename=` → streams a chosen file
- `GET /health` → `{ ok: true }` (no auth)

## iOS Shortcut

1. New shortcut named **Get It**, show in Share Sheet, receive **URLs** only
2. **Get Contents of URL** — POST `https://get-it.<you>.workers.dev/api/grab`
3. Headers: `Authorization: Bearer TOKEN` and `Content-Type: application/json`
4. Request body JSON: field `url` = **Shortcut Input** (blue pill — do not type `[URL]`)
5. **Save to Photo Album** (or Save File)

## Local

```
npx wrangler secret put ACCESS_TOKEN
npx wrangler deploy
```
