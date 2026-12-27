import { raw } from "hono/html";
import type { Child } from "hono/jsx";

// The pages outside the React app: plain HTML forms, with no script.
export function Layout({ title, children }: { title: string; children: Child }) {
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
          input, button { font: inherit; padding: 0.6rem; min-height: 3rem; box-sizing: border-box; }
          section { display: grid; gap: 1rem; border-top: 1px solid; padding-top: 1rem; }
          h1, h2, p, dl { margin: 0; }
          dl { display: grid; grid-template-columns: auto 1fr; gap: 0.5rem 1rem; }
          dd { margin: 0; }
          code { overflow-wrap: anywhere; }
          summary { cursor: pointer; }
          .key { grid-template-columns: 1fr auto; align-items: center; }
          .news { border: 2px solid; padding: 1rem; display: grid; gap: 1rem; }
          [role="alert"] { font-weight: bold; }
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

// A password typed twice, called what the form calls it.
export const NewPassword = ({ label = "Password" }: { label?: string }) => (
  <>
    {[
      ["password", label],
      ["password_again", `${label} again`],
    ].map(([name, placeholder]) => (
      <input
        type="password"
        name={name}
        aria-label={placeholder}
        placeholder={placeholder}
        autocomplete="new-password"
        minlength={8}
        required
      />
    ))}
  </>
);
