# Connect an AI assistant

Your library has an MCP server, which lets an assistant such as Claude search your music, make playlists and tidy up tags. It covers music, not videos.

## What you need

- **The address:** your library's, followed by `/mcp`, such as `https://music.example.com/mcp`.
- **An API key:** make one on your library's `/settings` page, and copy the secret key straight away.
- **The sign-in header:** the key's two parts, encoded together. This makes it:

  ```bash
  printf '%s' 'your-client-id:your-secret-key' | base64 | tr -d '\n'
  ```

  Put `Basic` and a space in front of the result. It looks like `Basic YmNfMTIz...`.

Treat the header like a password. Anyone who has it can change your library.

## Claude Code

```bash
claude mcp add --transport http synthwaves https://music.example.com/mcp \
  --header "Authorization: Basic YmNfMTIz..."
```

Add `--scope user` to use it in every project. `claude mcp get synthwaves` should then say it is connected.

## Claude on the web and desktop

1. Add a custom connector, with your `/mcp` address.
2. For how it signs in, choose **API key**.
3. Paste the whole header value, including `Basic`, and send it as **Authorization (no prefix)**.

Claude's help pages have [the full steps](https://support.claude.com/en/articles/11175166-getting-started-with-custom-connectors-using-remote-mcp).

## Other assistants

Any assistant that can reach a remote MCP server over HTTP with your own `Authorization` header should work. One that only offers signing in with OAuth won't.

## Things to ask

- "Make a playlist of my favorite songs from the 80s."
- "Which albums have no year? Look them up and fill them in."
- "I have Mana and Maná as two artists. Merge them."
- "Here's a setlist. Make a playlist of the songs I own, and tell me what's missing."

## Before you let it edit

An assistant can rename things, merge artists and albums, and delete playlists. Merging can't be undone from the app, so ask it to show you its plan first. If something goes wrong, you can [take the whole library back](back-up-and-restore.md#undo-a-recent-mistake) to an earlier time.

To cut an assistant off, revoke its API key on the `/settings` page.
