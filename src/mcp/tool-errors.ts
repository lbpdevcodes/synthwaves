import { errorResult, type Tool, type ToolResult } from "./protocol";

// ActiveRecord::RecordNotFound, which every tool answers as "Record not found".
export class RecordNotFound extends Error {}

// ActiveRecord::RecordInvalid, and the services' own refusals: the message is the answer.
export class Refusal extends Error {}

// AgentGateway::Tool.call: a tool's expected failures become error results; anything else is a
// JSON-RPC internal error.
export const guarded =
  (tool: (args: Record<string, unknown>) => Promise<ToolResult>): Tool =>
  async (args) => {
    try {
      return await tool(args);
    } catch (error) {
      if (error instanceof RecordNotFound) return errorResult("Record not found");
      if (error instanceof Refusal) return errorResult(error.message);
      throw error;
    }
  };

// The bulk ceiling: an agent can't reliably emit thousands of ids in one call.
export const MAX_BULK_IDS = 500;

export const bulkLimitError = (...lists: (unknown[] | undefined)[]) =>
  lists.some((list) => list && list.length > MAX_BULK_IDS)
    ? errorResult(
        `Send at most ${MAX_BULK_IDS} ids per call. Split the list and call again — appends and removals are cumulative, so several small calls edit a large playlist safely.`,
      )
    : null;
