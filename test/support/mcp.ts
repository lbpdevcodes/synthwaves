import { exports } from "cloudflare:workers";
import { createApiKey } from "./rest";

export const MCP_KEY = { clientId: "bc_0123456789abcdef0123456789abcdef", secret: "s3cret-key" };

const basic = (clientId: string, secret: string) => `Basic ${btoa(`${clientId}:${secret}`)}`;

// POST /mcp with a body, signed in with MCP_KEY unless told otherwise.
export const postMcp = (body: string, authorization: string | null = basic(MCP_KEY.clientId, MCP_KEY.secret)) =>
  exports.default.fetch("https://example.com/mcp", {
    method: "POST",
    headers: { "content-type": "application/json", ...(authorization ? { authorization } : {}) },
    body,
  });

export const basicAuth = basic;

// One JSON-RPC request's answer.
export async function rpc(method: string, params?: unknown, id: number | undefined = 1) {
  const response = await postMcp(
    JSON.stringify({ jsonrpc: "2.0", ...(id === undefined ? {} : { id }), method, params }),
  );
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- a test reads whatever JSON-RPC answered
  return { status: response.status, body: (response.status === 202 ? null : await response.json()) as any };
}

// A tools/call: the text it answered, read as JSON when it is, and whether it is an error.
export async function callTool(name: string, args: Record<string, unknown> = {}) {
  const { body } = await rpc("tools/call", { name, arguments: args });
  if (body.error) throw new Error(`tools/call ${name} answered a JSON-RPC error: ${JSON.stringify(body.error)}`);
  const text = body.result.content[0].text as string;
  let parsed: unknown = text;
  try {
    parsed = JSON.parse(text);
  } catch {
    // a message, not JSON
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- a test reads whatever the tool answered
  return { isError: body.result.isError === true, text, json: parsed as any };
}

export const createMcpKey = (userId: number, extra: { expiresAt?: string | null } = {}) =>
  createApiKey(userId, { ...MCP_KEY, ...extra });
