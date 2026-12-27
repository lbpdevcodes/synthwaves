import gateway from "./gateway.json";
import { invalidity, missingArguments, type Schema } from "./schema";

// What a tool answers: its text, and whether that text is an error.
export interface ToolResult {
  content: { type: "text"; text: string }[];
  isError: boolean;
}

export type Tool = (args: Record<string, unknown>) => Promise<ToolResult>;

export const jsonResult = (payload: unknown): ToolResult => ({
  content: [{ type: "text", text: JSON.stringify(payload) }],
  isError: false,
});

export const errorResult = (message: string): ToolResult => ({
  content: [{ type: "text", text: message }],
  isError: true,
});

// The protocol versions the mcp gem's initialize agrees to; a client asking for another, 2026-07-28
// included (its lifecycle has no initialize), gets the newest of these.
const VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const NEWEST = "2025-11-25";

const SCHEMAS = new Map(gateway.tools.map((tool) => [tool.name, tool.inputSchema as unknown as Schema]));

interface Request {
  jsonrpc?: unknown;
  id?: string | number | null;
  method?: unknown;
  params?: Record<string, unknown>;
}

class RpcError extends Error {
  readonly code: number;
  readonly data: string | undefined;

  constructor(code: number, message: string, data?: string) {
    super(message);
    this.code = code;
    this.data = data;
  }
}

// MCP::Server#handle_json, stateless: one JSON-RPC message in, its answer out, or null for a
// notification.
export async function handleJson(text: string, tools: Record<string, Tool>): Promise<object | null> {
  let request: Request;
  try {
    request = JSON.parse(text) as Request;
  } catch {
    return { jsonrpc: "2.0", error: { code: -32700, message: "Parse error", data: "Invalid JSON" } };
  }
  const notification = !("id" in request);
  try {
    if (request.jsonrpc !== "2.0") throw new RpcError(-32600, "Invalid Request", "JSON-RPC version must be 2.0");
    const result = await answer(request, tools);
    return notification ? null : { jsonrpc: "2.0", id: request.id, result };
  } catch (error) {
    if (notification) return null;
    const failure = error instanceof RpcError ? error : new RpcError(-32603, "Internal error");
    const body = { code: failure.code, message: failure.message, ...(failure.data ? { data: failure.data } : {}) };
    return { jsonrpc: "2.0", id: request.id ?? null, error: body };
  }
}

async function answer({ method, params = {} }: Request, tools: Record<string, Tool>): Promise<unknown> {
  switch (method) {
    case "initialize": {
      const asked = params.protocolVersion;
      const protocolVersion = typeof asked === "string" && VERSIONS.includes(asked) ? asked : NEWEST;
      return { ...gateway.initialize, protocolVersion };
    }
    case "ping":
      return {};
    case "tools/list":
      return { tools: gateway.tools };
    case "resources/list":
      return { resources: [] };
    case "prompts/list":
      return { prompts: [] };
    case "tools/call":
      return callTool(params, tools);
    default:
      if (typeof method === "string" && method.startsWith("notifications/")) return {};
      throw new RpcError(-32601, "Method not found", String(method));
  }
}

async function callTool(params: Record<string, unknown>, tools: Record<string, Tool>): Promise<ToolResult> {
  const name = String(params.name);
  const tool = tools[name];
  const schema = SCHEMAS.get(name);
  if (!tool || !schema) throw new RpcError(-32602, "Invalid params", `Tool not found: ${name}`);
  const args = (params.arguments ?? {}) as Record<string, unknown>;
  const missing = missingArguments(schema, args);
  if (missing.length) return errorResult(`Missing required arguments: ${missing.join(", ")}`);
  const invalid = invalidity(schema, args);
  if (invalid) return errorResult(`Invalid arguments: ${invalid}`);
  return tool(args);
}
