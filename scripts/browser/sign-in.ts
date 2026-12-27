import type { Browser } from "./cdp.ts";

// The account the browser checks sign in with, from the environment, never from the command line.
export function credentials(): { email: string; password: string } {
  const { SYNTHWAVES_EMAIL: email, SYNTHWAVES_PASSWORD: password } = process.env;
  if (!email || !password) {
    console.error("Set SYNTHWAVES_EMAIL and SYNTHWAVES_PASSWORD.");
    process.exit(2);
  }
  return { email, password };
}

// Opens the app signed out, fills in the login page, and waits to be brought back.
export async function signIn(browser: Browser, origin: string): Promise<void> {
  const { email, password } = credentials();
  await browser.go(`${origin}/`);
  await browser.waitFor(`location.pathname === "/session/new" && document.querySelector("[name='email_address']")`);
  await browser.eval(
    `(() => { const f = document.querySelector("[name='email_address']"); f.value = ${JSON.stringify(email)}; document.querySelector("[name='password']").value = ${JSON.stringify(password)}; f.form.requestSubmit(); return true })()`,
  );
  await browser.waitFor(`location.pathname === "/" && document.querySelector("nav a[aria-current]")`);
}
