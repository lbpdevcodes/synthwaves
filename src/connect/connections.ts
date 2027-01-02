import type { Device } from "./device";

export const deviceOn = (socket: WebSocket) => socket.deserializeAttachment() as Device;

// The devices connected now. The sockets live in the Durable Object's state, so they outlast its sleep.
export class Connections {
  private readonly ctx: DurableObjectState;

  constructor(ctx: DurableObjectState) {
    this.ctx = ctx;
    // Answered without waking the object, so that a device can say it is still there for next to nothing.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  // Answers the device's end of a new connection, in place of any it had.
  add(device: Device): WebSocket {
    const { 0: theirs, 1: ours } = new WebSocketPair();
    for (const old of this.sockets(device.id)) old.close(1000, "Connected anew");
    this.ctx.acceptWebSocket(ours, [device.id]);
    ours.serializeAttachment(device);
    return theirs;
  }

  devices(): Device[] {
    return this.sockets().map(deviceOn);
  }

  find(id: string): Device | undefined {
    return this.sockets(id).map(deviceOn)[0];
  }

  // When the device on this connection last said it was there, in milliseconds, or 0 if it never did.
  lastPing(socket: WebSocket): number {
    return this.ctx.getWebSocketAutoResponseTimestamp(socket)?.getTime() ?? 0;
  }

  socketOf(id: string): WebSocket | undefined {
    return this.sockets(id)[0];
  }

  tell(id: string, message: object): void {
    for (const socket of this.sockets(id)) socket.send(JSON.stringify(message));
  }

  tellAll(message: object): void {
    const text = JSON.stringify(message);
    for (const socket of this.sockets()) socket.send(text);
  }

  closeAll(): void {
    for (const socket of this.sockets()) socket.close(1000, "Sign in again");
  }

  // One that is closing is still listed for a moment.
  private sockets(id?: string): WebSocket[] {
    return this.ctx.getWebSockets(id).filter(({ readyState }) => readyState === WebSocket.OPEN);
  }
}
