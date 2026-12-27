import type { ButtonHTMLAttributes, ReactNode } from "react";
import { useNavigate } from "react-router";
import { BackIcon, PlayIcon, ShuffleIcon } from "./icons";

// Every target is at least 64 px (size-16, h-16), at every width: the car's browser reports a mouse, so
// nothing may wait for a coarse pointer (SYN-119).
const FOCUS = "focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-interactive";
const PRESS = "transition-transform active:scale-95 motion-reduce:transition-none";

type Button = ButtonHTMLAttributes<HTMLButtonElement>;

export function RoundButton({ label, className = "", children, ...button }: Button & { label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      className={`grid size-16 shrink-0 place-items-center rounded-full active:bg-raised-strong disabled:text-faint disabled:opacity-60 ${FOCUS} ${PRESS} ${className}`}
      {...button}
    >
      {children}
    </button>
  );
}

// To a page outside the app, which the server draws.
export const QuietLink = ({ href, label, children }: { href: string; label: string; children: ReactNode }) => (
  <a
    href={href}
    aria-label={label}
    className={`grid size-16 shrink-0 place-items-center rounded-full bg-raised text-ink active:bg-raised-strong ${FOCUS} ${PRESS}`}
  >
    {children}
  </a>
);

function WideButton({ className, children, ...button }: Button) {
  return (
    <button
      type="button"
      className={`inline-flex h-16 max-w-full items-center justify-center gap-3 rounded-full px-7 text-xl font-semibold disabled:opacity-50 ${FOCUS} ${PRESS} ${className}`}
      {...button}
    >
      {children}
    </button>
  );
}

export const PlayButton = ({ children = "Play", ...button }: Button) => (
  <WideButton className="bg-primary text-on-primary" {...button}>
    <PlayIcon /> {children}
  </WideButton>
);

export const ShuffleButton = ({ children = "Shuffle", ...button }: Button) => (
  <WideButton className="bg-raised-strong text-ink" {...button}>
    <ShuffleIcon /> {children}
  </WideButton>
);

export const QuietButton = ({ children, ...button }: Button) => (
  <WideButton className="bg-raised text-ink" {...button}>
    {children}
  </WideButton>
);

// Back to where the visitor came from, or to the parent when the page was opened directly.
export function BackButton({ to, label = "Back" }: { to: string; label?: string }) {
  const navigate = useNavigate();
  const goBack = () => (window.history.state?.idx > 0 ? navigate(-1) : navigate(to));
  return (
    <RoundButton label={label} className="bg-raised" onClick={goBack}>
      <BackIcon />
    </RoundButton>
  );
}

// One choice of a few, all in sight. More than a line holds may wrap.
export function Choices<T extends string>({
  label,
  options,
  value,
  onChoose,
  wrap = false,
}: {
  label: string;
  options: { value: T; label: ReactNode }[];
  value: T;
  onChoose(value: T): void;
  wrap?: boolean;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className={`flex bg-raised ${wrap ? "flex-wrap rounded-4xl" : "rounded-full"}`}
    >
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          onClick={() => onChoose(option.value)}
          className={`h-16 min-w-16 rounded-full px-5 text-lg font-semibold whitespace-nowrap ${FOCUS} ${option.value === value ? "bg-ink text-canvas" : "text-muted"}`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
