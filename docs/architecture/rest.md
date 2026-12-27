# REST

**REST** (`src/rest/`, mounted at `/api/v1`):

- `app.ts`: each route that needs a user carries the `signedIn` middleware.
  The check is never applied across the whole of `/api/v1`, so a path the API
  doesn't have stays a 404, as Rails' router answers, never a 401.
- `authentication.ts`: `BaseController#authenticate_with_jwt!`. Rails strips
  every `Bearer ` from the header, so a bare token passes. Anything else gets
  401 `{"error":"Unauthorized"}`.
- `tokens.ts`: HS256, an hour long, signed with the `SECRET_KEY_BASE` secret, not
  Rails' `secret_key_base`. The apps never read inside a token, and they mint
  again after a 401, so the tokens Rails minted die once at the cutover.
- `auth.ts`: `auth/token` reads `params` (query, form or JSON), and
  `native_token` reads the body only.
- `rate-limit.ts`: Rails' `rate_limit`, as a fixed window that opens with the
  first request. Rails counts in its cache. The Worker counts in the D1 table
  `rate_limits`, its own table that Rails doesn't have.
- `respond.ts`: `render json:` text. Under `load_defaults` 8.1 and later,
  Rails escapes neither `<>&` nor U+2028/U+2029, so `JSON.stringify` matches.
  Every answer is `application/json; charset=utf-8`.
- Reads follow the controller's statements with literal values, as Subsonic's
  do. Blueprinter views live in `serializers.ts`: the identifier, then the
  fields by name.
- `pagination.ts`: Pagy 43, as Rails answers it on the copy.
  - `page` goes through `to_i`, and anything below 1 becomes 1. A page past
    the end answers an empty list.
  - `per_page` is 24 by default (a playlist's tracks: 50), at most 100.
    Below 1 is a 500, as Pagy raises.
- `listing.ts`: a paged relation's two statements, Pagy's `count(:all)` and
  the ordered page (`pageOf`). A `DISTINCT` relation (the tracks genre
  filter) counts over its own select, as Active Record writes it.
  `listPage` adds an index action's `Orderable` sort and default paging.
- `ordering.ts`: `Orderable`. `sort` is any column of the table, else
  `created_at`; `direction` is asc or desc, else desc.
- A JSON body that doesn't parse answers a plain 400. Rails draws its HTML
  error page there, which comes with the UI phase.
