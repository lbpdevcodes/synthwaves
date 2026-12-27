// MusicBrainzService: recording searches on MusicBrainz's web service, at most one request each
// MUSICBRAINZ_INTERVAL_MS (1.1 s, MIN_REQUEST_INTERVAL; a wait, not CPU, so Workers doesn't bill it).
const BASE_URL = "https://musicbrainz.org/ws/2";
const USER_AGENT = "SynthwavesFM/1.0 (https://synthwaves.fm)";

export class MusicBrainzError extends Error {}

export interface Release {
  mbid: string | null;
  title: string | null;
  date: string | null;
}

export interface Recording {
  mbid: string | null;
  title: string | null;
  artistName: string | null;
  artistMbid: string | null;
  durationMs: number | null;
  tags: string[];
  releases: Release[];
}

export class MusicBrainz {
  readonly #interval: number;

  constructor(env: Env) {
    this.#interval = Number(env.MUSICBRAINZ_INTERVAL_MS ?? "1100");
  }

  searchRecording(artist: string, title: string) {
    return this.#search(`artist:"${escape(artist)}" AND recording:"${escape(title)}"`);
  }

  searchByIsrc(isrc: string) {
    return this.#search(`isrc:"${escape(isrc)}"`);
  }

  // MusicBrainz sheds load with 503 (or 429) and a Retry-After, often for a second or two, so a refusal
  // waits as asked and tries again. Three refusals in a row, or connections that fail, make MusicBrainz
  // unavailable (MusicBrainzError): the track waits for a later run. A 4xx it gives for the search
  // itself is that track's failure, a plain Error.
  async #search(query: string): Promise<Recording[]> {
    const url = new URL(`${BASE_URL}/recording`);
    url.search = new URLSearchParams({ query, limit: "5", fmt: "json" }).toString();
    let wait = this.#interval;
    let refusal = "";
    for (let tries = 0; tries < REFUSALS; tries++) {
      await new Promise((resolve) => setTimeout(resolve, wait));
      const response = await fetch(url, { headers: { "User-Agent": USER_AGENT, Accept: "application/json" } }).catch(
        (error: Error) => `MusicBrainz API connection error: ${error.message}`,
      );
      if (typeof response === "string") {
        refusal = response;
        wait = this.#interval;
        continue;
      }
      if (response.ok)
        return (((await response.json()) as { recordings?: RawRecording[] }).recordings ?? []).map(parseRecording);
      const reason = `MusicBrainz API error (${response.status}): ${(await response.text()).slice(0, 200)}`;
      if (response.status < 500 && response.status !== 429) throw new Error(reason);
      refusal = reason;
      wait = Math.max(this.#interval, retryAfterMs(response));
    }
    throw new MusicBrainzError(refusal);
  }
}

const REFUSALS = 3;
const MAX_RETRY_AFTER_MS = 10_000;

// Retry-After in seconds, at most 10; a date or nothing counts as no wait beyond the usual.
function retryAfterMs(response: Response): number {
  const seconds = Number(response.headers.get("retry-after"));
  return Number.isFinite(seconds) && seconds > 0 ? Math.min(seconds * 1000, MAX_RETRY_AFTER_MS) : 0;
}

interface RawRecording {
  id?: string;
  title?: string;
  length?: number;
  "artist-credit"?: { name?: string; artist?: { id?: string; name?: string } }[];
  tags?: { name: string; count?: number | string }[];
  releases?: { id?: string; title?: string; date?: string }[];
}

function parseRecording(recording: RawRecording): Recording {
  const credit = recording["artist-credit"]?.[0] ?? {};
  const artist = credit.artist ?? {};
  return {
    mbid: recording.id ?? null,
    title: recording.title ?? null,
    artistName: credit.name ?? artist.name ?? null,
    artistMbid: artist.id ?? null,
    durationMs: recording.length ?? null,
    tags: parseTags(recording.tags),
    releases: (recording.releases ?? []).map((release) => ({
      mbid: release.id ?? null,
      title: release.title ?? null,
      date: release.date ?? null,
    })),
  };
}

// Tags counted at least once, most counted first.
function parseTags(tags: RawRecording["tags"]): string[] {
  const count = (tag: { count?: number | string }) => Number.parseInt(String(tag.count ?? 0), 10) || 0;
  return (tags ?? [])
    .filter((tag) => count(tag) >= 1)
    .sort((a, b) => count(b) - count(a))
    .map((tag) => tag.name);
}

// Lucene's special characters, each behind a backslash.
const escape = (text: string) => text.replace(/([+\-&|!(){}[\]^"~*?:\\])/g, "\\$1");
