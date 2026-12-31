# Back up and restore

**Your music and video files are not copied for you.** Keep the originals, or make the copy described below.

| What                                          | Kept for you                                                                    |
| --------------------------------------------- | ------------------------------------------------------------------------------- |
| Songs' details, playlists, favorites, history | Any minute of the last 30 days, by Cloudflare. Also a nightly copy, for 7 days. |
| Music, video, cover and subtitle files        | One copy only, in your R2 bucket                                                |

The nightly copy is made at 3am UTC, and sits in the same R2 bucket as your files. Deleting the bucket loses both.

The commands here run in the project's folder, signed in with `npx wrangler login`.

## Undo a recent mistake

Cloudflare can take the database back to any minute of the last 30 days (7 on its free plan). **Everything since then is lost**, including new playlists and uploads.

1. Find your library's database:

   ```bash
   npx wrangler d1 list
   ```

2. Take it back, giving the time in UTC:

   ```bash
   npx wrangler d1 time-travel restore YOUR-DATABASE --timestamp 2027-01-15T18:30:00Z
   ```

It asks before it changes anything, then prints a bookmark. Keep that: restoring to it undoes the restore.

This doesn't bring back files. A song deleted since then comes back to the list, but its audio is removed for good within about an hour of deleting it.

## Copy everything to your computer

[rclone](https://rclone.org/install/) copies the whole bucket, nightly database copies included.

1. In the Cloudflare dashboard, under **R2**, select **Manage** next to **API Tokens**. Make a token with **Object Read only** permission for your library's bucket.
2. Add this to rclone's settings file, which `rclone config file` finds for you:

   ```ini
   [synthwaves]
   type = s3
   provider = Cloudflare
   access_key_id = your-access-key-id
   secret_access_key = your-secret-access-key
   endpoint = https://YOUR-ACCOUNT-ID.r2.cloudflarestorage.com
   acl = private
   no_check_bucket = true
   ```

3. Find the bucket's name with `npx wrangler r2 bucket list`, then copy it:

   ```bash
   rclone copy synthwaves:YOUR-BUCKET ~/synthwaves-backup --progress
   ```

Run the last command again whenever you like. It only fetches what's new. The files have codes for names, and the database copy says which song or video each one is, so keep them together.

Keep the copy private. The database includes your email address and Subsonic password.

## Restore a nightly copy

Use this when the database is gone, or the mistake is too old to undo. It fills a new database, so your current one isn't touched until the last step.

1. Get the copy, if you don't have it. The newest is usually today's or yesterday's:

   ```bash
   npx wrangler r2 object get YOUR-BUCKET/backups/d1/2027-01-15.sql.gz --remote --file backup.sql.gz
   gunzip backup.sql.gz
   ```

2. Make an empty database, and note the id it prints:

   ```bash
   npx wrangler d1 create library-restored
   ```

3. Save this as `.wrangler/restore.json`, with that id:

   ```json
   {
     "name": "synthwaves-api",
     "d1_databases": [
       {
         "binding": "DB",
         "database_name": "library-restored",
         "database_id": "THE-NEW-ID",
         "migrations_dir": "../migrations"
       }
     ]
   }
   ```

4. Set up its tables, then load the copy:

   ```bash
   npx wrangler d1 migrations apply DB --remote --config .wrangler/restore.json
   npx wrangler d1 execute DB --remote --config .wrangler/restore.json --file backup.sql
   ```

5. In the Cloudflare dashboard, open your Worker's bindings and change `DB` to `library-restored`.
6. Open your library and check that your music is there. Keep the old database until you're sure.
