// Pure layout for the live screen. The canvas element box must match the drawn
// bitmap, so pointer events stay in frame pixels when the view is scaled.

export type Size = { width: number; height: number };
export type Rect = { left: number; top: number; width: number; height: number };

/** Map a pointer into frame pixels from the canvas element box. */
export function pointerInFrame(clientX: number, clientY: number, rect: Rect, frame: Size): { x: number; y: number } | null {
  if (!(rect.width > 0 && rect.height > 0 && frame.width > 0 && frame.height > 0)) return null;
  return {
    x: Math.round(((clientX - rect.left) / rect.width) * frame.width),
    y: Math.round(((clientY - rect.top) / rect.height) * frame.height),
  };
}

/** Largest size that fits the viewport and keeps the frame aspect ratio. */
export function fitFrame(viewport: Size, frame: Size): Size {
  if (!(viewport.width > 0 && viewport.height > 0 && frame.width > 0 && frame.height > 0)) {
    return { width: 0, height: 0 };
  }
  const scale = Math.min(viewport.width / frame.width, viewport.height / frame.height);
  return {
    width: Math.max(1, Math.floor(frame.width * scale)),
    height: Math.max(1, Math.floor(frame.height * scale)),
  };
}
