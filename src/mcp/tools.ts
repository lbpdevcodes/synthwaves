import type { Context } from "hono";
import type { SignedIn } from "../rest/authentication";
import { matchTrack } from "./match";
import { jsonResult, type Tool } from "./protocol";
import { readTools } from "./reads";
import { guarded } from "./tool-errors";
import { writeTools } from "./writes";

// The 28 tools, by name, for the signed-in user.
export function gatewayTools(c: Context<SignedIn>): Record<string, Tool> {
  const tools = {
    ...readTools(c),
    ...writeTools(c),
    match_tracks: async (args: Record<string, unknown>) => {
      const results = [];
      for (const query of args.queries as string[]) {
        const { track, confidence } = await matchTrack(c.env.DB, c.get("user").id, query);
        results.push({ query, matched: track !== null, track, confidence });
      }
      return jsonResult({ results });
    },
  };
  return Object.fromEntries(Object.entries(tools).map(([name, tool]) => [name, guarded(tool)]));
}
