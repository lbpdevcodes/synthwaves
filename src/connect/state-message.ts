import type { Device } from "./device";
import type { Turn } from "./turn";

// What each device hears after every change. The songs stay out of it: a device that doesn't know the
// queue by its id asks for it at /playback. The device whose turn it is stays listed
// while it is away.
export function stateFor({ turn, device, playback }: Turn, connected: Device[]): object {
  const away = device && !connected.some(({ id }) => id === device.id) ? [{ ...device, online: false }] : [];
  const devices = [...connected.map((one) => ({ ...one, online: true })), ...away].sort((one, other) =>
    one.name.localeCompare(other.name),
  );
  return { type: "state", turn, device_id: device?.id ?? null, devices, playback: playback && withoutSongs(playback) };
}

const withoutSongs = ({
  queue_id,
  index,
  position,
  playing,
  repeat,
  counted,
  volume,
}: NonNullable<Turn["playback"]>) => ({
  queue_id,
  index,
  position,
  playing,
  repeat,
  counted,
  volume,
});
