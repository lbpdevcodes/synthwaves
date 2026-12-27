// What stops a script for a reason worth telling its user as it is: a refused upload, a missing tool, a
// file that isn't a video. Anything else thrown is a bug or Ctrl-C, and nothing catches it to go on.
export class ScriptError extends Error {}

// The server's refusal, with the HTTP status it answered.
export class Refusal extends ScriptError {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}
