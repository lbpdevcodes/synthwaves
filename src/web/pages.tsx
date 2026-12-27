import { raw } from "hono/html";
import type { Child } from "hono/jsx";

// The pages outside the React app: plain HTML forms, with no script.
function Layout({ title, children }: { title: string; children: Child }) {
  return (
    <>
      {raw("<!DOCTYPE html>")}
      <html lang="en">
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
          <title>{title} · synthwaves.fm</title>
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

export function SetupPage({ email = "", alert }: { email?: string; alert?: string }) {
  return (
    <Layout title="Set up">
      <h1>Set up your library</h1>
      <p>Make the account you'll sign in with. The setup code is in the log of the site's first deploy.</p>
      {alert && <p role="alert">{alert}</p>}
      <form method="post" action="/setup">
        <input type="text" name="code" placeholder="Setup code" autocomplete="off" required autofocus />
        <input type="email" name="email_address" value={email} placeholder="Email address" required />
        <NewPassword />
        <button type="submit">Create account</button>
      </form>
    </Layout>
  );
}

export function NoSetupCodePage() {
  return (
    <Layout title="Set up">
      <h1>Set up your library</h1>
      <p>
        This site has no setup code yet. In its Cloudflare dashboard, under Settings, Variables and Secrets, add a
        secret called <code>SETUP_CODE</code>, with any words you like. Then open this page again.
      </p>
    </Layout>
  );
}

const NewPassword = () => (
  <>
    <input type="password" name="password" placeholder="Password" autocomplete="new-password" minlength={8} required />
    <input
      type="password"
      name="password_again"
      placeholder="Password again"
      autocomplete="new-password"
      minlength={8}
      required
    />
  </>
);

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
