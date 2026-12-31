# After setup

Your library works as soon as you've made your account at `/setup`. Everything here is optional.

## Use your own domain

The domain has to be on the same Cloudflare account already.

1. In the Cloudflare dashboard, open **Workers & Pages** and select your library's Worker.
2. Go to **Settings**, then **Domains & Routes**, **Add**, **Custom Domain**.
3. Enter the address you want, such as `music.example.com`.

Your `workers.dev` address keeps working. To turn it off, deploy with `WORKERS_DEV=off`:

- **From a terminal:** run `WORKERS_DEV=off npm run deploy`, this time and every later one.
- **From GitHub:** add `WORKERS_DEV` as a build variable, set to `off`, in the Worker's build settings.

Apps signed in at the old address need to sign in again at the new one.

## Turn on Apple Music details

MusicBrainz fills in song details without any setup. Apple Music can add more, such as which songs are explicit. It needs a paid Apple Developer account.

1. At [developer.apple.com](https://developer.apple.com/account), make a key with access to MusicKit, and download its `.p8` file.
2. In your Worker's **Settings**, under **Variables and Secrets**, add these as secrets:

   | Name                      | Value                            |
   | ------------------------- | -------------------------------- |
   | `APPLE_MUSIC_TEAM_ID`     | Your Apple team's ID             |
   | `APPLE_MUSIC_KEY_ID`      | The key's ID                     |
   | `APPLE_MUSIC_PRIVATE_KEY` | Everything inside the `.p8` file |

3. Select **Deploy**.

Your library looks up a few songs every five minutes, including ones you added earlier.

## Update

- **From GitHub:** press **Sync fork** on your fork. Cloudflare then builds the new version.
- **From a terminal:** in the project's folder, run `git pull`, `npm ci` and `npm run deploy`.

Your library, domain and settings stay as they are. Keep to the way you started, because the other one can make a second, empty library.

## Fix common problems

**I lost the setup code.** In your Worker's **Settings**, under **Variables and Secrets**, set the secret `SETUP_CODE` to any words you like. Then use them at `/setup`.

**`/setup` sends me to the sign-in page.** The library already has its account, and it only ever has one.

**Signing in fails with an error page.** Check that the account is on the Workers Paid plan. Checking a password takes more processing time than the free plan allows.

**Signing in says "Try again later."** There were too many tries. Wait three minutes.

**The deploy fails and mentions R2.** Open **R2** in the Cloudflare dashboard and finish turning it on, then deploy again.

**The deploy asks for a `workers.dev` subdomain.** Open **Workers & Pages** in the dashboard and choose one under **Your subdomain**, then deploy again.

**I forgot my password.** There is no reset by email, so keep it in a password manager. Changing it on the `/settings` page needs the current one.
