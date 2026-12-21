export interface Wallpaper {
  uri: string;
  x: number;
  y: number;
  zoom: number;
  opacity: number;
}
export const clamp = (n: number, min = 0, max = 1) => Math.max(min, Math.min(max, n));
export function wallpaper(uri: string): Wallpaper {
  return { uri, x: 0.5, y: 0.5, zoom: 1, opacity: 0.3 };
}
export function readWallpaper(raw: string): Wallpaper | undefined {
  if (raw.startsWith('data:image/')) return wallpaper(raw);
  try {
    const w = JSON.parse(raw);
    if (
      typeof w?.uri !== 'string' ||
      !w.uri.startsWith('data:image/') ||
      ![w.x, w.y, w.opacity, w.zoom].every(Number.isFinite)
    )
      return;
    return { uri: w.uri, x: clamp(w.x), y: clamp(w.y), zoom: clamp(w.zoom, 1, 3), opacity: clamp(w.opacity) };
  } catch {
    return;
  }
}
export function frame(w: Wallpaper, width: number, height: number, ratio: number) {
  const imageWidth = Math.max(width, height * ratio) * w.zoom;
  const imageHeight = imageWidth / ratio;
  return {
    width: imageWidth,
    height: imageHeight,
    left: (width - imageWidth) * w.x,
    top: (height - imageHeight) * w.y,
  };
}
export function drag(w: Wallpaper, box: { width: number; height: number }, ratio: number, dx: number, dy: number) {
  const size = frame(w, box.width, box.height, ratio);
  const x = size.width - box.width,
    y = size.height - box.height;
  return { ...w, x: x > 0.5 ? clamp(w.x - dx / x) : w.x, y: y > 0.5 ? clamp(w.y - dy / y) : w.y };
}
