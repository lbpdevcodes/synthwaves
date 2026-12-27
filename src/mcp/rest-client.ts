import type { Context } from "hono";
import { restV1 } from "../rest/app";
import type { SignedIn } from "../rest/authentication";
import { mintToken } from "../rest/tokens";
import { RecordNotFound, Refusal } from "./tool-errors";

// The REST API, called in-process as the signed-in user, for the tools that do what a REST action
// does. A 404 is RecordNotFound; a 422's messages are the tool's refusal.
export function restClient(c: Context<SignedIn>) {
  let token: Promise<string> | undefined;
  return async <Body>(method: string, path: string, body?: unknown): Promise<Body> => {
    token ??= mintToken(c.env, { user_id: c.get("user").id }).then((minted) => minted.token);
    const response = await restV1.request(
      path,
      {
        method,
        headers: { authorization: `Bearer ${await token}`, "content-type": "application/json" },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      },
      c.env,
    );
    if (response.status === 404) throw new RecordNotFound();
    const text = await response.text();
    const answer = (text === "" ? null : JSON.parse(text)) as { errors?: string[]; error?: string } | null;
    const refusal = answer?.errors?.join(", ") ?? answer?.error;
    if (response.status >= 400 && response.status < 500 && refusal !== undefined) throw new Refusal(refusal);
    if (!response.ok) throw new Error(`${method} ${path} answered ${response.status}`);
    return answer as Body;
  };
}
