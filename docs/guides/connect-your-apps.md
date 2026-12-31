# Connect your apps

Every app needs your library's address, such as `https://music.example.com`.

## Mac, Windows and Linux

1. Download the desktop app from [its latest release](https://github.com/lbpdevcodes/synthwaves-desktop/releases/latest).
2. Open it and enter your library's address.
3. Sign in with your email address and password.

It plays music and videos, edits playlists, uploads music, and keeps songs on your computer to play offline. The Mac app needs macOS 13.3 or later. The Windows and Linux apps haven't been tested yet, and Windows will warn that the installer is unsigned.

## A phone, a car or any browser

Open your library's address and sign in. The web app plays music and videos, with controls big enough for a car's touch screen. You stay signed in on that browser.

Some cars block video while they're moving.

To edit playlists or upload music, use the desktop app.

## Subsonic players

Many music players can connect to a Subsonic server, and your library works as one.

1. Open `/settings` on your library's address.
2. Under **Subsonic apps**, find the server, username and password.
3. Enter all three in the player.

The Subsonic password isn't the one you sign in with. If it says "None yet", or you'd like a different one, use **Change Subsonic password** on the same page. Leave the box empty for a random one. Players using the old password then have to sign in again.

If a player won't connect, check that its server address starts with `https://` and has nothing after the domain. The player adds `/rest` itself.
