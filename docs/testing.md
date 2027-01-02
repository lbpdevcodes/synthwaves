# Testing

- **Test-first:** every behavior gets a test that is seen failing, then passing.
- **The plugin:** tests use Vitest with `@cloudflare/vitest-plugin`. It replaced
  `@cloudflare/vitest-pool-workers`; don't install the old name, which is
  deprecated and wants Vitest 4.
- **Two projects** (`vitest.config.ts`): `cli` runs `test/cli/` in Node, for
  scripts that spawn ffmpeg or read files; `worker` runs the rest in workerd.
  `test/cli/support/fake-synthwaves.ts` plays the server and storage. Tests
  that need ffmpeg are skipped without it.
- **Calling the Worker:** tests run inside workerd. `test/apply-migrations.ts`
  applies `migrations/` to the test D1. Call the Worker with
  `exports.default.fetch(url)` from `cloudflare:workers`, and reach bindings
  with `env` from `cloudflare:test`.
- **Seeding:** a test seeds its own rows in `beforeEach`. `test/support/rest.ts`
  makes API keys at bcrypt cost 4. bcryptjs reads the cost from the digest, and
  Rails' cost 12 takes about 200 ms a check.
- **MCP:** `test/support/mcp.ts` signs in with an API key (`createMcpKey`) and
  calls a tool (`callTool`), reading its text as JSON when it is.
- **D1's query limit:** a Worker invocation may run 1,000 D1 queries, a batch
  counting as one, and local D1 doesn't enforce it. `test/support/d1-queries.ts`
  counts them as Cloudflare does, so a test can hold a long input under it (a
  YouTube import of 1,100 videos, 50 `update_tracks` edits).
- **Storage:** tests use the real local R2 behind `MEDIA`. `testBucket()` empties it and notes
  each call the Worker makes, and `failNext()` makes the next one fail. `readLink()`
  (`test/support/links.ts`) reads what a signed link says. `fakeNetwork()` answers requests to
  other hosts.
- **Connections:** `test/support/live.ts` connects a device to the playback session. Cloudflare warns that
  WebSockets to Durable Objects fail under per-file isolation, and these don't, since users' ids, and so
  the objects' names, are never used twice in a file.
- **Time:** `vi.useFakeTimers({ toFake: ["Date"] })` moves the Worker's clock too
  (token expiry, rate-limit windows), since it runs in the test's isolate.
- **On GitHub:** `.github/workflows/ci.yml` runs the types, lint, web build and every
  test on each pull request and on `main`, with ffmpeg installed so none is skipped.
