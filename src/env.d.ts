// Secrets, which `wrangler types` can't see: set with `wrangler secret put`, and in .dev.vars locally.
interface Env {
  STORAGE_ACCESS_KEY_ID: string;
  STORAGE_SECRET_ACCESS_KEY: string;
  // Signs REST tokens and blob ids, as Rails' secret_key_base does. The Worker has its own, not Rails'.
  SECRET_KEY_BASE: string;
  // Where writes to the bucket go, path-style, when set: parity points it at a local sink. Unset, they go
  // to the bucket itself, as reads do.
  STORAGE_UPLOAD_ENDPOINT?: string;
  // Encrypts users.youtube_api_key (AES-256-GCM, base64), in place of Rails' Active Record encryption.
  FIELD_ENCRYPTION_KEY: string;
  // The YouTube Data API's base URL, when set: parity points it at a local fake. Unset, it is Google's.
  YOUTUBE_API_BASE?: string;
}
