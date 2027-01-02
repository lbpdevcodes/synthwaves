# Connect

**One playback session for each listener** (`src/connect/`, SYN-222): a song started on one device goes on
from another, and any device controls the one that plays. The web app and our own apps take part.
Subsonic players don't: they can't say where they are in a song.

- **`PlaybackSession`** is a Durable Object, bound as `PLAYBACK`, one for each user and named by the
  user's id. It keeps whose turn it is to play, and what (`turn.ts`).
- **The turn** has a number, which goes up each time the music goes to a device. What a device says names
  the turn it is about, and an old one is refused. So a device that was away learns that its turn is over,
  and has to stop.

## The routes

With the session cookie at `/web/playback`, and with a token at `/api/v1/playback`. Rails never had them.

- **`GET`** answers `turn`, `device_id` and `playback`: what plays, with its `songs` as every other list gives
  them, or null when there is nothing to go on with.
- **`PUT`** takes `{turn, playback}`, for a device with no time to say it over its connection, as when its page
  closes. It answers 204, 409 when the turn is over, or 400 naming the first field that is missing or wrong.
- **`GET …/live?device=<id>&name=<name>`** is a WebSocket. A device makes up its own id and keeps it. Since any site
  can open one with the visitor's cookie, `/web` checks its Origin.

## What is said

Every device hears `state` when it connects and after every change: `turn`, `device_id`, the `devices` with
their names and whether they are `online`, and `playback` without its songs. A device that doesn't know the
`queue_id` gets the songs with `GET`.

| A device says                                         | And                                                       |
| ----------------------------------------------------- | --------------------------------------------------------- |
| `take` with `playback`                                | it starts something, and the turn is its own              |
| `report` with `turn`, `playback`                      | the playing device says what it does now                  |
| `transfer` with `turn`, `to`                          | the music goes on at that device, from where it is        |
| `command` with `turn`, `command`                      | the playing device hears it, does it, and then reports    |
| `queue` with `turn`, `instead_of`, `restart`, `queue` | the playing device plays other songs, or in another order |
| `ping`, as plain text                                 | it is there; `pong` comes back, and the object sleeps on  |

- The commands are `pause`, `resume`, `next` and `previous`, and with a `value`: `seek`, `jump`, `repeat` and `volume`.
- `instead_of` is the `queue_id` the change was made from, so two devices can't undo each other's.
- **`refused`** comes with a `reason`, and then the state: `stale` (an old turn or queue), `gone` (that device isn't
  connected), `nothing` (nothing plays) or `malformed`.

## Worth knowing

- **Nobody reports each second.** While a song plays, its position is the one reported plus the time since,
  and `GET` never puts it past the song's end.
- **A playing device pings every 30 seconds.** After 90 seconds of silence its song is held where it was, so a
  computer that fell asleep doesn't run a listener's place ahead. When its connection ends, the song stops
  there. It keeps its turn, and can play on when it is back.
- **Signing out, or changing the password, ends every connection,** and those still signed in connect again.
- **Songs are looked up at each `GET`,** among the user's own. One that was deleted leaves the queue. If it was the
  current one, the next song starts from its beginning.
- **A queue is 10,000 songs at most,** since their ids go into one D1 statement.
- **`counted`** says the current song is already in the play history, so the next device doesn't count the same play
  again.
- **It isn't in the nightly backup.** Losing it costs a listener their place, nothing more.
