// Rails' player scrobbles a track once it has played half its length or four minutes, whichever is first.
export function playedEnough(currentTime: number, duration: number): boolean {
  return duration > 0 && currentTime >= Math.min(duration * 0.5, 240);
}
