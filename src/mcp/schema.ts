// The JSON Schema checks the mcp gem runs on a tool's arguments before the tool sees them, for the
// keywords the tools use: type, enum, minimum, maximum, minLength, minItems, maxItems, items,
// properties and required. Messages follow json_schemer's wording.
export interface Schema {
  type?: string;
  enum?: unknown[];
  minimum?: number;
  maximum?: number;
  minLength?: number;
  minItems?: number;
  maxItems?: number;
  items?: Schema;
  properties?: Record<string, Schema>;
  required?: string[];
}

// The gem's own check first: the required arguments that are missing.
export const missingArguments = (schema: Schema, args: Record<string, unknown>) =>
  (schema.required ?? []).filter((name) => args[name] === undefined);

// The first thing wrong with a value, or null.
export function invalidity(schema: Schema, value: unknown, at = ""): string | null {
  const where = at === "" ? "root" : `\`${at}\``;
  const typeError = wrongType(schema.type, value);
  if (typeError) return `value at ${where} is not ${typeError}`;
  if (schema.enum && !schema.enum.includes(value))
    return `value at ${where} is not one of: ${JSON.stringify(schema.enum)}`;
  if (typeof value === "number") {
    if (schema.minimum !== undefined && value < schema.minimum)
      return `number at ${where} is less than: ${schema.minimum}`;
    if (schema.maximum !== undefined && value > schema.maximum)
      return `number at ${where} is greater than: ${schema.maximum}`;
  }
  if (typeof value === "string" && schema.minLength !== undefined && [...value].length < schema.minLength) {
    return `string length at ${where} is less than: ${schema.minLength}`;
  }
  if (Array.isArray(value)) return arrayInvalidity(schema, value, at, where);
  if (isObject(value)) return objectInvalidity(schema, value, at, where);
  return null;
}

function arrayInvalidity(schema: Schema, value: unknown[], at: string, where: string): string | null {
  if (schema.minItems !== undefined && value.length < schema.minItems) {
    return `array size at ${where} is less than: ${schema.minItems}`;
  }
  if (schema.maxItems !== undefined && value.length > schema.maxItems) {
    return `array size at ${where} is greater than: ${schema.maxItems}`;
  }
  for (const [index, item] of value.entries()) {
    const error = schema.items && invalidity(schema.items, item, `${at}/${index}`);
    if (error) return error;
  }
  return null;
}

function objectInvalidity(schema: Schema, value: Record<string, unknown>, at: string, where: string) {
  const missing = (schema.required ?? []).filter((name) => value[name] === undefined);
  if (missing.length) return `object at ${where} is missing required properties: ${missing.join(", ")}`;
  for (const [name, property] of Object.entries(schema.properties ?? {})) {
    if (value[name] === undefined) continue;
    const error = invalidity(property, value[name], `${at}/${name}`);
    if (error) return error;
  }
  return null;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const TYPES: Record<string, [string, (value: unknown) => boolean]> = {
  string: ["a string", (value) => typeof value === "string"],
  integer: ["an integer", (value) => Number.isInteger(value)],
  number: ["a number", (value) => typeof value === "number"],
  boolean: ["a boolean", (value) => typeof value === "boolean"],
  array: ["an array", Array.isArray],
  object: ["an object", isObject],
};

function wrongType(type: string | undefined, value: unknown): string | null {
  const check = type === undefined ? undefined : TYPES[type];
  return check && !check[1](value) ? check[0] : null;
}
