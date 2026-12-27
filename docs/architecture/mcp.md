# MCP

**MCP** (`src/mcp/`, mounted at `/mcp`): stateless JSON-RPC 2.0, an API key
over HTTP Basic, 60 requests a minute per client. `gateway.json` is Rails'
own `initialize` and `tools/list`, dumped from the mcp gem, so the 28 tools'
names, descriptions and schemas are Rails' word for word, except that
`update_tracks` takes 50 edits, not 500 (D1 runs at most 1,000 statements an
invocation, and an edit costs about 10: a batch counts as one); keep that
when dumping again; `schema.ts` checks
arguments with json_schemer's wording. Reads use the REST listings and
serializers. Most writes call the ported REST action in-process
(`rest-client.ts`: `restV1.request` with a minted token), so a 404 is
"Record not found" and a 422's messages are the tool's error. A secret that
passed bcrypt is remembered by its SHA-256 against the digest it matched
(`api_key_checks`), so later requests skip bcrypt's cost 12.
`upload_track`'s description, Rails' word for word, says embedded tags
are read automatically. On the Worker that happens when
`synthwaves process` next runs, and the arguments still win.
