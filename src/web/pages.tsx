import { raw } from "hono/html";
import type { Child } from "hono/jsx";

// The two pages the apps open: plain HTML, with Turbo loaded, because Hotwire Native drives the
// iOS Profile tab through Turbo and refuses a page without it.
function Layout({ title, children }: { title: string; children: Child }) {
  return (
    <>
      {raw("<!DOCTYPE html>")}
      <html lang="en">
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
          <title>{title} · synthwaves.fm</title>
          <script type="module" src="/assets/turbo.min.js"></script>
          <style>{`
          :root { color-scheme: dark light; font-family: system-ui, sans-serif; }
          main { max-width: 22rem; margin: 4rem auto; padding: 0 1rem; display: grid; gap: 1rem; }
          form { display: grid; gap: 0.75rem; }
          input, button { font: inherit; padding: 0.6rem; }
        `}</style>
        </head>
        <body>
          <main>{children}</main>
        </body>
      </html>
    </>
  );
}

export function LoginPage({ email = "", alert }: { email?: string; alert?: string }) {
  return (
    <Layout title="Sign in">
      <h1>Sign in</h1>
      {alert && <p role="alert">{alert}</p>}
      <form method="post" action="/session">
        <input type="email" name="email_address" value={email} placeholder="Email address" required autofocus />
        <input type="password" name="password" placeholder="Password" required />
        <button type="submit">Sign in</button>
      </form>
    </Layout>
  );
}

export function ProfilePage({ email }: { email: string }) {
  return (
    <Layout title="Profile">
      <p>Signed in as {email}</p>
      <form method="post" action="/session">
        <input type="hidden" name="_method" value="delete" />
        <button type="submit">Sign out</button>
      </form>
    </Layout>
  );
}
