// The REST API's token endpoints, with the parity user's real credentials. Each server signs its own
// tokens, so a token is masked. native_token counts ten tries per email in three minutes on both
// servers, and each run sends the real email twice, so runs a minute apart stay under it.
import { readFileSync } from "node:fs";
import type { Credentials } from "./client.ts";
import type { ParityCase } from "./requests.ts";

const TOKEN: [RegExp, string][] = [[/"token":"[^"]+"/, '"token":"<token>"']];

export function restAuthCases(path = "tmp/parity/credentials.json"): ParityCase[] {
  const credentials = JSON.parse(readFileSync(path, "utf8")) as Credentials;
  const key = { client_id: credentials.clientId, secret_key: credentials.secretKey };
  const account = { email: credentials.email, subsonic_password: credentials.subsonicPassword };
  const token = (name: string, json: unknown, expect: "ok" | "error" = "ok"): ParityCase => ({
    name: `rest/auth/${name}`,
    path: `/api/v1/auth/${name.split(" ")[0]}`,
    method: "POST",
    auth: "none",
    json,
    masks: TOKEN,
    expect,
  });

  return [
    token("token from a key", key),
    token("token with a wrong secret", { ...key, secret_key: "wrong" }, "error"),
    token("token with an unknown key", { ...key, client_id: "bc_parity_unknown" }, "error"),
    token("token with nothing", {}, "error"),
    { ...token("token from a form", undefined), json: undefined, form: true, params: key },
    { ...token("token from the query string", undefined), json: undefined, params: key },
    token("native_token from the account", account),
    token("native_token with a wrong password", { ...account, subsonic_password: "wrong" }, "error"),
    token("native_token for an unknown email", { ...account, email: "parity-nobody@example.com" }, "error"),
    { ...token("native_token from the query string", undefined, "error"), json: undefined, params: account },
  ];
}
