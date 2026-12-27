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
