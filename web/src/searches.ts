import { useState } from "react";

// The searches made before, offered as buttons: typing in a car is the slow part.
const KEY = "synthwaves.searches";
const KEPT = 8;

export function remember(searches: string[], search: string): string[] {
  const latest = search.trim();
  if (!latest) return searches;
  return [latest, ...searches.filter((past) => past.toLowerCase() !== latest.toLowerCase())].slice(0, KEPT);
}

function load(): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(saved) ? saved.filter((search) => typeof search === "string") : [];
  } catch {
    return [];
  }
}

export function useRecentSearches() {
  const [searches, setSearches] = useState(load);
  const save = (search: string) => {
    const next = remember(searches, search);
    localStorage.setItem(KEY, JSON.stringify(next));
    setSearches(next);
  };
  return { searches, save };
}
