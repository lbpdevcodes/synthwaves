# Storage and media URLs

- **Media answers redirect straight to the bucket** (`src/storage/`): a
  presigned GET for `<bucket>.<endpoint host>/<blob key>` (after `STORAGE_PREFIX/` when one is set), five
  minutes long, with Active Storage's `response-content-disposition`
  (`content-disposition.ts`, i18n's transliteration table) and
  `response-content-type`. Rails takes two hops (its blob URL, then the bucket).
  Images come at their own size, whatever
  `size` asks. aws4fetch is used only in `presign.ts`. Vars are in
  `wrangler.jsonc`, and the key is the secrets `STORAGE_ACCESS_KEY_ID` and
  `STORAGE_SECRET_ACCESS_KEY`.
  The deploy vars name R2. Tests pin their own Linode-shaped values in `vitest.config.ts`, so a deploy change moves no fixture.
- **Blob URLs in REST answers** (`url_for(attachment)`) come from
  `blobRedirectUrl` in `src/storage/blob-redirect.ts`:
  - Rails' path, `/rails/active_storage/blobs/redirect/<signed id>/<filename>`,
    with the request's origin. Rails reads `APP_HOST` instead.
  - The signed id is Rails' message, `{"_rails":{"data":<blob id>,"pur":"blob_id"}}`,
    in base64url, with an HMAC-SHA256 under `SECRET_KEY_BASE`. It never expires.
  - The filename is sanitized, then escaped as Journey's `escape_segment`.
  - The route answers a 302 to `blobUrl` with `Cache-Control: max-age=300, private`,
    and takes `?disposition=attachment`. A URL Rails issued gets a 404 here.
