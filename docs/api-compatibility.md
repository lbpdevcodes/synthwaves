# API compatibility

The APIs were ported from the Rails app, and its clients rely on its exact answers.

- **Same URLs and response shapes.** Every API keeps its Rails URL and response
  shape, so Subsonic players, MCP clients and `bin/import_*` work
  unchanged.
- **Subsonic XML must match byte for byte** what Rails' `Builder::XmlMarkup`
  renders: scalars as attributes, nested values as child elements, and an
  explicit closing tag on every element (never `<x/>`). To see Rails' exact
  output, run the formatter's code under `bundle exec ruby` in `../synthwaves`.
  - **Escaping is Builder 3.3's:** a character outside XML's Char production
    becomes U+FFFD; `&`, `<` and `>` are escaped everywhere; and in attributes a
    newline becomes `&#10;`, a carriage return `&#13;` and `"` becomes `&quot;`.
    Non-ASCII stays literal UTF-8. A nil attribute is written as `name=""`.
- **Subsonic methods:**
  - **Where they live:** `src/subsonic/methods.ts` maps each method name to a
    function that takes `{ db, user, params }` and returns the response hash.
    Each group, browsing for example, lives in its own module.
  - **Order:** keep Rails' ORDER BY, which is binary for names. Where Rails
    leaves the order to the query plan, keep the SQL copied from Rails.
  - **Ruby semantics:** port them exactly. `.compact` drops only nil (it keeps
    `""`, `0` and `false`). `name[0]&.upcase` is the first code point, upcased.
  - **Ruby's string methods live in `src/lib/ruby.ts`.** The Rails app runs
    Ruby 4.0, so check a doubt with its `ruby -e`.
    - `strip` removes ASCII whitespace and NULs from both ends, and no other
      space.
    - `downcase` maps each character on its own, with no final sigma. Use it,
      never `toLowerCase`, wherever Ruby downcases.
    - `blank` is `[[:space:]]`: NEL counts as a space, and the byte order mark
      doesn't.
    - `toF` is `String#to_f`: the number a string starts with, after ASCII
      whitespace, with single underscores between digits ("1_000.2_5" is
      1000.25), and 0.0 when it starts with none.
