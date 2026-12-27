import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { blobUrl } from "../../src/storage/blobs";
import { objectUrl, presignedGet } from "../../src/storage/bucket";

// R2's synthwaves bucket keeps each object at its root, under its Active Storage key, with no prefix.
const atRoot = { ...env, STORAGE_PREFIX: "" };
const BLOB = { key: "abc123", filename: "Archangel.mp3", content_type: "audio/mpeg" };
const pathOf = (url: string) => {
  const parsed = new URL(url);
  return `${parsed.origin}${parsed.pathname}`;
};

describe("an object's URL with no prefix", () => {
  it("names the key straight under the bucket for writes", () => {
    expect(objectUrl(atRoot, "abc123")).toBe("https://test-bucket.us-mia-1.linodeobjects.com/abc123");
  });

  it("names the key straight under the bucket for the Mac worker's download", async () => {
    expect(pathOf(await presignedGet(atRoot, "abc123"))).toBe("https://test-bucket.us-mia-1.linodeobjects.com/abc123");
  });

  it("names the key straight under the bucket for a blob's redirect", async () => {
    expect(pathOf(await blobUrl(atRoot, BLOB))).toBe("https://test-bucket.us-mia-1.linodeobjects.com/abc123");
  });

  it("names the key straight under the bucket at parity's stand-in", () => {
    const standIn = { ...atRoot, STORAGE_UPLOAD_ENDPOINT: "http://127.0.0.1:9137" };

    expect(objectUrl(standIn, "abc123")).toBe("http://127.0.0.1:9137/test-bucket/abc123");
  });
});
