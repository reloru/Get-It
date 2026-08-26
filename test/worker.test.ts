/**
 * Route-level tests against the real fetch handler.
 *
 * These exist because two genuine bugs in this rewrite only appeared once the
 * Worker was actually booted and called: `return proxyDownload(...)` without
 * `await` escaped the handler's try/catch and surfaced a 500 with a stack
 * trace, and the shortcut-placeholder diagnosis had lost its evidence by the
 * time it ran. Neither is reachable from a pure unit test of the extractors.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import worker from "../src/index";

const env = { ACCESS_TOKEN: "s3cret" };
const call = (path: string, init?: RequestInit) =>
  worker.fetch(new Request(`https://get-it.test${path}`, init), env);

afterEach(() => vi.unstubAllGlobals());

/** Reply to any upstream fetch with a canned response. */
function stubUpstream(body: BodyInit | null, init: ResponseInit) {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(body, init)));
}

describe("public routes", () => {
  it("serves health without a token", async () => {
    const res = await call("/health");
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, auth: true });
  });

  it("serves the four pages and the bookmarklet bundle", async () => {
    for (const p of ["/", "/scan", "/shortcut", "/settings"]) {
      const res = await call(p);
      expect(res.status, p).toBe(200);
      expect(res.headers.get("content-type")).toContain("text/html");
    }
    const js = await call("/bookmarklet.js");
    expect(js.status).toBe(200);
    expect(js.headers.get("content-type")).toContain("javascript");
    expect((await js.text()).length).toBeGreaterThan(5000);
  });

  it("404s an unknown route as JSON, not as a crash", async () => {
    const res = await call("/nope");
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ code: "not_found" });
  });
});

describe("auth", () => {
  const body = { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url: "https://example.com" }) };

  it("rejects a missing token", async () => {
    expect((await call("/api/extract", body)).status).toBe(401);
  });

  it("rejects a wrong token", async () => {
    const res = await call("/api/extract", { ...body, headers: { ...body.headers, authorization: "Bearer nope" } });
    expect(res.status).toBe(401);
  });

  it("rejects a token that is a prefix of the real one", async () => {
    const res = await call("/api/extract", { ...body, headers: { ...body.headers, authorization: "Bearer s3cre" } });
    expect(res.status).toBe(401);
  });

  it("accepts the token in a query string as well as a header", async () => {
    stubUpstream("<html><body>no media here</body></html>", { headers: { "content-type": "text/html" } });
    const res = await call("/api/extract?url=https%3A%2F%2Fexample.com&access_token=s3cret");
    expect(res.status).not.toBe(401);
  });
});

describe("download proxy", () => {
  const src = encodeURIComponent("https://cdn.example.com/a.jpg");

  it("refuses an upstream error instead of attaching the error body", async () => {
    // The old build streamed this straight to Save File as a .jpg.
    stubUpstream("Forbidden", { status: 403, headers: { "content-type": "text/plain" } });
    const res = await call(`/api/download?src=${src}&filename=a.jpg&access_token=s3cret`);
    expect(res.status).toBe(502);
    expect(res.headers.get("content-disposition")).toBeNull();
    const body = (await res.json()) as { ok: boolean; code: string; message: string };
    expect(body).toMatchObject({ ok: false, code: "upstream" });
    expect(body.message).toMatch(/403/);
  });

  it("refuses an HTML page mislabelled as media", async () => {
    stubUpstream("<!DOCTYPE html><html><body>login required</body></html>", {
      status: 200,
      headers: { "content-type": "video/mp4" },
    });
    const res = await call(`/api/download?src=${src}&filename=a.mp4&access_token=s3cret`);
    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({ code: "no_media" });
  });

  it("streams real media and forces a download filename", async () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new Array(200).fill(0x41)]);
    stubUpstream(jpeg, { status: 200, headers: { "content-type": "image/jpeg" } });
    const res = await call(`/api/download?src=${src}&filename=my%20cat.jpg&access_token=s3cret`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/jpeg");
    expect(res.headers.get("content-disposition")).toContain('filename="my cat.jpg"');
    expect(new Uint8Array(await res.arrayBuffer()).length).toBe(jpeg.length);
  });

  it("trusts magic bytes over a wrong content-type header", async () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...new Array(120).fill(1)]);
    stubUpstream(png, { status: 200, headers: { "content-type": "application/octet-stream" } });
    const res = await call(`/api/download?src=${src}&filename=x.png&access_token=s3cret`);
    expect(res.headers.get("content-type")).toBe("image/png");
  });

  it("takes the source from an X-Src header", async () => {
    // The header form exists so callers never have to nest a URL inside a URL.
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new Array(200).fill(0x41)]);
    stubUpstream(jpeg, { status: 200, headers: { "content-type": "image/jpeg" } });
    const res = await call("/api/download?access_token=s3cret", {
      headers: { "X-Src": "https://cdn.example.com/a/b/photo.jpg" },
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-disposition")).toContain('filename="photo.jpg"');
  });

  it("lets X-Filename name the file", async () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new Array(200).fill(0x41)]);
    stubUpstream(jpeg, { status: 200, headers: { "content-type": "image/jpeg" } });
    const res = await call("/api/download?access_token=s3cret", {
      headers: { "X-Src": "https://cdn.example.com/x.jpg", "X-Filename": "chosen.jpg" },
    });
    expect(res.headers.get("content-disposition")).toContain('filename="chosen.jpg"');
  });

  it("still enforces the SSRF guard on a header source", async () => {
    const res = await call("/api/download?access_token=s3cret", {
      headers: { "X-Src": "http://127.0.0.1/x" },
    });
    expect(res.status).toBe(403);
  });

  it("blocks a private target", async () => {
    const res = await call(`/api/download?src=${encodeURIComponent("http://127.0.0.1/x")}&access_token=s3cret`);
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "blocked" });
  });

  it("decodes a data: URL from the in-page scanner", async () => {
    const data = encodeURIComponent("data:image/svg+xml;base64," + Buffer.from("<svg/>").toString("base64"));
    const res = await call(`/api/download?src=${data}&filename=logo.svg&access_token=s3cret`);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("<svg/>");
  });
});

