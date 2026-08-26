import { describe, expect, it } from "vitest";
import { normalizeForDedupe, upgradeCandidates } from "../src/shared/upgrade";

const first = (u: string) => upgradeCandidates(u)[0]?.url;

describe("upgradeCandidates", () => {
  it("turns a Wikimedia thumb into the original file", () => {
    expect(
      first("https://upload.wikimedia.org/wikipedia/commons/thumb/1/15/Cat_August_2010-4.jpg/330px-Cat_August_2010-4.jpg"),
    ).toBe("https://upload.wikimedia.org/wikipedia/commons/1/15/Cat_August_2010-4.jpg");
  });

  it("leaves Wikimedia renders of non-images alone", () => {
    // The "original" of a PDF thumbnail is a PDF, not a picture.
    expect(first("https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Doc.pdf/page1-330px-Doc.pdf.jpg")).toBeUndefined();
  });

  it("upgrades twimg to name=orig", () => {
    expect(first("https://pbs.twimg.com/media/ABC123?format=jpg&name=small")).toContain("name=orig");
    expect(first("https://pbs.twimg.com/media/ABC123.jpg:large")).toContain("name=orig");
  });

  it("does not churn an already-orig twimg url", () => {
    expect(first("https://pbs.twimg.com/media/ABC123?format=jpg&name=orig")).toBeUndefined();
  });

  it("maps a reddit preview to i.redd.it", () => {
    expect(first("https://preview.redd.it/abc123.jpg?width=640&crop=smart")).toBe("https://i.redd.it/abc123.jpg");
  });

  it("strips WordPress resize params and filename suffixes", () => {
    expect(first("https://site.com/wp-content/uploads/2024/05/photo-1024x768.jpg?w=300")).toBe(
      "https://site.com/wp-content/uploads/2024/05/photo.jpg",
    );
  });

  it("strips Shopify size suffixes", () => {
    expect(first("https://cdn.shopify.com/s/files/1/0/shoe_400x400.jpg?v=1")).toBe(
      "https://cdn.shopify.com/s/files/1/0/shoe.jpg?v=1",
    );
  });

  it("drops Cloudinary transformation segments", () => {
    expect(first("https://res.cloudinary.com/demo/image/upload/w_300,h_200,c_fill/v1/sample.jpg")).toBe(
      "https://res.cloudinary.com/demo/image/upload/v1/sample.jpg",
    );
  });

  it("unwraps a nested encoded origin url", () => {
    expect(first("https://substackcdn.com/image/fetch/w_1456/https%3A%2F%2Fbucket.s3.amazonaws.com%2Freal.png")).toBe(
      "https://bucket.s3.amazonaws.com/real.png",
    );
  });

  it("raises a YouTube thumbnail to maxres", () => {
    expect(first("https://i.ytimg.com/vi/abc/hqdefault.jpg")).toBe("https://i.ytimg.com/vi/abc/maxresdefault.jpg");
  });

  it("drops generic pixel-size query knobs but keeps identifiers", () => {
    // `sig` deliberately not used here — that now reads as a signature, and a
    // signed URL is left alone entirely.
    expect(first("https://cdn.site.com/a.jpg?width=200&height=200&id=keepme")).toBe(
      "https://cdn.site.com/a.jpg?id=keepme",
    );
  });

  it("never strips a value that is not a plain pixel number", () => {
    // `w` here is an opaque token, not a width — removing it breaks the URL.
    expect(first("https://cdn.site.com/a.jpg?w=abc123def")).toBeUndefined();
  });

  it("never rewrites the query string of a signed URL", () => {
    // Reddit's preview CDN signs its parameters. Stripping width= does not give
    // you a bigger image, it gives you a guaranteed 403 that then outranks the
    // working URL because it looks like an original.
    expect(upgradeCandidates("https://preview.redd.it/abc.jpg?width=1024&auto=webp&s=deadbeef")
      .some((u) => u.rule === "generic-resize-query")).toBe(false);
    expect(upgradeCandidates("https://site.com/wp-content/x.jpg?w=300&sig=abc")).toEqual([]);
    expect(upgradeCandidates("https://cdn.shopify.com/s/files/1/0/a_400x400.jpg?signature=zz")).toEqual([]);
    expect(upgradeCandidates("https://bucket.s3.amazonaws.com/a.jpg?width=100&X-Amz-Signature=abc")).toEqual([]);
  });

  it("still maps a signed reddit preview to the unsigned original", () => {
    // Path-based rules are safe on signed URLs — they do not touch the query.
    expect(upgradeCandidates("https://preview.redd.it/abc.jpg?width=1024&s=deadbeef")
      .map((u) => u.url)).toContain("https://i.redd.it/abc.jpg");
  });

  it("strips resize params when there is no signature to invalidate", () => {
    expect(first("https://cdn.site.com/a.jpg?width=200&height=200")).toBe("https://cdn.site.com/a.jpg");
  });

  it("returns nothing for a url with no known rule", () => {
    expect(upgradeCandidates("https://plain.example/a.jpg")).toEqual([]);
  });

  it("ignores malformed input instead of throwing", () => {
    expect(upgradeCandidates("not a url")).toEqual([]);
  });
});

describe("normalizeForDedupe", () => {
  it("collapses cache-busting params", () => {
    expect(normalizeForDedupe("https://x.com/a.jpg?_nc_ohc=1&oh=2&keep=3")).toBe("https://x.com/a.jpg?keep=3");
  });
  it("drops the fragment and utm noise", () => {
    expect(normalizeForDedupe("https://x.com/a.jpg?utm_source=t#frag")).toBe("https://x.com/a.jpg");
  });
  it("passes non-urls through unchanged", () => {
    expect(normalizeForDedupe("blob:abc")).toBe("blob:abc");
  });
});
