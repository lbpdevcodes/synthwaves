import type { UseQueryResult } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { QuietButton } from "./buttons";

export function PageTitle({ children, beside }: { children: ReactNode; beside?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 pt-6 pb-5">
      <h1 className="font-display text-5xl font-semibold text-ink">{children}</h1>
      <div className="flex flex-wrap gap-3">{beside}</div>
    </header>
  );
}

export function Shelf({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="pt-8 pb-4 font-display text-3xl font-semibold text-ink">{title}</h2>
      {children}
    </section>
  );
}

export const Note = ({ children }: { children: ReactNode }) => <p className="py-8 text-xl text-muted">{children}</p>;

// What a page shows once its data is here, with the wait and the failure said the same way everywhere.
export function Loaded<T>({
  query,
  what,
  children,
}: {
  query: UseQueryResult<T>;
  what: string;
  children(data: T): ReactNode;
}) {
  if (query.data !== undefined) return children(query.data);
  if (query.isPending) return <Note>Loading {what}…</Note>;
  return (
    <div className="flex flex-col items-start gap-4 py-8" role="alert">
      <p className="text-xl text-ink">Couldn't load {what}. Check the connection, then try again.</p>
      <QuietButton onClick={() => void query.refetch()}>Try again</QuietButton>
    </div>
  );
}
