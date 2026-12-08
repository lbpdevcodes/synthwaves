# Playlists

synthwaves.fm includes three virtual playlists (`all`, `podcasts` and `favorites`) alongside user-created playlists. Virtual playlists cannot be modified or deleted, but they can be shuffled (see [`shufflePlaylist`](#shuffleplaylist)).

## `getPlaylists`

Returns all playlists, including virtual playlists.

**Path:** `/rest/getPlaylists`

**Parameters:** [Common params](README.md#required-common-parameters) only.

### Response

```json
{
  "subsonic-response": {
    ...
    "playlists": {
      "playlist": [
        {
          "id": "all",
          "name": "All Tracks",
          "songCount": 150,
          "duration": 36000,
          "owner": "user@example.com",
          "public": false
        },
        {
          "id": "podcasts",
          "name": "Podcasts",
          "songCount": 10,
          "duration": 7200,
          "owner": "user@example.com",
          "public": false
        },
        {
          "id": "favorites",
          "name": "Favorites",
          "songCount": 42,
          "duration": 9800,
          "owner": "user@example.com",
          "public": false
        },
        {
          "id": "7",
          "name": "Road Trip",
          "songCount": 25,
          "duration": 5400,
          "owner": "user@example.com",
          "public": false
        }
      ]
    }
  }
}
```

| Field | Type | Description |
|-------|------|-------------|
| `id` | string | Playlist ID (`all`, `podcasts` and `favorites` are virtual) |
| `name` | string | Playlist name |
| `songCount` | integer | Number of streamable tracks (a track listed twice counts twice) |
| `duration` | integer | Total length of those tracks, in whole seconds |
| `owner` | string | Owner's email address |
| `public` | boolean | Always `false` |

---

## `getPlaylist`

Returns a playlist with its tracks.

**Path:** `/rest/getPlaylist`

### Parameters

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `id` | string | Yes | Playlist ID (numeric, `all`, `podcasts`, or `favorites`) |

### Response

```json
{
  "subsonic-response": {
    ...
    "playlist": {
      "id": "7",
      "name": "Road Trip",
      "songCount": 25,
      "duration": 5400,
      "owner": "user@example.com",
      "public": false,
      "entry": [
        {
          "id": "42",
          "parent": "5",
          "isDir": false,
          "title": "Xtal",
          "album": "Selected Ambient Works",
          "artist": "Aphex Twin",
          "duration": 290,
          "albumId": "5",
          "artistId": "1",
          "type": "music"
        }
      ]
    }
  }
}
```

Entries use the standard [child shape](README.md#child-track). For user-created playlists, entries are ordered by position. The `all` virtual playlist returns all music tracks alphabetically. The `podcasts` virtual playlist returns the 5 most recent episodes per podcast, ordered by newest first. The `favorites` virtual playlist returns every streamable track the user has starred, most recently starred first. Starring or unstarring a song (`star` / `unstar`) changes it immediately. Once a virtual playlist has been shuffled, it returns its entries in that shuffled order instead, until the next shuffle.

### Errors

| Code | Message | Cause |
|------|---------|-------|
| 70 | Playlist not found | Invalid playlist ID |

---

## `createPlaylist`

Creates a new playlist or updates an existing one. When song IDs are provided, the playlist's tracks are replaced entirely.

**Path:** `/rest/createPlaylist`

### Parameters

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `name` | string | Conditional | Playlist name (required for new playlists, optional for updates) |
| `playlistId` | string | No | Existing playlist ID to update |
| `songId` | string/array | No | Track ID(s) to set as the playlist contents. Replaces all existing tracks. |

To create a new playlist:

```
/rest/createPlaylist?name=My+Playlist&songId=42&songId=43&...
```

To update an existing playlist's tracks:

```
/rest/createPlaylist?playlistId=7&songId=42&songId=43&...
```

### Response

```json
{
  "subsonic-response": {
    ...
    "playlist": {
      "id": "7",
      "name": "My Playlist",
      "songCount": 2,
      "duration": 480,
      "owner": "user@example.com",
      "public": false
    }
  }
}
```

### Errors

| Code | Message | Cause |
|------|---------|-------|
| 70 | Playlist not found | Invalid `playlistId` |
| 70 | Cannot modify a virtual playlist | `playlistId` is `all`, `podcasts` or `favorites` |

---

## `deletePlaylist`

Deletes a playlist.

**Path:** `/rest/deletePlaylist`

### Parameters

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `id` | string | Yes | Playlist ID to delete |

### Response

Returns an empty success response.

```json
{
  "subsonic-response": {
    "status": "ok",
    "version": "1.16.1",
    ...
  }
}
```

### Errors

| Code | Message | Cause |
|------|---------|-------|
| 70 | Playlist not found | Invalid playlist ID |
| 70 | Cannot delete a virtual playlist | ID is `all`, `podcasts` or `favorites` |

---

## `shufflePlaylist`

A synthwaves extension, not part of the Subsonic API. Saves the playlist's songs in a new random order, numbered from 1, and answers like `getPlaylist`, with the entries in that order. With two or more songs the order always changes. Clients that never call it still see the new order through `getPlaylist`.

A virtual playlist (`all`, `podcasts` or `favorites`) can be shuffled too. It has no stored order, so the server saves a shuffle for it:

- **What stays the same:** the playlist still decides which songs it holds.
- **What changes:** `getPlaylist` returns them in the shuffled order until the next `shufflePlaylist`.
- **New songs:** a song that joins it, such as a new favorite, lands at a random place.
- **Shared with the web:** `favorites` shares its shuffle with the web's Favorites smart playlist, so both agree on the order of the songs they have in common.

**Path:** `/rest/shufflePlaylist`

### Parameters

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `id` | string | Yes | Playlist ID to shuffle |

```
/rest/shufflePlaylist?id=7
```

### Response

```json
{
  "subsonic-response": {
    ...
    "playlist": {
      "id": "7",
      "name": "My Playlist",
      "songCount": 2,
      "duration": 480,
      "owner": "user@example.com",
      "public": false,
      "entry": [
        { "id": "43", "title": "Second Song", ... },
        { "id": "42", "title": "First Song", ... }
      ]
    }
  }
}
```

### Errors

| Code | Message | Cause |
|------|---------|-------|
| 10 | Required parameter is missing: id | No `id` |
| 70 | Playlist not found | Invalid playlist ID |
