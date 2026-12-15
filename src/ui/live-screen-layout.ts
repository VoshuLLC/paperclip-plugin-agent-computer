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

/**
 * Box for the fullscreen root. Native fullscreen's user-agent rule is
 * position:fixed covering the viewport. An inline position:relative overrides
 * that, percentage height does not resolve, and the canvas flex child
 * collapses to 0. Both the native path and the overlay path use a definite
 * viewport so the stream element keeps a painted box.
 */
export function fullscreenRootBox(fallback: boolean): {
  position: "fixed";
  inset: 0;
  width: "100vw";
  height: "100vh";
  zIndex: number | undefined;
} {
  return {
    position: "fixed",
    inset: 0,
    width: "100vw",
    height: "100vh",
    zIndex: fallback ? 2000 : undefined,
  };
}

/** Canvas CSS size while fullscreen. A zero or late stage must not collapse the bitmap. */
export function fittedCanvas(stage: Size, frame: Size): Size | null {
  if (!(stage.width > 0 && stage.height > 0)) return null;
  const fitted = fitFrame(stage, frame);
  if (!(fitted.width > 0 && fitted.height > 0)) return null;
  return fitted;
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
