export function clock(seconds: number) {
  const s = Math.max(0, seconds || 0);
  return Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
}
