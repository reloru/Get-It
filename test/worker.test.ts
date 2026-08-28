import { afterEach, describe, expect, it, vi } from "vitest";
import worker, { type Env } from "../src/index";

const call = (path: string, env: Env = {}) =>
  worker.fetch(new Request(`https://get-it.example.workers.dev${path}`), env);

afterEach(() => {
  vi.unstubAllGlobals();
});

function stubBox(response: Response | Error) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => {
      if (response instanceof Error) throw response;
      return response;
    }),
  );
}

describe("status front door", () => {
  it("reports the box as down when BOX_URL is unset", async () => {
    const body = (await (await call("/health")).json()) as any;
    expect(body.box_status.up).toBe(false);
    expect(body.box_status.detail).toMatch(/BOX_URL is not set/);
  });

  it("reports the box as up and names missing tools", async () => {
    stubBox(
      new Response(JSON.stringify({ tools: { yt_dlp: "2026.08.19", ffmpeg: "6.1", browser_login: false } })),
    );
    const body = (await (await call("/health", { BOX_URL: "https://box.example.com" })).json()) as any;
    expect(body.box_status.up).toBe(true);
    expect(body.box_status.detail).toMatch(/missing: browser_login/);
  });

  it("treats an unreachable box as down rather than throwing", async () => {
    stubBox(new Error("connection refused"));
    const body = (await (await call("/health", { BOX_URL: "https://box.example.com" })).json()) as any;
    expect(body.box_status.up).toBe(false);
    expect(body.box_status.detail).toMatch(/connection refused/);
  });

  it("trims a trailing slash off BOX_URL before probing", async () => {
    const spy = vi.fn(async (_url: string) => new Response(JSON.stringify({ tools: {} })));
    vi.stubGlobal("fetch", spy);
    await call("/health", { BOX_URL: "https://box.example.com/" });
    expect(spy.mock.calls[0]![0]).toBe("https://box.example.com/health");
  });

  // A Shortcut still pointed at the old routes would otherwise save an
  // error page into Photos as a .mp4, which is exactly the failure this
  // rewrite exists to end.
  it("tells a stale Shortcut where the downloader moved to", async () => {
    const response = await call("/api/grab?url=x", { BOX_URL: "https://box.example.com" });
    expect(response.status).toBe(410);
    const body = (await response.json()) as any;
    expect(body.hint).toContain("https://box.example.com/api/resolve");
  });

  it("still explains itself when BOX_URL is unset", async () => {
    const response = await call("/shortcut.js");
    expect(response.status).toBe(410);
    expect(((await response.json()) as any).hint).toMatch(/Set BOX_URL/);
  });

  it("serves a status page at the root", async () => {
    stubBox(new Response(JSON.stringify({ tools: { yt_dlp: "1" } })));
    const response = await call("/", { BOX_URL: "https://box.example.com" });
    expect(response.headers.get("content-type")).toMatch(/text\/html/);
    expect(await response.text()).toContain("Box is up");
  });

  it("escapes hostile text before putting it in the page", async () => {
    stubBox(new Error('<script>alert("x")</script>'));
    const html = await (await call("/", { BOX_URL: "https://box.example.com" })).text();
    expect(html).not.toContain("<script>alert");
    expect(html).toContain("&lt;script&gt;");
  });

  // These are bookmarked. A bare JSON 404 on a phone is a dead end.
  it.each(["/settings", "/scan", "/shortcut"])("explains where %s went", async (path) => {
    stubBox(new Response(JSON.stringify({ tools: { yt_dlp: "1" } })));
    const response = await call(path, { BOX_URL: "https://box.example.com" });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toMatch(/text\/html/);
    const html = await response.text();
    expect(html).toContain(`${path} is gone`);
    expect(html).toContain("Box is up");
  });

  it("does not claim a page moved when serving the root", async () => {
    stubBox(new Response(JSON.stringify({ tools: {} })));
    const html = await (await call("/", { BOX_URL: "https://box.example.com" })).text();
    expect(html).not.toContain("is gone");
  });

  it("404s unknown routes", async () => {
    expect((await call("/nope")).status).toBe(404);
  });
});
