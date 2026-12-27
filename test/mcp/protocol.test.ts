import { env } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import gateway from "../../src/mcp/gateway.json";
import { resetLibrary } from "../support/library";
import { basicAuth, callTool, createMcpKey, MCP_KEY, postMcp, rpc } from "../support/mcp";
import { createListener } from "../support/subsonic";

let listener: number;

beforeEach(async () => {
  await resetLibrary();
  await env.DB.prepare("DELETE FROM rate_limits").run();
  listener = await createListener();
  await createMcpKey(listener);
});

describe("POST /mcp, signing in", () => {
  const unauthorized = { jsonrpc: "2.0", id: null, error: { code: -32001, message: "Invalid or missing API key" } };

  it("answers 401 with a Basic challenge without a key", async () => {
    const response = await postMcp('{"jsonrpc":"2.0","id":1,"method":"ping"}', null);

    expect([response.status, response.headers.get("www-authenticate"), await response.json()]).toEqual([
      401,
      'Basic realm="Synthwaves MCP"',
      unauthorized,
    ]);
  });

  it("answers 401 for a wrong secret, even after the right one passed", async () => {
    await rpc("ping");

    const response = await postMcp('{"jsonrpc":"2.0","id":1,"method":"ping"}', basicAuth(MCP_KEY.clientId, "wrong"));

    expect(response.status).toBe(401);
  });

  it("answers 401 for an expired key", async () => {
    await env.DB.prepare("UPDATE api_keys SET expires_at = '2020-01-01 00:00:00.000000'").run();

    expect((await rpc("ping")).status).toBe(401);
  });

  it("notes when and where the key was used", async () => {
    await exports.default.fetch("https://example.com/mcp", {
      method: "POST",
      headers: {
        authorization: basicAuth(MCP_KEY.clientId, MCP_KEY.secret),
        "cf-connecting-ip": "203.0.113.9",
      },
      body: '{"jsonrpc":"2.0","id":1,"method":"ping"}',
    });

    const key = await env.DB.prepare("SELECT last_used_at, last_used_ip FROM api_keys").first();
    expect(key).toMatchObject({ last_used_ip: "203.0.113.9" });
    expect(key!.last_used_at).not.toBeNull();
  });

  it("answers 429 past 60 requests a minute from one key", async () => {
    for (let n = 0; n < 60; n++) await rpc("ping");

    const { status, body } = await rpc("ping");

    expect([status, body]).toEqual([
      429,
      { jsonrpc: "2.0", id: null, error: { code: -32000, message: "Too many requests" } },
    ]);
  });
});

describe("POST /mcp, the protocol", () => {
  it("initializes with the version the client asked for, the server's name and instructions", async () => {
    const { body } = await rpc("initialize", {
      protocolVersion: "2025-03-26",
      capabilities: {},
      clientInfo: { name: "test", version: "1" },
    });

    expect(body).toEqual({ jsonrpc: "2.0", id: 1, result: { ...gateway.initialize, protocolVersion: "2025-03-26" } });
  });

  it("offers its newest version to a client asking for one it doesn't know", async () => {
    const { body } = await rpc("initialize", { protocolVersion: "1999-01-01", capabilities: {} });

    expect(body.result.protocolVersion).toBe("2025-11-25");
  });

  it("answers 2025-11-25 to a client asking for 2026-07-28, which initialize doesn't negotiate", async () => {
    const { body } = await rpc("initialize", { protocolVersion: "2026-07-28", capabilities: {} });

    expect(body.result.protocolVersion).toBe("2025-11-25");
  });

  it("lists the 28 tools with Rails' names, descriptions and schemas", async () => {
    const { body } = await rpc("tools/list");

    expect(body.result.tools).toEqual(gateway.tools);
  });

  it("answers ping, and lists no resources or prompts", async () => {
    expect((await rpc("ping")).body.result).toEqual({});
    expect((await rpc("resources/list")).body.result).toEqual({ resources: [] });
    expect((await rpc("prompts/list")).body.result).toEqual({ prompts: [] });
  });

  it("accepts a notification with 202 and no body", async () => {
    const response = await postMcp('{"jsonrpc":"2.0","method":"notifications/initialized"}');

    expect([response.status, await response.text()]).toEqual([202, ""]);
  });

  it("answers an unknown method, bad JSON and a wrong version as JSON-RPC errors", async () => {
    expect((await rpc("nope")).body.error).toEqual({ code: -32601, message: "Method not found", data: "nope" });
    expect(await (await postMcp("{nope")).json()).toEqual({
      jsonrpc: "2.0",
      error: { code: -32700, message: "Parse error", data: "Invalid JSON" },
    });
    expect(await (await postMcp('{"id":1,"method":"ping"}')).json()).toEqual({
      jsonrpc: "2.0",
      id: 1,
      error: { code: -32600, message: "Invalid Request", data: "JSON-RPC version must be 2.0" },
    });
  });

  it("answers an unknown tool as invalid params", async () => {
    const { body } = await rpc("tools/call", { name: "nope", arguments: {} });

    expect(body.error).toEqual({ code: -32602, message: "Invalid params", data: "Tool not found: nope" });
  });

  it("refuses arguments its schema doesn't allow, as a tool error", async () => {
    expect(await callTool("get_track", {})).toMatchObject({
      isError: true,
      text: "Missing required arguments: track_id",
    });
    expect(await callTool("get_track", { track_id: "x" })).toMatchObject({
      isError: true,
      text: "Invalid arguments: value at `/track_id` is not an integer",
    });
    expect(await callTool("match_tracks", { queries: [] })).toMatchObject({
      isError: true,
      text: "Invalid arguments: array size at `/queries` is less than: 1",
    });
  });

  it("answers GET with 405, allowing POST", async () => {
    const response = await exports.default.fetch("https://example.com/mcp");

    expect([response.status, response.headers.get("allow")]).toEqual([405, "POST"]);
  });
});