describe("filenames when only a src is supplied", () => {
  // The iOS shortcut passes just `src`, so a bad default here saves every
  // single file as literally "download".
  it("takes the name from the URL path", async () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new Array(200).fill(0x41)]);
    stubUpstream(jpeg, { status: 200, headers: { "content-type": "image/jpeg" } });
    const res = await call(
      `/api/download?src=${encodeURIComponent("https://cdn.example.com/a/b/Cat_opening_door.webm")}&access_token=s3cret`,
    );
    expect(res.headers.get("content-disposition")).toContain('filename="Cat_opening_door.webm"');
  });

  it("decodes percent-escapes in the path", async () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new Array(200).fill(0x41)]);
    stubUpstream(jpeg, { status: 200, headers: { "content-type": "image/jpeg" } });
    const res = await call(
      `/api/download?src=${encodeURIComponent("https://cdn.example.com/My%20Photo%20(1).jpg")}&access_token=s3cret`,
    );
    expect(res.headers.get("content-disposition")).toContain("My Photo (1).jpg");
  });

  it("still honours an explicit filename", async () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new Array(200).fill(0x41)]);
    stubUpstream(jpeg, { status: 200, headers: { "content-type": "image/jpeg" } });
    const res = await call(
      `/api/download?src=${encodeURIComponent("https://cdn.example.com/x.jpg")}&filename=chosen.jpg&access_token=s3cret`,
    );
    expect(res.headers.get("content-disposition")).toContain('filename="chosen.jpg"');
  });

  it("falls back to download only when the URL has no usable name", async () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new Array(200).fill(0x41)]);
    stubUpstream(jpeg, { status: 200, headers: { "content-type": "image/jpeg" } });
    const res = await call(`/api/download?src=${encodeURIComponent("https://cdn.example.com/")}&access_token=s3cret`);
    expect(res.headers.get("content-disposition")).toContain('filename="download"');
  });
});

describe("shortcut input diagnosis", () => {
  it("names the placeholder mistake when the shortcut sends [URL]", async () => {
    const res = await call("/api/grab?url=%5BURL%5D&access_token=s3cret");
    expect(res.status).toBe(400);
    expect(((await res.json()) as { message: string }).message).toMatch(/blue pill/i);
  });

  it("names it when the header holds the literal text instead of the variable", async () => {
    const res = await call("/api/grab?access_token=s3cret", { headers: { "X-Grab-Url": "Shortcut Input" } });
    expect(((await res.json()) as { message: string }).message).toMatch(/blue pill/i);
  });

  it("says something different when nothing was sent at all", async () => {
    const res = await call("/api/grab?access_token=s3cret");
    expect(((await res.json()) as { message: string }).message).toMatch(/No link came through/i);
  });

  it("never treats its own address as the target", async () => {
    const res = await call(`/api/grab?url=${encodeURIComponent("https://get-it.test/api/grab")}&access_token=s3cret`);
    expect(((await res.json()) as { ok: boolean }).ok).toBe(false);
  });
});

describe("scan-html", () => {
  it("scans pasted HTML with a base url", async () => {
    const res = await call("/api/scan-html", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer s3cret" },
      body: JSON.stringify({ html: `<img src="/a.jpg" width="900" height="900">`, url: "https://site.test/p" }),
    });
    const body = (await res.json()) as { ok: boolean; result: { items: { url: string }[] } };
    expect(body.ok).toBe(true);
    expect(body.result.items[0]!.url).toBe("https://site.test/a.jpg");
  });

  it("rejects an empty paste with a usable message", async () => {
    const res = await call("/api/scan-html", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer s3cret" },
      body: JSON.stringify({ html: "" }),
    });
    expect(res.status).toBe(400);
  });
});
