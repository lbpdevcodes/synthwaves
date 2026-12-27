import type { ReactNode } from "react";

const coverUrl = (id: number) => `/web/covers/${id}`;

// A picture, or a quiet ground where there is none. The size comes from the class.
export function Cover({
  id,
  className = "",
  children,
}: {
  id: number | null;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <span className={`relative block shrink-0 overflow-hidden bg-raised ${className}`}>
      {id != null && (
        <img
          src={coverUrl(id)}
          alt=""
          loading="lazy"
          decoding="async"
          draggable={false}
          className="size-full object-cover"
        />
      )}
      {children}
    </span>
  );
}

// A list's covers: four in a square, or the first alone when there are fewer.
export function Mosaic({ ids, className = "" }: { ids: number[]; className?: string }) {
  if (ids.length < 4) return <Cover id={ids[0] ?? null} className={className} />;
  return (
    <span className={`grid shrink-0 grid-cols-2 grid-rows-2 overflow-hidden bg-raised ${className}`}>
      {ids.map((id) => (
        <Cover key={id} id={id} />
      ))}
    </span>
  );
}
