// A stand-in for the YouTube Data API and its thumbnail host, for fakeBucket's `elsewhere` and for the
// parity sink: playlists, their items a page at a time, and video details, from the fixtures given. A
// playlist id in `failures` answers that response instead. It goes by path, whatever the host: the API
// under /youtube/v3/ and thumbnails under /vi/ (a path with "missing" in it is gone).
export interface FakeVideo {
  channel?: string;
  description?: string;
  duration?: string;
}

export interface FakePlaylist {
  title: string;
  channel: string;
  thumbnail?: string;
  items: { id: string | null; title: string }[];
}

// The smallest file Marcel calls image/jpeg.
export const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0]);

export function fakeYoutube(
  playlists: Record<string, FakePlaylist>,
  videos: Record<string, FakeVideo>,
  { pageSize = 50, failures = {} as Record<string, () => Response> } = {},
) {
  const requests: URL[] = [];
  const json = (body: unknown) => Response.json(body);

  const handle = async (request: Request): Promise<Response | null> => {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/vi/")) {
      requests.push(url);
      return url.pathname.includes("missing")
        ? new Response("gone", { status: 404 })
        : new Response(JPEG, { headers: { "content-type": "image/jpeg" } });
    }
    if (!url.pathname.startsWith("/youtube/v3/")) return null;
    requests.push(url);
    const query = (name: string) => url.searchParams.get(name) ?? "";
    const failure = failures[query("id") || query("playlistId")];
    if (failure) return failure();
    switch (url.pathname.split("/").pop()) {
      case "playlists": {
        const playlist = playlists[query("id")];
        if (!playlist) return json({ items: [] });
        const thumbnails = playlist.thumbnail ? { high: { url: playlist.thumbnail } } : {};
        return json({
          items: [
            {
              snippet: { title: playlist.title, channelTitle: playlist.channel, thumbnails },
              contentDetails: { itemCount: playlist.items.length },
            },
          ],
        });
      }
      case "playlistItems": {
        const items = playlists[query("playlistId")]?.items ?? [];
        const start = Number(query("pageToken") || 0);
        const page = items.slice(start, start + pageSize).map((item, index) => ({
          snippet: { title: item.title, position: start + index, resourceId: item.id ? { videoId: item.id } : {} },
        }));
        const more = start + pageSize < items.length ? { nextPageToken: String(start + pageSize) } : {};
        return json({ items: page, ...more });
      }
      case "videos":
        return json({
          items: query("id")
            .split(",")
            .filter((id) => videos[id])
            .map((id) => ({
              id,
              snippet: { title: "", channelTitle: videos[id]!.channel, description: videos[id]!.description ?? "" },
              contentDetails: { duration: videos[id]!.duration },
            })),
        });
    }
    return new Response("unknown endpoint", { status: 404 });
  };
  return { handle, requests };
}
