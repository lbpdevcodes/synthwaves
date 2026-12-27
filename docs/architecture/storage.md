# Storage and media URLs

- **Files live in the R2 bucket bound as `MEDIA`,** each at the root, named by its blob's key
  (`src/storage/bucket.ts`). There are no storage keys or bucket names to set, and `wrangler dev` keeps
  its files locally.
- **Media answers redirect to a signed link,** `/files/<message>--<signature>` on the library's own
  address (`src/storage/files.ts`). A player, an `<img>` or a desktop app can follow it without the
  visitor's sign-in.
  - The message says what the link is for (read, upload, or one part of an upload), the file's key, and
    until when, signed under `SECRET_KEY_BASE`. A read lasts five minutes, a film's six hours, and an
    upload's an hour.
  - Reading answers a `Range` with that part, which seeking needs. A link that ran out is a 403.
  - Files share the app's address, so none may run there: a type a browser would run is served as a
    binary attachment, and every answer carries `nosniff` and a sandboxing CSP.
  - Images come at their own size, whatever `size` asks.
- **Uploads** go through the Worker. Cloudflare takes at most 100 MB in one request on its Free and Pro
  plans, so a larger file goes up in 64 MiB parts (`src/storage/multipart.ts`). R2 checks a whole file's
  MD5. The Worker checks each part's.
- **Blob URLs in REST answers** (`url_for(attachment)`) come from
  `blobRedirectUrl` in `src/storage/blob-redirect.ts`:
  - Rails' path, `/rails/active_storage/blobs/redirect/<signed id>/<filename>`,
    with the request's origin. Rails reads `APP_HOST` instead.
  - The signed id is Rails' message, `{"_rails":{"data":<blob id>,"pur":"blob_id"}}`,
    in base64url, with an HMAC-SHA256 under `SECRET_KEY_BASE`. It never expires.
  - The filename is sanitized, then escaped as Journey's `escape_segment`.
  - The route answers a 302 to a signed link with `Cache-Control: max-age=300, private`,
    and takes `?disposition=attachment`. A URL Rails issued gets a 404 here.
