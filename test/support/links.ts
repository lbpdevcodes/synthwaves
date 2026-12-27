// What a signed link to a file says: what it is for, the file's key, and the seconds it has left.
export function readLink(url: string) {
  const { origin, pathname } = new URL(url);
  const text = pathname.replace("/files/", "").split("--")[0]!;
  const { until, ...link } = JSON.parse(atob(text.replace(/-/g, "+").replace(/_/g, "/"))) as Record<string, unknown>;
  return { origin, ...link, lasts: Math.ceil((until as number) - Date.now() / 1000) } as Record<string, unknown>;
}
