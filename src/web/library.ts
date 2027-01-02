import { Hono, type Context } from "hono";
import { csrf } from "hono/csrf";
import { connectPlayer, showPlayback, updatePlayback } from "../connect/routes";
import { railsTimestamp } from "../lib/rails-time";
import { attachedBlob } from "../storage/attachments";
import { fileUrl } from "../storage/files";
import { findAlbum, listAlbums } from "./albums";
import { findArtist, listArtists } from "./artists";
import { coverResponse } from "./covers";
import { addFavorite, favoriteTrackIds, removeFavorite } from "./favorites";
import { home, shuffledLibrary } from "./listening";
import { search } from "./search";
import { findPlaylist, listPlaylists } from "./playlists";
import { findShow, findVideo, listVideos, savePosition, subtitleText, videoFileUrl } from "./videos";
import { sessionUser, type SessionUser } from "./sessions";

// What the React app reads, as JSON, with the session cookie. /api/v1 stays Rails' word for word and
// takes only a Bearer token, so the app has routes of its own.
export const library = new Hono<{ Bindings: Env; Variables: { user: SessionUser } }>();

const idParam = (c: Context) => Number(c.req.param("id")) || 0;

const originOf = (c: Context) => new URL(c.req.url).origin;

const found = (c: Context, record: object | null) => (record ? c.json(record) : c.json({ error: "Not found" }, 404));

library.use("*", async (c, next) => {
  const user = await sessionUser(c);
  if (!user) return c.json({ error: "Unauthorized" }, 401);
  c.set("user", user);
  await next();
});

// A form on another site can't write as the visitor.
library.use("*", csrf());

library.get("/playlists", async (c) => c.json({ playlists: await listPlaylists(c.env.DB, c.get("user").id) }));

library.get("/playlists/:id", async (c) => found(c, await findPlaylist(c.env.DB, c.get("user").id, c.req.param("id"))));

library.get("/artists", async (c) => c.json({ artists: await listArtists(c.env.DB, c.get("user").id) }));
library.get("/artists/:id", async (c) => found(c, await findArtist(c.env.DB, c.get("user").id, idParam(c))));

library.get("/albums", async (c) => c.json({ albums: await listAlbums(c.env.DB, c.get("user").id) }));
library.get("/albums/:id", async (c) => found(c, await findAlbum(c.env.DB, c.get("user").id, idParam(c))));

library.get("/home", async (c) => c.json(await home(c.env.DB, c.get("user").id)));
library.get("/shuffle", async (c) => c.json({ songs: await shuffledLibrary(c.env.DB, c.get("user").id) }));
library.get("/search", async (c) => c.json(await search(c.env.DB, c.get("user").id, c.req.query("q") ?? "")));

library.get("/favorites", async (c) => c.json({ track_ids: await favoriteTrackIds(c.env.DB, c.get("user").id) }));
library.put("/favorites/:id", async (c) =>
  (await addFavorite(c.env.DB, c.get("user").id, idParam(c))) ? c.body(null, 204) : found(c, null),
);
library.delete("/favorites/:id", async (c) => {
  await removeFavorite(c.env.DB, c.get("user").id, idParam(c));
  return c.body(null, 204);
});

library.get("/videos", async (c) => c.json(await listVideos(c.env.DB, c.get("user").id)));
library.get("/shows/:id", async (c) => found(c, await findShow(c.env.DB, c.get("user").id, idParam(c))));
library.get("/videos/:id", async (c) => found(c, await findVideo(c.env.DB, c.get("user").id, idParam(c))));
library.get("/videos/:id/file", async (c) => {
  const url = await videoFileUrl(c.env, originOf(c), c.get("user").id, idParam(c));
  return url ? c.redirect(url, 302) : found(c, null);
});
library.get("/videos/:id/subtitles/:subtitle", async (c) => {
  const vtt = await subtitleText(c.env.DB, c.get("user").id, idParam(c), Number(c.req.param("subtitle")) || 0);
  return vtt === null ? found(c, null) : c.body(vtt, 200, { "content-type": "text/vtt; charset=utf-8" });
});
library.put("/videos/:id/position", async (c) => {
  const { position } = (await c.req.json().catch(() => ({}))) as { position?: unknown };
  if (typeof position !== "number" || !(position >= 0)) return c.json({ error: "position must be 0 or more" }, 400);
  return (await savePosition(c.env.DB, c.get("user").id, idParam(c), position)) ? c.body(null, 204) : found(c, null);
});

library.get("/covers/:id", (c) => coverResponse(c.env, c.get("user").id, idParam(c)));

// The track's audio, by a redirect to a signed link (storage/files.ts). The player's <audio> asks
// here with the cookie, and the desktop app hands the link itself to its player, which has no cookie.
library.get("/tracks/:id/audio", async (c) => {
  const track = await c.env.DB.prepare(`SELECT "id" FROM "tracks" WHERE "id" = ? AND "user_id" = ?`)
    .bind(Number(c.req.param("id")) || 0, c.get("user").id)
    .first<{ id: number }>();
  const audio = track && (await attachedBlob(c.env.DB, "Track", track.id, "audio_file"));
  if (!audio) return c.json({ error: "Not found" }, 404);
  return c.redirect(await fileUrl(c.env, originOf(c), audio), 302);
});

// PlayHistoriesController#create: the player records a play once a track has played for half its
// length or four minutes.
library.post("/plays", async (c) => {
  const { track_id: trackId } = (await c.req.json().catch(() => ({}))) as { track_id?: unknown };
  const user = c.get("user");
  const track = await c.env.DB.prepare(`SELECT "id" FROM "tracks" WHERE "id" = ? AND "user_id" = ?`)
    .bind(Number(trackId) || 0, user.id)
    .first<{ id: number }>();
  if (!track) return c.json({ error: "Not found" }, 404);
  const now = railsTimestamp(new Date());
  await c.env.DB.prepare(
    `INSERT INTO "play_histories" ("user_id", "track_id", "played_at", "created_at", "updated_at") VALUES (?, ?, ?, ?, ?)`,
  )
    .bind(user.id, track.id, now, now, now)
    .run();
  return c.body(null, 200);
});

// What the visitor plays, for whichever device goes on with it.
library.get("/playback", showPlayback);
library.put("/playback", updatePlayback);
// A WebSocket is a GET, which csrf() lets any site make with the visitor's cookie.
library.get("/playback/live", async (c, next) => {
  if (c.req.header("origin") !== originOf(c)) return c.json({ error: "Forbidden" }, 403);
  await next();
});
library.get("/playback/live", connectPlayer);
