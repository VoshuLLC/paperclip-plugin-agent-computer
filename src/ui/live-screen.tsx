// The agent's browser as a live stream, with full mouse and keyboard while a person holds it.
// Ported from OpenBot's app/src/components/computer/live-screen.tsx (MIT, CopilotKit), which
// follows Chrome DevTools' InputModel.ts for the event translation. Differences: the socket goes
// through the plugin's gateway with a short-lived ticket, and it is used for watching as well.
import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { ackAfterFrame, embeddedCanvasBox, fittedCanvas, fullscreenRootBox, paintDecision, pointerInFrame, preferredCaptureSize } from "./live-screen-layout";

/** CDP's modifier bits: Alt 1, Control 2, Shift 8. Command is sent as Control (the computer is Linux). */
function modifierBits(e: { altKey: boolean; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }): number {
  return (e.altKey ? 1 : 0) | (e.ctrlKey || e.metaKey ? 2 : 0) | (e.shiftKey ? 8 : 0);
}

function remoteKey(e: KeyboardEvent) {
  return e.key === "Meta"
    ? { key: "Control", code: e.code === "MetaRight" ? "ControlRight" : "ControlLeft", windowsVirtualKeyCode: 17 }
    : { key: e.key, code: e.code, windowsVirtualKeyCode: e.keyCode };
}

/** The V of Cmd/Ctrl+V on any layout. */
function keyOf(e: KeyboardEvent): string {
  const written = e.key.toLowerCase();
  if (written.length !== 1 || written.charCodeAt(0) < 0x80) return written;
  return /^(?:Key|Digit)([A-Z0-9])$/.exec(e.code)?.[1]?.toLowerCase() ?? written;
}
const isPaste = (e: KeyboardEvent) => (e.ctrlKey || e.metaKey) && keyOf(e) === "v";

