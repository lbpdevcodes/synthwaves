// Names by the letter they start with, for jumping down an A to Z list.
export const ALPHABET = ["#", ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"];

// The first letter, without its accent. "#" stands for numbers, signs and other alphabets.
export function letterOf(name: string): string {
  const first = name.normalize("NFD").charAt(0).toUpperCase();
  return /[A-Z]/.test(first) ? first : "#";
}

export const startOfLetter = (names: string[], letter: string): number =>
  names.findIndex((name) => letterOf(name) === letter);

export const lettersIn = (names: string[]): Set<string> => new Set(names.map(letterOf));
