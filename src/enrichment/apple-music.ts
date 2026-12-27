// AppleMusicService and AppleMusicTokenService: a search of Apple Music's catalog, signed with a
// developer token. The token is an ES256 JWT made from the team id, the key id and the .p8 private key
// (the APPLE_MUSIC_* secrets). It is made once a run, so it lasts an hour, not Rails' cached six months.
const BASE_URL = "https://api.music.apple.com/v1";
const TOKEN_LIFETIME_S = 60 * 60;

// Apple Music is unavailable: it can't be reached, it refuses the token (401, 403), it is busy (429) or
// it fails (5xx). The work waits for the next run. Any other refusal is about the search itself.
export class AppleMusicError extends Error {}
const UNAVAILABLE = new Set([401, 403, 429]);

export interface AppleMusicKeys {
  teamId: string;
  keyId: string;
  privateKey: string;
}

export function appleMusicKeys(env: Env): AppleMusicKeys | null {
  const { APPLE_MUSIC_TEAM_ID: teamId, APPLE_MUSIC_KEY_ID: keyId, APPLE_MUSIC_PRIVATE_KEY: privateKey } = env;
  return teamId && keyId && privateKey ? { teamId, keyId, privateKey } : null;
}

export interface Song {
  appleMusicId: string;
  name: string | null;
  artistName: string | null;
  isrc: string | null;
  contentRating: string | null;
  releaseDate: string | null;
  durationMs: number | null;
  trackNumber: number | null;
}

interface SongResource {
  id: string;
  attributes?: {
    name?: string;
    artistName?: string;
    isrc?: string;
    contentRating?: string;
    releaseDate?: string;
    durationInMillis?: number;
    trackNumber?: number;
  };
}

export class AppleMusic {
  readonly #keys: AppleMusicKeys;
  #token: Promise<string> | null = null;

  constructor(keys: AppleMusicKeys) {
    this.#keys = keys;
  }

  // search_song: the songs the US catalog finds for "artist title".
  async searchSong(artist: string, title: string, limit = 5): Promise<Song[]> {
    const term = `${artist} ${title}`.trim();
    const query = new URLSearchParams({ term, types: "songs", limit: String(limit) });
    let response: Response;
    try {
      response = await fetch(`${BASE_URL}/catalog/us/search?${query}`, {
        headers: { authorization: `Bearer ${await this.#developerToken()}` },
      });
    } catch (error) {
      if (error instanceof AppleMusicError) throw error;
      throw new AppleMusicError(`Apple Music API connection error: ${(error as Error).message}`);
    }
    if (!response.ok) {
      const message = `Apple Music API error (${response.status}): ${(await response.text()).slice(0, 200)}`;
      throw UNAVAILABLE.has(response.status) || response.status >= 500
        ? new AppleMusicError(message)
        : new Error(message);
    }
    const data = await response.json<{ results?: { songs?: { data?: SongResource[] } } }>();
    return (data.results?.songs?.data ?? []).map(song);
  }

  #developerToken(): Promise<string> {
    this.#token ??= developerToken(this.#keys).catch((error: Error) => {
      throw new AppleMusicError(`Apple Music key can't sign: ${error.message}`);
    });
    return this.#token;
  }
}

function song({ id, attributes = {} }: SongResource): Song {
  return {
    appleMusicId: id,
    name: attributes.name ?? null,
    artistName: attributes.artistName ?? null,
    isrc: attributes.isrc ?? null,
    contentRating: attributes.contentRating ?? null,
    releaseDate: attributes.releaseDate ?? null,
    durationMs: attributes.durationInMillis ?? null,
    trackNumber: attributes.trackNumber ?? null,
  };
}

async function developerToken({ teamId, keyId, privateKey }: AppleMusicKeys): Promise<string> {
  const issuedAt = Math.floor(Date.now() / 1000);
  const header = encoded({ alg: "ES256", kid: keyId });
  const payload = encoded({ iss: teamId, iat: issuedAt, exp: issuedAt + TOKEN_LIFETIME_S });
  const key = await crypto.subtle.importKey(
    "pkcs8",
    Buffer.from(privateKey.replace(/-----[^-]+-----/g, "").replace(/\\n|\s/g, ""), "base64"),
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
  // WebCrypto's ECDSA signature is r and s side by side, as JWS wants it.
  const signature = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    key,
    new TextEncoder().encode(`${header}.${payload}`),
  );
  return `${header}.${payload}.${Buffer.from(signature).toString("base64url")}`;
}

const encoded = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
