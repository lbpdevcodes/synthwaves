export interface Printer {
  write(text: string): unknown;
}

// Prints "\rLABEL:  NN%" each time the percentage moves, and a newline at 100%.
export class Meter {
  readonly #label: string;
  readonly #total: number;
  readonly #out: Printer;
  #shown = -1;

  constructor(label: string, total: number, out: Printer) {
    this.#label = label;
    this.#total = Math.max(total, 1);
    this.#out = out;
  }

  update(done: number) {
    const percent = Math.min(Math.floor((done * 100) / this.#total), 100);
    if (percent === this.#shown) return;
    this.#shown = percent;
    this.#out.write(`\r${this.#label}: ${String(percent).padStart(3)}%${percent === 100 ? "\n" : ""}`);
  }

  finish() {
    this.update(this.#total);
  }
}
