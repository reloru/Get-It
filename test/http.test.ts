import { describe, expect, it } from "vitest";
import { assertPublicUrl, coerceHttpUrl, firstPublicHttpUrl, grabUrlFromSearch, harvestHttpUrls, isPlaceholderUrl, isPrivateHost } from "../src/extract/http";

describe("isPrivateHost", () => {
  it("blocks loopback, private ranges, link-local and metadata", () => {
    for (const h of ["localhost", "127.0.0.1", "10.1.2.3", "192.168.1.1", "172.16.0.1", "172.31.255.255",
                     "169.254.169.254", "0.0.0.0", "100.64.0.1", "printer.local", "db.internal"]) {
      expect(isPrivateHost(h), h).toBe(true);
    }
  });

  it("blocks IPv6 loopback and unique-local, including IPv4-mapped forms", () => {
    // This is the case the previous filter let through.
    for (const h of ["[::1]", "[::]", "[fd00::1]", "[fe80::1]", "[::ffff:7f00:1]", "[::ffff:127.0.0.1]"]) {
      expect(isPrivateHost(h), h).toBe(true);
    }
  });

  it("allows ordinary public hosts", () => {
    for (const h of ["example.com", "8.8.8.8", "cdn.jsdelivr.net", "1.1.1.1", "[2606:4700::1111]"]) {
      expect(isPrivateHost(h), h).toBe(false);
    }
  });
});

describe("assertPublicUrl", () => {
  it("rejects non-http schemes", () => {
    expect(() => assertPublicUrl("file:///etc/passwd")).toThrow("invalid_url");
    expect(() => assertPublicUrl("ftp://x/y")).toThrow("invalid_url");
  });
  it("rejects private targets", () => {
    expect(() => assertPublicUrl("http://127.0.0.1:8080/x")).toThrow("blocked");
    expect(() => assertPublicUrl("http://[::ffff:127.0.0.1]/x")).toThrow("blocked");
  });
  it("accepts and normalises a public url", () => {
    expect(assertPublicUrl("example.com/a").toString()).toBe("https://example.com/a");
  });
});

describe("share-sheet input handling", () => {
  it("unwraps brackets, quotes and smart quotes", () => {
    expect(coerceHttpUrl("[https://x.com/a]")).toBe("https://x.com/a");
    expect(coerceHttpUrl('"https://x.com/a"')).toBe("https://x.com/a");
    expect(coerceHttpUrl("“https://x.com/a”")).toBe("https://x.com/a");
    expect(coerceHttpUrl("<https://x.com/a>")).toBe("https://x.com/a");
  });
  it("pulls the link out of shared text", () => {
    expect(coerceHttpUrl("Check this out https://x.com/a/b via @someone")).toBe("https://x.com/a/b");
  });
  it("drops trailing sentence punctuation", () => {
    expect(coerceHttpUrl("see https://x.com/a.")).toBe("https://x.com/a");
  });
  it("rewrites in-app schemes to https", () => {
    expect(coerceHttpUrl("instagram://media?id=1")).toBe("https://media?id=1");
  });
  it("recognises placeholder text the shortcut sends by mistake", () => {
    for (const v of ["[URL]", "URL", "Shortcut Input", "{url}", "", "   "]) {
      expect(isPlaceholderUrl(v), v).toBe(true);
    }
    expect(isPlaceholderUrl("https://x.com")).toBe(false);
  });
  it("reads url= even when the link is unencoded and followed by the token", () => {
    expect(grabUrlFromSearch("?url=https://youtube.com/watch?v=abc&access_token=zzz")).toBe(
      "https://youtube.com/watch?v=abc",
    );
  });
  it("never returns the worker's own host as the target", () => {
    expect(firstPublicHttpUrl("https://get-it.me.workers.dev/api/grab", "get-it.me.workers.dev")).toBe("");
  });
  it("strips the access token out of harvested urls", () => {
    expect(harvestHttpUrls("https://x.com/a?access_token=secret")).toEqual(["https://x.com/a"]);
  });
  it("skips private hosts when harvesting", () => {
    expect(harvestHttpUrls("http://127.0.0.1/x https://ok.com/y")).toEqual(["https://ok.com/y"]);
  });
});