- **REST params:**
  - **A param in a WHERE goes through `integerForWhere`**, Active Model's cast:
    `"3abc"` is 3, and `"abc"` or a blank is NULL, so `folder_id = NULL` matches
    nothing. `find(params[:id])` reads `toI`.
  - **Reads** use `allParams` (`src/rest/request-params.ts`): flat string values,
    with the query string's over the body's, as Rails merges them.
  - **Writes** use `railsParams` (`src/rest/rails-params.ts`), a port of Rails
    8.1's `ParamBuilder`: nested keys (`a[b]`, `a[]`, `a[][b]`), a JSON body's
    own types with nulls dropped from lists, a non-object JSON body under
    `_json`, and the query string over the body, then the path over both.
  - **Wrapping:** pass a wrapping (the model's key and its column names) for
    a controller Rails wraps. A JSON body's attributes then also arrive under
    the key, as `wrap_parameters` does, unless params already has it. Forms
    are never wrapped.
  - **`require` and `permit`:** `requireHash` answers 400 for a missing or
    blank key. `permitScalars` keeps only scalars.
  - **Rails' crashes:** throw `RailsCrash` where Rails would raise an error its
    controller doesn't rescue. The answer is the status ActionDispatch's
    `rescue_responses` gives that error. `RecordInvalid` (a `create!` that
    fails) is a 422. Anything unlisted, such as calling `permit` on a string,
    is a 500.
  - **Order:** a write reads params before it finds its record, so a body
    Rails can't parse is a 400 even for an unknown id.
  - **Ids:** `idParam` casts an id param as `find` does: a string by how it
    starts, a number truncated, true as 1. `findOwned` takes one.
  - **Attribute casts** (`src/rest/active-model.ts`) are Active Model's:
    `castText` (true is "t"), `castInteger` ("3x" is 3, a blank is nil) and
    `castFloat` ("1.5e2x" is 150.0, through `toF`). Rails' SQLite adapter
    stores a NaN or an Infinity as text (`storedFloat`), and its JSON answers
    null for one.
- **D1 batches:** a write that is one Rails transaction runs as one
  `db.batch()`, which is a transaction too. A batch counts as one query
  against the per-invocation limit (1,000 on Workers Paid), however many
  statements it holds. Each statement is still capped at 100 KB of SQL and
  100 bound parameters, and the whole batch at 30 seconds.
- **Destroys** (`src/rest/cascade.ts`) port `dependent: :destroy` as
  statements over subselects of ids, never lists of ids, deleting children
  before parents in one batch.
  - **Counters:** a playlist loses one entry per destroyed entry, and its
    `updated_at` stays. Positions keep their gaps.
  - **Attachments:** `has_one` finds one row with no ORDER BY, from the
    uniqueness index. So of a record's duplicate attachments, only the one
    with the lowest `blob_id` goes, and the copy has 12 tracks with two.
  - **Blobs wait for the purge sweep** (`src/storage/purges.ts`). Where Rails
    queues `ActiveStorage::PurgeJob`, every statement that detaches a blob
    first records its id and key in `blob_purges`, in the same batch, and the
    blob row stays. A cover the
    API removes is purged at once, as in Rails: its row goes then, and only
    its object waits. The hourly cron (`scheduled` in `src/index.ts`) deletes
    recorded blobs' rows and objects, keeping a blob an attachment uses again,
    and only when `PURGE_BLOBS` is `on`, as it is since the cutover. Nothing
    else deletes from the bucket but an upload's own
    unfinished parts and the 3am backup, which deletes its own from a week
    before. Rails also deletes an image blob's `variants/<key>/`
    prefix; tracked variants (the default since Rails 6.1) leave it empty, so
    the sweep doesn't list it.
  - **Taggings:** an album's and an artist's taggings stay, since only Track
    declares the association.
- **`tracks_search` never loses a row.** `TrackSearchIndexService.remove`
  binds the id as text, and the index stores integers, so it matches
  nothing. A destroy leaves its tracks' rows, and an artist renamed or an
  album moved or retitled adds a row for each of its tracks and keeps the old
  ones. A track's own update (`TrackUpdate`) adds none: it saves the track
  twice in one transaction, and the second save clears `saved_changes` before
  `after_update_commit` reads them. The Worker does the same.
  SYN-152 fixes the index.
- **Uploads** (`src/storage/uploads.ts`, `bucket.ts`) build the blob as
  Active Storage does:
  - a 28-character base36 key and the file's MD5;
  - the name Rack reads: percent escapes decoded when every `%` starts one;
  - the type from `src/storage/marcel.ts`, a port of Marcel 1.1.0 over its own
    tables. Regenerate them with `scripts/marcel-tables.rb` if Marcel changes.
    The bytes' type wins unless the declared type or the name's type is a
    child of it;
  - metadata `{"identified":true,"analyzed":true}`. Rails analyzes an upload
    in the request; its width, height and audio fields are left out, since
    nothing reads them.

  The Worker puts the object before it writes the rows, so a failed upload
  leaves no row. Rails reads an audio upload's tags (WahWah) in the request.
  The Worker files the track as Rails files a file with no tags: titled by
  its name, under "Unknown Artist" and "Unknown Album"
  (`src/rest/track-uploads.ts`). It queues `tags`, and `synthwaves process`
  refiles the track when it reads them.
  - **Import's `audio_file` dedupes by file name.** Rails' multipart import
    looks for the same track by its tags before filing it. The Worker
    can only look by the name it files under. No client sends that shape:
    `push_library.rake` sends `signed_blob_id` with its own tags, which
    dedupe as Rails does.

- **after_commit callbacks run in the order Rails saved the records,** after
  the whole transaction. A write that saves several records adds its index
  rows in that order. In a merge (`src/rest/merges.ts`) the order is:
  - each source album, by id. One that folds into a twin gives a row for
    each track it moved, and one that moves gives `reassign_tracks_to_artist`
    (every track on it, guests too, credited to the target, with no
    timestamp), then a row for each of its tracks;
  - then the tracks the sweep moved, by id. A swept track on a moved album
    gets its second row here.
