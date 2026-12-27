// YoutubeAPIService: the YouTube Data API calls a playlist import makes, with the user's own key. A
// refusal raises YoutubeError with YouTube's message, or the status when it gives none. A body that isn't
// JSON is a crash, as HTTP's #parse raises on it.
import { blank } from "../lib/ruby";
import { RailsCrash } from "../rest/rails-params";

const GOOGLE = "https://www.googleapis.com/youtube/v3";
const PAGE_SIZE = 50;

export class YoutubeError extends Error {}

export interface PlaylistInfo {
  title: string | null;
  channelName: string | null;
  thumbnailUrl: string | null;
}

export interface PlaylistItem {
  videoId: string;
  title: string | null;
  position: number | null;
}

export interface VideoDetails {
  videoId: string;
  channelName: string | null;
  description: string | null;
  duration: number | null;
}

type Json = Record<string, unknown>;

export function youtubeApi(env: Env, key: string) {
  const get = async (endpoint: string, params: Record<string, string | number>): Promise<Json> => {
    const query = new URLSearchParams({ ...params, key } as Record<string, string>);
    const response = await fetch(`${env.YOUTUBE_API_BASE ?? GOOGLE}/${endpoint}?${query}`);
    const body = await parsed(response);
    if (response.ok) return body;
    const error = body.error;
    if (error !== undefined && error !== null && typeof error !== "object") throw new RailsCrash("dig into a string");
    const message = (error as Json | null | undefined)?.message;
    throw new YoutubeError(
      typeof message === "string" ? message : `YouTube API error (${statusLine(response.status)})`,
    );
  };

  return {
    async playlistInfo(playlistId: string): Promise<PlaylistInfo> {
      const items = (await get("playlists", { part: "snippet,contentDetails", id: playlistId })).items as Json[] | null;
      const item = items?.[0];
      if (!item) throw new YoutubeError("Playlist not found");
      const snippet = (item.snippet ?? {}) as Json;
      return {
        title: (snippet.title as string | undefined) ?? null,
        channelName: (snippet.channelTitle as string | undefined) ?? null,
        thumbnailUrl: bestThumbnail(snippet.thumbnails as Json | undefined),
      };
    },

    async playlistItems(playlistId: string): Promise<PlaylistItem[]> {
      const found: PlaylistItem[] = [];
      let pageToken: string | null = null;
      do {
        const params: Record<string, string | number> = { part: "snippet", playlistId, maxResults: PAGE_SIZE };
        if (pageToken !== null) params.pageToken = pageToken;
        const page = await get("playlistItems", params);
        for (const item of (page.items as Json[] | null) ?? []) {
          const snippet = (item.snippet ?? {}) as Json;
          const videoId = ((snippet.resourceId ?? {}) as Json).videoId;
          if (typeof videoId !== "string" || blank(videoId)) continue;
          found.push({
            videoId,
            title: (snippet.title as string | undefined) ?? null,
            position: (snippet.position as number | undefined) ?? null,
          });
        }
        pageToken = (page.nextPageToken as string | undefined) ?? null;
      } while (pageToken !== null);
      return found;
    },

    // The details of each video, 50 to a request; a video YouTube no longer has is left out.
    async videoDetails(videoIds: string[]): Promise<VideoDetails[]> {
      const found: VideoDetails[] = [];
      for (let start = 0; start < videoIds.length; start += PAGE_SIZE) {
        const batch = videoIds.slice(start, start + PAGE_SIZE).join(",");
        const page = await get("videos", { part: "snippet,contentDetails", id: batch });
        for (const item of (page.items as Json[] | null) ?? []) {
          const snippet = (item.snippet ?? {}) as Json;
          found.push({
            videoId: item.id as string,
            channelName: (snippet.channelTitle as string | undefined) ?? null,
            description: (snippet.description as string | undefined) ?? null,
            duration: seconds(((item.contentDetails ?? {}) as Json).duration as string | undefined),
          });
        }
      }
      return found;
    },
  };
}

async function parsed(response: Response): Promise<Json> {
  if (!(response.headers.get("content-type") ?? "").toLowerCase().includes("json"))
    throw new RailsCrash("a YouTube answer that isn't JSON", 500);
  return (await response.json()) as Json;
}

// The high thumbnail, else the medium, else the default.
function bestThumbnail(thumbnails: Json | undefined): string | null {
  for (const quality of ["high", "medium", "default"]) {
    const thumbnail = thumbnails?.[quality] as Json | undefined;
    if (thumbnail) return (thumbnail.url as string | undefined) ?? null;
  }
  return null;
}

// An ISO 8601 duration ("PT1H2M3S") in seconds, or null.
function seconds(duration: string | undefined): number | null {
  if (duration === undefined || duration === null || blank(duration)) return null;
  const match = /PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/.exec(duration);
  if (!match) return null;
  const [hours, minutes, secs] = [match[1], match[2], match[3]].map((part) => Number(part ?? 0));
  return hours! * 3600 + minutes! * 60 + secs!;
}

// HTTP::Response::Status#to_s: the code and its reason.
const REASONS: Record<number, string> = {
  400: "Bad Request",
  401: "Unauthorized",
  403: "Forbidden",
  404: "Not Found",
  409: "Conflict",
  429: "Too Many Requests",
  500: "Internal Server Error",
  502: "Bad Gateway",
  503: "Service Unavailable",
  504: "Gateway Timeout",
};
const statusLine = (status: number) => (REASONS[status] ? `${status} ${REASONS[status]}` : String(status));
