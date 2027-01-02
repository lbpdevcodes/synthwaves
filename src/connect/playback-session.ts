import { DurableObject } from "cloudflare:workers";
import { Connections, deviceOn } from "./connections";
import { asDevice, type Device } from "./device";
import { readMessage, type Command, type Message } from "./messages";
import type { PlaybackReport } from "./playback-report";
import { stateFor } from "./state-message";
import { asOf, NOBODYS, playerFor, Refused, report, requeue, stopped, take, transfer, type Turn } from "./turn";

const KEY = "turn";

// What one listener plays, whichever device they play it on. There is one of these for each user, named
// by the user's id, so everything about it happens in one place and in order.
export class PlaybackSession extends DurableObject<Env> {
  private readonly connections = new Connections(this.ctx);

  // A device that connects. The routes have checked whose it is.
  override fetch(request: Request): Response {
    const device = asDevice(Object.fromEntries(new URL(request.url).searchParams))!;
    const webSocket = this.connections.add(device);
    this.tellAll();
    return new Response(null, { status: 101, webSocket });
  }

  override webSocketMessage(socket: WebSocket, text: string | ArrayBuffer): void {
    try {
      this.act(readMessage(text), deviceOn(socket));
    } catch (refusal) {
      if (!(refusal instanceof Refused)) throw refusal;
      socket.send(JSON.stringify({ type: "refused", reason: refusal.reason }));
      socket.send(JSON.stringify(this.state()));
    }
  }

  override webSocketClose(socket: WebSocket): void {
    const { id } = deviceOn(socket);
    const isPlayer = this.kept().device?.id === id && !this.connections.find(id);
    if (isPlayer) this.keep(stopped(this.asHeardOn(socket)));
    else this.tellAll();
  }

  override webSocketError(socket: WebSocket): void {
    this.webSocketClose(socket);
  }

  // Ends every connection. A device that is still signed in connects again.
  letGo(): void {
    this.connections.closeAll();
  }

  // A report that came by itself, with no connection. Answers whether it still counted.
  save(turn: number, playback: PlaybackReport): boolean {
    if (turn !== this.current().turn) return false;
    this.keep(report(this.current(), turn, playback, Date.now()));
    return true;
  }

  // Whose turn it is and what plays, where it is by now.
  current(): Turn {
    const { device } = this.kept();
    return this.asHeardOn(device ? this.connections.socketOf(device.id) : undefined);
  }

  private kept(): Turn {
    return this.ctx.storage.kv.get<Turn>(KEY) ?? NOBODYS;
  }

  private asHeardOn(socket: WebSocket | undefined): Turn {
    return asOf(this.kept(), Date.now(), socket && this.connections.lastPing(socket));
  }

  private act(message: Message, from: Device): void {
    if (message.type === "command") this.passOn(message.command, message.turn);
    else this.keep(this.after(message, from));
  }

  private passOn(command: Command, turn: number): void {
    const { id } = this.player(turn);
    this.connections.tell(id, { type: "command", command });
  }

  private player(turn: number): Device {
    const player = playerFor(this.current(), turn);
    if (!this.connections.find(player.id)) throw new Refused("gone");
    return player;
  }

  private after(message: Exclude<Message, { type: "command" }>, from: Device): Turn {
    const [current, now] = [this.current(), Date.now()];
    switch (message.type) {
      case "take":
        return take(current, from, message.playback, now);
      case "report":
        if (current.device?.id !== from.id) throw new Refused("stale");
        return report(current, message.turn, message.playback, now);
      case "transfer":
        return transfer(current, message.turn, this.connections.find(message.to));
      case "queue":
        this.player(message.turn);
        return requeue(current, message);
    }
  }

  private keep(turn: Turn): void {
    this.ctx.storage.kv.put(KEY, turn);
    this.tellAll();
  }

  private tellAll(): void {
    this.connections.tellAll(this.state());
  }

  private state(): object {
    return stateFor(this.current(), this.connections.devices());
  }
}
