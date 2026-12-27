import { useState } from "react";

// A choice the browser remembers, such as how a list is sorted.
export function usePreference<T extends string>(name: string, options: readonly T[]): [T, (value: T) => void] {
  const key = `synthwaves.${name}`;
  const [value, setValue] = useState(
    () => options.find((option) => option === localStorage.getItem(key)) ?? options[0]!,
  );
  const choose = (next: T) => {
    localStorage.setItem(key, next);
    setValue(next);
  };
  return [value, choose];
}
