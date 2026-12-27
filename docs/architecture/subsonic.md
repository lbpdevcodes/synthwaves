# Subsonic

**Subsonic** (`src/subsonic/`):

- `app.ts`: one route answers GET and POST for every method, with or without
  `.view`, and looks the method up in the `METHODS` table. An unknown method
  gets a 404. A new method is one entry in `METHODS`.
- `authentication.ts`: error 40 unless the MD5 token (`t`, `s`) or the
  password (`p`, plain or `enc:` hex) matches the user's plaintext
  `subsonic_password`, as in Rails' `SubsonicAuthentication`.
- `params.ts`: the query string plus a form-encoded body. For a repeated key,
  the last value wins, as in Rails; `all(key)` reads every value
  (`param_values`, for `videoId=1&videoId=2`). Rails parses params while it
  authenticates, so a query or body that sends a key both plain and with
  brackets (`videoId` and `videoId[]`), or isn't URL-encoded UTF-8, is a
  plain 400 before any method runs.
- `envelope.ts` and `xml.ts`: the `subsonic-response` envelope. JSON only when
  `f=json`, otherwise XML, and errors go out with HTTP 200.
- **A Float column is a `RubyFloat`** (`src/lib/ruby.ts`): XML writes it as
  Ruby's `Float#to_s` (`1289.0`, `1.0e+15`), JSON as the plain number.
- **A method may answer with a whole `Response`**, such as getVideoSubtitle's
  WebVTT.
- **A song list can repeat a track.** A few production tracks hold two audio
  attachments, so joins count them twice, as Rails' counts do. `songEntries`
  keeps repeats and loads in parts of 2,000 ids, under D1's 100 KB statement cap.
- **Album lists** (`src/subsonic/album-list.ts`) run the statements Rails
  logged: a listable list pages in two steps (DISTINCT ids, then the eager load
  in first-appearance order), so SQLite breaks ties as it does for Rails.
