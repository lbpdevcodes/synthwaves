// One player: a browser's tab, or an app. It makes its own id, and its name is what the listener sees.
export interface Device {
  id: string;
  name: string;
}

const LONGEST = 80;

const named = (text: string | undefined) => (text && text.length <= LONGEST ? text : null);

// The device that asks to connect, or null when it doesn't say who it is.
export function asDevice(query: Record<string, string | undefined>): Device | null {
  const id = named(query.device);
  const name = named(query.name?.trim());
  return id && name ? { id, name } : null;
}
