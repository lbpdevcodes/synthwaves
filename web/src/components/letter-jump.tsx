import { useRef } from "react";
import { ALPHABET, lettersIn, startOfLetter } from "../letters";
import { CloseIcon } from "./icons";
import { RoundButton } from "./buttons";

// A button in the gutter beside a long A to Z list, which opens every letter at a size to hit from the
// driver's seat. A strip of letters down the edge would leave each a few pixels tall.
export function LetterJump({ names, onJump }: { names: string[]; onJump(index: number): void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const present = lettersIn(names);
  const jump = (letter: string) => {
    dialog.current!.close();
    onJump(startOfLetter(names, letter));
  };

  return (
    <>
      <button
        type="button"
        aria-label="Jump to a letter"
        onClick={() => dialog.current!.showModal()}
        className="fixed top-1/2 right-2 z-10 grid h-40 w-16 -translate-y-[calc(50%+var(--player)/2)] place-items-center rounded-full bg-raised-strong py-4 font-display text-2xl font-semibold text-ink active:bg-line-strong focus-visible:outline-3 focus-visible:outline-interactive"
      >
        <span>A</span>
        <span aria-hidden="true" className="h-10 w-1 rounded-full bg-current opacity-40" />
        <span>Z</span>
      </button>
      <dialog
        ref={dialog}
        aria-label="Jump to a letter"
        onClick={(event) => event.target === dialog.current && dialog.current.close()}
        className="m-auto w-[min(44rem,100vw-1.5rem)] max-w-none rounded-3xl bg-surface p-3 text-ink backdrop:bg-scrim/70"
      >
        <div className="grid grid-cols-5 gap-1.5 sm:grid-cols-7">
          {ALPHABET.map((letter) => (
            <button
              key={letter}
              type="button"
              disabled={!present.has(letter)}
              onClick={() => jump(letter)}
              className="h-16 rounded-xl bg-raised font-display text-3xl font-semibold active:bg-raised-strong focus-visible:outline-3 focus-visible:outline-interactive disabled:opacity-30"
            >
              {letter}
            </button>
          ))}
          <RoundButton label="Close" className="justify-self-center" onClick={() => dialog.current!.close()}>
            <CloseIcon />
          </RoundButton>
        </div>
      </dialog>
    </>
  );
}
