# Connect

**One playback session for each listener** (`src/connect/`, SYN-222), so a song started on one device can go
on from another. The web app and our own apps take part. Subsonic players don't: they can't say where
they are in a song.

- **`PlaybackSession`** is a Durable Object, bound as `PLAYBACK`, one for each user and named by the
  user's id. It keeps the last report a device made, and when it came.
- **The routes** are `GET` and `PUT /web/playback`, with the session cookie, and the same at
  `/api/v1/playback`, with a token. Rails never had them.
  - `PUT` takes the whole report: `track_ids`, `unshuffled_ids` (or null), `index`, `position` in seconds,
    `playing`, `repeat` and `counted`. It answers 204, or 400 naming the first field that is missing
    or wrong, and then keeps what it had. A queue is 10,000 songs at most, since their ids go into one
    D1 statement.
  - `GET` answers `{"playback": …}`, with `songs` as every other list gives them in place of
    `track_ids`, or null when there is nothing to go on with.
- **Nobody reports each second.** While a song plays, the answer's `position` is the one reported plus the
  time since, and never past the song's end.
- **Songs are looked up at each read,** among the user's own. One that was deleted leaves the queue. If it
  was the current one, the next song starts from its beginning.
- **`counted`** says the current song is already in the play history, so the next device doesn't count
  the same play again.
- **It isn't in the nightly backup.** Losing it costs a listener their place, nothing more.
