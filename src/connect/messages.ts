import {
  asQueue,
  asReport,
  isFraction,
  isPosition,
  isRepeat,
  wrongField,
  wrongQueueField,
  type PlaybackQueue,
  type PlaybackReport,
} from "./playback-report";
import { Refused } from "./turn";

// What one device asks the playing one to do. That device does it, and then reports how things are.
export interface Command {
  name: string;
  value?: unknown;
}

// What a device can say. All but "take" name the turn they are about.
export type Message =
  | { type: "take"; playback: PlaybackReport }
  | { type: "report"; turn: number; playback: PlaybackReport }
  | { type: "transfer"; turn: number; to: string }
  | { type: "command"; turn: number; command: Command }
  | { type: "queue"; turn: number; instead_of: string; restart: boolean; queue: PlaybackQueue };

type Fields = Record<string, unknown>;

const isNothing = (value: unknown) => value === undefined;
const isPlace = (value: unknown) => Number.isInteger(value) && (value as number) >= 0;

// Each command, with what its value has to be.
const COMMANDS = new Map<unknown, (value: unknown) => boolean>([
  ["pause", isNothing],
  ["resume", isNothing],
  ["next", isNothing],
  ["previous", isNothing],
  ["seek", isPosition],
  ["jump", isPlace],
  ["repeat", isRepeat],
  ["volume", isFraction],
]);

const isCommand = ({ name, value }: Fields) => COMMANDS.get(name)?.(value) ?? false;

const fields = (value: unknown): Fields => (value ?? {}) as Fields;

const RIGHT = new Map<unknown, (said: Fields) => boolean>([
  ["take", ({ playback }) => !wrongField(fields(playback))],
  ["report", ({ playback }) => !wrongField(fields(playback))],
  ["transfer", ({ to }) => typeof to === "string"],
  ["command", ({ command }) => isCommand(fields(command))],
  ["queue", ({ restart, queue }) => typeof restart === "boolean" && !wrongQueueField(fields(queue))],
]);

export function readMessage(text: string | ArrayBuffer): Message {
  const said = parsed(text);
  if (!RIGHT.get(said.type)?.(said)) throw new Refused("malformed");
  return onlyItsOwn(said as unknown as Message);
}

function parsed(text: string | ArrayBuffer): Fields {
  try {
    return fields(JSON.parse(String(text)));
  } catch {
    throw new Refused("malformed");
  }
}

// What is kept or passed on, without anything else that came with it.
function onlyItsOwn(said: Message): Message {
  switch (said.type) {
    case "take":
    case "report":
      return { ...said, playback: asReport(said.playback) };
    case "command":
      return { ...said, command: { name: said.command.name, value: said.command.value } };
    case "queue":
      return { ...said, queue: asQueue(said.queue) };
    case "transfer":
      return said;
  }
}
