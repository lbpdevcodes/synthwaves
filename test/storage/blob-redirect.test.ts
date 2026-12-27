import { env } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { blobRedirectUrl } from "../../src/storage/blob-redirect";
import { resetLibrary } from "../support/library";

const ORIGIN = "https://synthwaves.fm";

async function storeBlob(filename: string, contentType: string, key = "blob-key"): Promise<number> {
  const row = await env.DB.prepare(
    `INSERT INTO active_storage_blobs (key, filename, content_type, service_name, byte_size, created_at)
     VALUES (?, ?, ?, 'linode', 1, '2026-12-01 10:00:00.000000') RETURNING id`,
  )
    .bind(key, filename, contentType)
    .first<{ id: number }>();
  return row!.id;
}

const fetchRedirect = (url: string) => exports.default.fetch(url, { redirect: "manual" });

beforeEach(resetLibrary);

describe("blobRedirectUrl, as url_for(attachment) writes it", () => {
  it("signs the blob id under Rails' redirect path, with the request's origin", async () => {
    const url = await blobRedirectUrl(ORIGIN, env, { id: 42, filename: "cover.jpg" });

    const [, signedId, filename] =
      /^https:\/\/synthwaves\.fm\/rails\/active_storage\/blobs\/redirect\/([^/]+)\/(.+)$/.exec(url)!;
    const message = signedId!.split("--")[0]!;
    expect(JSON.parse(atob(message.replace(/-/g, "+").replace(/_/g, "/")))).toEqual({
      _rails: { data: 42, pur: "blob_id" },
    });
    expect(filename).toBe("cover.jpg");
  });

  it("escapes the filename as Rails' router does, after sanitizing it", async () => {
    // escape_segment pinned from ActionDispatch::Journey::Router::Utils; the last two are sanitized first.
    const cases = [
      ["My Cover (1).jpg", "My%20Cover%20(1).jpg"],
      ["Björk – Début.png", "Bj%C3%B6rk%20%E2%80%93%20D%C3%A9but.png"],
      ["日本.webp", "%E6%97%A5%E6%9C%AC.webp"],
      ["keep&these=+!'(),~@.jpg", "keep&these=+!'(),~@.jpg"],
      ["a/b?c#d.jpg", "a-b-c%23d.jpg"],
      [' [x]{y}|z^`".jpg ', "%5Bx%5D%7By%7D-z%5E%60-.jpg"],
    ];

    for (const [name, escaped] of cases)
      expect((await blobRedirectUrl(ORIGIN, env, { id: 1, filename: name! })).split("/").at(-1)).toBe(escaped);
  });
});

describe("GET /rails/active_storage/blobs/redirect/:signed_id/*filename", () => {
  it("redirects to the blob in the bucket for five minutes, cached privately as long", async () => {
    const id = await storeBlob("Archangel.mp3", "audio/mpeg", "audio-key");

    const response = await fetchRedirect(await blobRedirectUrl(ORIGIN, env, { id, filename: "Archangel.mp3" }));

    expect(response.status).toBe(302);
    expect(new URL(response.headers.get("location")!).pathname).toBe("/media/files/audio-key");
    expect(response.headers.get("cache-control")).toBe("max-age=300, private");
  });

  it("serves an image inline unless the URL asks for an attachment", async () => {
    const id = await storeBlob("cover.jpg", "image/jpeg");
    const url = await blobRedirectUrl(ORIGIN, env, { id, filename: "cover.jpg" });
    const disposition = async (target: string) =>
      new URL((await fetchRedirect(target)).headers.get("location")!).searchParams.get("response-content-disposition");

    expect(await disposition(url)).toMatch(/^inline;/);
    expect(await disposition(`${url}?disposition=attachment`)).toMatch(/^attachment;/);
  });

  it("keeps a type that must download an attachment, whatever the URL asks", async () => {
    const id = await storeBlob("art.svg", "image/svg+xml");
    const url = await blobRedirectUrl(ORIGIN, env, { id, filename: "art.svg" });

    const location = new URL((await fetchRedirect(`${url}?disposition=inline`)).headers.get("location")!);

    expect(location.searchParams.get("response-content-disposition")).toMatch(/^attachment;/);
  });

  it("answers the older path without 'redirect' the same way", async () => {
    const id = await storeBlob("cover.jpg", "image/jpeg", "cover-key");
    const url = (await blobRedirectUrl(ORIGIN, env, { id, filename: "cover.jpg" })).replace(
      "/blobs/redirect/",
      "/blobs/",
    );

    const response = await fetchRedirect(url);

    expect([response.status, new URL(response.headers.get("location")!).pathname]).toEqual([
      302,
      "/media/files/cover-key",
    ]);
  });

  it("answers 404 for a signature it didn't make, a garbled id, or a blob that's gone", async () => {
    const id = await storeBlob("cover.jpg", "image/jpeg");
    const url = await blobRedirectUrl(ORIGIN, env, { id, filename: "cover.jpg" });
    const tampered = url.replace(/--([0-9a-f])/, (_, first: string) => `--${first === "0" ? "1" : "0"}`);
    const otherId = url.replace(
      /redirect\/[^-]+/,
      `redirect/${btoa(JSON.stringify({ _rails: { data: id + 1, pur: "blob_id" } }))}`,
    );
    const gone = await blobRedirectUrl(ORIGIN, env, { id: id + 100, filename: "cover.jpg" });

    for (const target of [tampered, otherId, `${ORIGIN}/rails/active_storage/blobs/redirect/nonsense/cover.jpg`, gone])
      expect((await fetchRedirect(target)).status).toBe(404);
  });
});
