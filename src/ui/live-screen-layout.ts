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
export function fittedCanvas(stage: Size, frame: Size, fullscreen = false): Size | null {
  if (!(stage.width > 0 && stage.height > 0)) return null;
  const fitted = fullscreen ? integerFitFrame(stage, frame) : fitFrame(stage, frame);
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

/**
 * Like fitFrame, but snaps to a whole-number scale when the stage is large enough.
 * A scale below 1 must still fit inside the stage. Forcing 1× there makes the
 * canvas bigger than the screen, and the flex layout then squashes it.
 */
export function integerFitFrame(viewport: Size, frame: Size): Size {
  if (!(viewport.width > 0 && viewport.height > 0 && frame.width > 0 && frame.height > 0)) {
    return { width: 0, height: 0 };
  }
  const scale = Math.min(viewport.width / frame.width, viewport.height / frame.height);
  if (scale < 1) return fitFrame(viewport, frame);
  const whole = Math.floor(scale);
  return {
    width: frame.width * whole,
    height: frame.height * whole,
  };
}

/**
 * CSS box for the embedded (not fullscreen) canvas.
 * `height: auto` with only `maxWidth` collapses to 0 after a frame sets the
 * bitmap attributes. A positive frame always gets a positive aspect-fit box.
 */
export function embeddedCanvasBox(frame: Size, maxWidth: number): Size {
  if (!(frame.width > 0 && frame.height > 0)) return { width: 0, height: 0 };
  const cap = maxWidth > 0 ? maxWidth : frame.width;
  const width = Math.max(1, Math.min(frame.width, Math.floor(cap)));
  const height = Math.max(1, Math.round(frame.height * (width / frame.width)));
  return { width, height };
}

export type PaintDecision = "paint" | "hold" | "drop";

/** Paint only the current frame when a canvas is on screen. Hold when it is not. */
export function paintDecision(opts: { stopped: boolean; current: boolean; hasCanvas: boolean; visible: boolean }): PaintDecision {
  if (opts.stopped || !opts.current) return "drop";
  if (!opts.hasCanvas || !opts.visible) return "hold";
  return "paint";
}

/** Ack a painted, corrupt, or superseded frame. A held frame is painted later, then acked. */
export function ackAfterFrame(result: "painted" | "held" | "corrupt" | "dropped"): boolean {
  return result !== "held";
}

/** Browser viewport that matches stage aspect, capped for the agent-computer container. */
export function preferredCaptureSize(stage: Size, frame: Size, max = { width: 1920, height: 1080 }): Size | null {
  const fitted = fitFrame(stage, frame);
  if (!(fitted.width > 0 && fitted.height > 0)) return null;
  const scale = Math.min(1, max.width / fitted.width, max.height / fitted.height);
  return {
    width: Math.max(frame.width, Math.floor(fitted.width * scale)),
    height: Math.max(frame.height, Math.floor(fitted.height * scale)),
  };
}