/** A keystroke aimed at a field on this page (the address bar, the password box), not the agent's browser. */
function isLocalField(t: EventTarget | null): boolean {
  return t instanceof HTMLElement && (t.isContentEditable || t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT");
}

const BACKOFF = [500, 1000, 2000, 4000, 8000, 15000];

type Props = {
  /** A fresh ticketed path for the stream, e.g. /_computer/stream?agent=…&exp=…&sig=… */
  ticket: () => Promise<string>;
  /** Whether this person holds the browser. Input is sent only then. */
  driving: boolean;
  onProblem: (problem: string | null) => void;
  /** Optional: raise the screencast viewport while someone is in fullscreen (restored on exit). */
  resizeCapture?: (size: { width: number; height: number } | null) => Promise<void>;
};

const DEFAULT_CAPTURE = { width: 1280, height: 800 };

export function LiveScreen({ ticket, driving, onProblem, resizeCapture }: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const socketRef = useRef<WebSocket | null>(null);
  const localKeyUps = useRef(new Set<string>());
  const frameSize = useRef<{ width: number; height: number } | null>(null);
  const latestId = useRef(0);
  const heldJpeg = useRef<string | null>(null);
  const pendingAck = useRef(false);
  const replayHeldRef = useRef<(() => void) | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const barRef = useRef<HTMLDivElement | null>(null);
  const [connected, setConnected] = useState(false);
  const [frame, setFrame] = useState({ width: 1280, height: 800 });
  const [full, setFull] = useState(false);
  const [fallback, setFallback] = useState(false);
  const [stage, setStage] = useState({ width: 0, height: 0 });

  useEffect(() => {
    let stopped = false;
    let attempts = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const ack = (socket: WebSocket) => {
      if (socket.readyState === WebSocket.OPEN) socket.send('{"type":"ack"}');
    };
    const paintJpeg = async (data: string, id: number): Promise<"painted" | "held" | "corrupt" | "dropped"> => {
      let bitmap: ImageBitmap | null = null;
      try {
        const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
        bitmap = await createImageBitmap(new Blob([bytes], { type: "image/jpeg" }));
        const canvas = canvasRef.current;
        const decision = paintDecision({
          stopped,
          current: id === latestId.current,
          hasCanvas: !!canvas,
          visible: document.visibilityState === "visible",
        });
        if (decision === "drop") {
          bitmap.close();
          return "dropped";
        }
        if (decision === "hold" || !canvas) {
          bitmap.close();
          heldJpeg.current = data;
          return "held";
        }
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        setFrame((prev) => (prev.width === bitmap.width && prev.height === bitmap.height ? prev : { width: bitmap.width, height: bitmap.height }));
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          bitmap.close();
          heldJpeg.current = data;
          return "held";
        }
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(bitmap, 0, 0);
        bitmap.close();
        heldJpeg.current = data;
        return "painted";
      } catch {
        bitmap?.close();
        return "corrupt";
      }
    };
    const finish = (socket: WebSocket, result: "painted" | "held" | "corrupt" | "dropped") => {
      pendingAck.current = result === "held";
      if (ackAfterFrame(result)) ack(socket);
    };

    const connect = async () => {
      if (stopped) return;
      let path: string;
      try { path = await ticket(); } catch (e) { onProblem(String((e as Error)?.message ?? e)); return retry(); }
      if (stopped) return;
      // A full address (the gateway on its own domain) or a path on this one.
      const socket = new WebSocket(/^https?:\/\//.test(path) ? path.replace(/^http/, "ws") : `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}${path}`);
      socketRef.current = socket;
      socket.onopen = () => { if (socketRef.current === socket) { setConnected(true); onProblem(null); } };
      socket.onmessage = (event) => {
        let m: { type?: string; data?: string; width?: number; height?: number; error?: string } | null = null;
        try { m = JSON.parse(String(event.data)); } catch { return; }
        if (!m || typeof m !== "object" || typeof m.type !== "string") return;
        if (m.type === "error") {
          // Input sent a moment before control arrived, or after it left: not worth showing.
          // "Target page … closed": input that raced a tab change; the stream follows the new tab within a second.
          if (!/take control|has control|hand it back|has been closed|still starting|no longer live/i.test(m.error ?? "")) onProblem(m.error ?? "Couldn't show the screen.");
          return;
        }
        if (m.type !== "frame" || typeof m.data !== "string" || m.data.length > 20_000_000) return;
        const width = m.width ?? 1280, height = m.height ?? 800;
        if (!(width > 0 && height > 0 && width <= 8192 && height <= 8192)) return;
        attempts = 0;
        frameSize.current = { width, height };
        // Ack only after a successful paint. A held frame is painted when the canvas is back, then acked.
        const id = ++latestId.current;
        void paintJpeg(m.data, id).then((result) => finish(socket, result));
      };
      socket.onclose = () => {
        if (socketRef.current !== socket) return;
        socketRef.current = null;
        setConnected(false);
        retry();
      };
      socket.onerror = () => socket.close();
    };
    const retry = () => {
      if (stopped) return;
      const delay = BACKOFF[Math.min(attempts++, BACKOFF.length - 1)];
      if (attempts > 3) onProblem("Reconnecting to the live screen…");
      timer = setTimeout(() => void connect(), delay);
    };

    const replayHeld = () => {
      const data = heldJpeg.current;
      const socket = socketRef.current;
      if (!data || !socket || !pendingAck.current || document.visibilityState !== "visible" || !canvasRef.current) return;
      void paintJpeg(data, latestId.current).then((result) => finish(socket, result));
    };
    replayHeldRef.current = replayHeld;
    document.addEventListener("visibilitychange", replayHeld);
    void connect();
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", replayHeld);
      replayHeldRef.current = null;
      const s = socketRef.current;
      socketRef.current = null;
      s?.close();
    };
  }, [ticket, onProblem]);

  const send = useCallback((message: Record<string, unknown>) => {
    const s = socketRef.current;
    if (driving && s?.readyState === WebSocket.OPEN) s.send(JSON.stringify(message));
  }, [driving]);

  // Mouse moves and wheel steps arrive far faster than the screen can show them over a slow link;
  // send at most one of each per animation frame, the wheel summed, so input never queues up.
  const pendingMove = useRef<Record<string, unknown> | null>(null);
  const pendingWheel = useRef<{ x: number; y: number; deltaX: number; deltaY: number; modifiers: number } | null>(null);
  const scheduled = useRef(false);
  const flushSoon = useCallback(() => {
    if (scheduled.current) return;
    scheduled.current = true;
    requestAnimationFrame(() => {
      scheduled.current = false;
      if (pendingMove.current) { send(pendingMove.current); pendingMove.current = null; }
      if (pendingWheel.current) { send({ type: "wheel", ...pendingWheel.current }); pendingWheel.current = null; }
    });
  }, [send]);

  const at = useCallback((e: { clientX: number; clientY: number }) => {
    const canvas = canvasRef.current, size = frameSize.current;
    if (!canvas || !size) return null;
    return pointerInFrame(e.clientX, e.clientY, canvas.getBoundingClientRect(), size);
  }, []);

  const onMouse = useCallback((kind: "pressed" | "released" | "moved") => (e: React.MouseEvent<HTMLCanvasElement>) => {
    const p = at(e);
    if (!p) return;
    const message = {
      type: "mouse", event: kind, ...p,
      button: e.button === 2 ? "right" : e.button === 1 ? "middle" : "left",
      // The browser's own click count, so double clicks arrive as double clicks.
      clickCount: kind === "moved" ? 0 : Math.max(1, e.detail),
      modifiers: modifierBits(e),
    };
    if (kind === "moved") { pendingMove.current = message; flushSoon(); return; }
    // A press or release goes now, after any move still waiting, so it lands where the pointer is.
    if (pendingMove.current) { send(pendingMove.current); pendingMove.current = null; }
    send(message);
  }, [at, send, flushSoon]);

  // Keys on window (a canvas cannot hold focus), in the capture phase so Paperclip's own shortcuts don't also fire.
  useEffect(() => {
    if (!driving || !connected) return;
    const down = (e: KeyboardEvent) => {
      if (e.key === "Escape") return;
      if (isPaste(e) || isLocalField(e.target)) { localKeyUps.current.add(e.code); return; }
      e.preventDefault();
      e.stopPropagation();
      send({ type: "key", event: "down", ...remoteKey(e), ...(e.key.length === 1 ? { text: e.key } : {}), modifiers: modifierBits(e) });
    };
    const up = (e: KeyboardEvent) => {
      if (e.key === "Escape") return;
      if (localKeyUps.current.delete(e.code) || isPaste(e)) return;
      e.preventDefault();
      send({ type: "key", event: "up", ...remoteKey(e), modifiers: modifierBits(e) });
    };
    const paste = (e: ClipboardEvent) => {
      if (isLocalField(e.target)) return;
      const text = e.clipboardData?.getData("text");
      if (!text) return;
      e.preventDefault();
      send({ type: "text", text });
    };
    window.addEventListener("keydown", down, true);
    window.addEventListener("keyup", up);
    window.addEventListener("paste", paste);
    return () => {
      window.removeEventListener("keydown", down, true);
      window.removeEventListener("keyup", up);
      window.removeEventListener("paste", paste);
      localKeyUps.current.clear();
    };
  }, [driving, connected, send]);

  // The wheel from a non-passive listener, so it scrolls the agent's page and not this one.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!driving || !connected || !canvas) return;
    const wheel = (e: WheelEvent) => {
      const p = at(e);
      if (!p) return;
      e.preventDefault();
      const w = pendingWheel.current;
      pendingWheel.current = { ...p, deltaX: (w?.deltaX ?? 0) + e.deltaX, deltaY: (w?.deltaY ?? 0) + e.deltaY, modifiers: modifierBits(e) };
      flushSoon();
    };
    canvas.addEventListener("wheel", wheel, { passive: false });
    return () => canvas.removeEventListener("wheel", wheel);
  }, [driving, connected, at, flushSoon]);

  const leave = useCallback(() => {
    setFallback(false);
    setFull(false);
    void resizeCapture?.(null).catch(() => undefined);
  }, [resizeCapture]);

  const enter = useCallback(async () => {
    const root = rootRef.current;
    if (!root) return;
    if (root.requestFullscreen) {
      try {
        await root.requestFullscreen();
        setFallback(false);
        return;
      } catch { /* overlay below */ }
    }
    setFallback(true);
    setFull(true);
  }, []);

  const exit = useCallback(async () => {
    const root = rootRef.current;
    if (root && document.fullscreenElement === root) {
      try { await document.exitFullscreen(); } catch { /* still close the overlay */ }
    }
    leave();
  }, [leave]);

  useEffect(() => {
    const sync = () => {
      const on = document.fullscreenElement === rootRef.current;
      setFull(on || fallback);
      if (on) setFallback(false);
    };
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, [fallback]);

  useEffect(() => {
    if (!fallback) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      leave();
    };
    window.addEventListener("keydown", onEsc, true);
    return () => window.removeEventListener("keydown", onEsc, true);
  }, [fallback, leave]);

  useEffect(() => {
    const root = rootRef.current;
    if (!full || !root) return;
    const measure = () => {
      const box = root.getBoundingClientRect();
      const bar = barRef.current?.getBoundingClientRect().height ?? 0;
      const width = box.width > 0 ? box.width : window.innerWidth;
      const height = (box.height > 0 ? box.height : window.innerHeight) - bar;
      setStage({ width: Math.max(0, width), height: Math.max(0, height) });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    return () => observer.disconnect();
  }, [full]);

  useEffect(() => {
    if (!full || !resizeCapture || !(stage.width > 0 && stage.height > 0)) return;
    const size = preferredCaptureSize(stage, frame) ?? DEFAULT_CAPTURE;
    void resizeCapture(size).catch(() => undefined);
  }, [full, stage.width, stage.height, frame.width, frame.height, resizeCapture]);

  // Same chrome as the buttons in index.tsx. This plugin has no token file.
  const chrome: CSSProperties = {
    padding: "7px 14px",
    borderRadius: 6,
    border: "1px solid rgba(127,127,127,.35)",
    background: "transparent",
    color: "inherit",
    font: "inherit",
    cursor: "pointer",
    whiteSpace: "nowrap",
  };
  const primary: CSSProperties = { background: "#2f6fed", borderColor: "#2f6fed", color: "#fff" };
  const stageForFit = stage.width > 0 && stage.height > 0
    ? stage
    : full
      ? { width: window.innerWidth, height: Math.max(0, window.innerHeight - 48) }
      : stage;
  const fitted = full ? fittedCanvas(stageForFit, frame, true) : null;

  return (
    <div
      ref={rootRef}
      className={full ? "bg-background text-foreground" : undefined}
      style={full
        ? {
            ...fullscreenRootBox(fallback),
            display: "flex",
            flexDirection: "column",
            boxSizing: "border-box",
          }
        : { position: "relative", width: "100%", minHeight: 360 }}
    >
      <div
        ref={barRef}
        style={full
          ? { display: "flex", justifyContent: "flex-end", gap: 8, padding: 8 }
          : { display: "flex", justifyContent: "flex-end", gap: 8, position: "absolute", top: 8, right: 8, zIndex: 2 }}
      >
        {full ? (
          <button type="button" style={{ ...chrome, ...primary }} onClick={() => void exit()}>Exit full screen</button>
        ) : (
          <button type="button" style={chrome} aria-label="Full screen" onClick={() => void enter()}>Full screen</button>
        )}
      </div>
      <div style={full ? { flex: 1, minHeight: 0, width: "100%", display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden" } : { width: "100%", minHeight: 360 }}>
        <canvas
          ref={(node) => {
            canvasRef.current = node;
            if (node) replayHeldRef.current?.();
          }}
          style={fitted
            ? { display: "block", width: fitted.width, height: fitted.height, maxWidth: "100%", maxHeight: "100%", flexShrink: 0, objectFit: "contain", imageRendering: "auto", background: "#fff", cursor: driving ? "default" : "not-allowed" }
            : (() => {
                const box = embeddedCanvasBox(frame, frame.width);
                return { display: "block", width: "100%", maxWidth: box.width || frame.width, aspectRatio: `${frame.width} / ${frame.height}`, height: "auto", minHeight: 360, flexShrink: 0, objectFit: "contain" as const, margin: "0 auto", background: "#fff", cursor: driving ? "default" : "not-allowed" };
              })()}
          {...(driving ? { onMouseDown: onMouse("pressed"), onMouseUp: onMouse("released"), onMouseMove: onMouse("moved"), onContextMenu: (e: React.MouseEvent) => e.preventDefault() } : {})}
          aria-label={driving ? "The agent's computer. You have control: click and type here." : "The agent's computer, live"}
        />
      </div>
    </div>
  );
}
