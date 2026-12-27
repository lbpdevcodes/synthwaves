import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { blobUrl } from "../../src/storage/blobs";

const NOW = new Date("2026-12-14T12:00:00Z");

const urlFor = async (contentType: string | null, filename = "Archangel.mp3") =>
  new URL(await blobUrl(env, { key: "abc123", filename, content_type: contentType }, { now: NOW }));

describe("blobUrl, as Active Storage presigns a blob for its redirect", () => {
  it("names the object under the bucket's prefix and lasts five minutes", async () => {
    const url = await urlFor("audio/mpeg");

    expect(`${url.origin}${url.pathname}`).toBe("https://test-bucket.us-mia-1.linodeobjects.com/media/files/abc123");
    expect(url.searchParams.get("X-Amz-Expires")).toBe("300");
    expect(url.searchParams.get("X-Amz-Credential")).toBe("TESTACCESSKEY/20261214/us-mia-1/s3/aws4_request");
  });

  it("serves audio and video as attachments with their own type, and images inline", async () => {
    const audio = await urlFor("audio/mpeg");
    const image = await urlFor("image/jpeg", "cover.jpg");

    expect(audio.searchParams.get("response-content-disposition")).toMatch(/^attachment; filename="Archangel.mp3"/);
    expect(audio.searchParams.get("response-content-type")).toBe("audio/mpeg");
    expect(image.searchParams.get("response-content-disposition")).toMatch(/^inline; filename="cover.jpg"/);
  });

  it("serves a type a browser would run as a binary attachment, and an unknown type with none", async () => {
    const svg = await urlFor("image/svg+xml", "art.svg");
    const unknown = await urlFor(null);

    expect(svg.searchParams.get("response-content-type")).toBe("application/octet-stream");
    expect(svg.searchParams.get("response-content-disposition")).toMatch(/^attachment;/);
    expect(unknown.searchParams.has("response-content-type")).toBe(false);
    expect(unknown.searchParams.get("response-content-disposition")).toMatch(/^attachment;/);
  });
});
