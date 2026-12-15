import { test } from "node:test";
import assert from "node:assert/strict";
import { ackAfterFrame, embeddedCanvasBox, fitFrame, fittedCanvas, fullscreenRootBox, integerFitFrame, paintDecision, pointerInFrame, preferredCaptureSize } from "../src/ui/live-screen-layout.ts";

test("pointer maps the canvas box onto frame pixels", () => {
  const frame = { width: 1280, height: 800 };
  const rect = { left: 100, top: 40, width: 640, height: 400 };
  assert.deepEqual(pointerInFrame(100, 40, rect, frame), { x: 0, y: 0 });
  assert.deepEqual(pointerInFrame(420, 240, rect, frame), { x: 640, y: 400 });
  assert.deepEqual(pointerInFrame(740, 440, rect, frame), { x: 1280, y: 800 });
});

test("pointer mapping stays aligned when the canvas is letterboxed to a new size", () => {
  const frame = { width: 1280, height: 800 };
  const fitted = fitFrame({ width: 1920, height: 1080 }, frame);
  const rect = { left: 0, top: 48, width: fitted.width, height: fitted.height };
  const mid = pointerInFrame(rect.width / 2, rect.top + rect.height / 2, rect, frame);
  assert.deepEqual(mid, { x: 640, y: 400 });
});

test("a zero canvas box does not invent a pointer", () => {
  assert.equal(pointerInFrame(10, 10, { left: 0, top: 0, width: 0, height: 10 }, { width: 100, height: 100 }), null);
});

test("fitFrame keeps aspect ratio and fits inside the viewport", () => {
  const wide = fitFrame({ width: 1920, height: 1080 }, { width: 1280, height: 800 });
  assert.equal(wide.height, 1080);
  assert.ok(wide.width <= 1920);
  assert.equal(wide.width / wide.height, 1280 / 800);

  const tall = fitFrame({ width: 800, height: 2000 }, { width: 1280, height: 800 });
  assert.equal(tall.width, 800);
  assert.ok(tall.height <= 2000);
  assert.equal(tall.width / tall.height, 1280 / 800);
});

test("fullscreen root is a definite viewport on the native path and the overlay path", () => {
  for (const fallback of [false, true]) {
    const box = fullscreenRootBox(fallback);
    assert.equal(box.position, "fixed");
    assert.equal(box.inset, 0);
    assert.equal(box.width, "100vw");
    assert.equal(box.height, "100vh");
  }
  assert.equal(fullscreenRootBox(true).zIndex, 2000);
  assert.equal(fullscreenRootBox(false).zIndex, undefined);
});

test("a zero or late stage does not collapse the canvas", () => {
  const frame = { width: 1280, height: 800 };
  assert.equal(fittedCanvas({ width: 0, height: 0 }, frame), null);
  assert.equal(fittedCanvas({ width: 1366, height: 0 }, frame), null);
  const late = fittedCanvas({ width: 1366, height: 700 }, frame);
  assert.ok(late);
  assert.ok(late.width > 0 && late.height > 0);
  assert.equal(late.width / late.height, 1280 / 800);
});

test("integerFitFrame keeps aspect ratio at a whole-number scale", () => {
  const frame = { width: 1280, height: 800 };
  const fit = integerFitFrame({ width: 2500, height: 1400 }, frame);
  assert.equal(fit.width / fit.height, 1.6);
  assert.equal(fit.width % frame.width, 0);
  assert.equal(fit.height % frame.height, 0);
  assert.ok(fit.width <= 2500 && fit.height <= 1400);
});

test("integerFitFrame downscales inside a smaller stage instead of overflowing", () => {
  const frame = { width: 1280, height: 800 };
  const stage = { width: 1366, height: 700 };
  const fit = integerFitFrame(stage, frame);
  assert.ok(fit.width <= stage.width);
  assert.ok(fit.height <= stage.height);
  assert.ok(fit.width < frame.width);
  assert.ok(Math.abs(fit.width / fit.height - 1.6) < 0.02);
  const painted = fittedCanvas(stage, frame, true);
  assert.deepEqual(painted, fit);
});

test("preferredCaptureSize grows toward the stage within caps", () => {
  const frame = { width: 1280, height: 800 };
  const size = preferredCaptureSize({ width: 2400, height: 1200 }, frame);
  assert.ok(size);
  assert.ok(size!.width >= frame.width);
  assert.equal(size!.width / size!.height, 1.6);
});

test("embedded canvas box stays positive and keeps aspect", () => {
  const frame = { width: 1280, height: 800 };
  const box = embeddedCanvasBox(frame, 1366);
  assert.equal(box.width, 1280);
  assert.equal(box.height, 800);
  const narrow = embeddedCanvasBox(frame, 640);
  assert.equal(narrow.width, 640);
  assert.equal(narrow.height, 400);
  assert.deepEqual(embeddedCanvasBox({ width: 0, height: 800 }, 640), { width: 0, height: 0 });
});

test("a frame is held until the canvas is visible, and only a hold skips the ack", () => {
  assert.equal(paintDecision({ stopped: false, current: true, hasCanvas: true, visible: true }), "paint");
  assert.equal(paintDecision({ stopped: false, current: true, hasCanvas: false, visible: true }), "hold");
  assert.equal(paintDecision({ stopped: false, current: true, hasCanvas: true, visible: false }), "hold");
  assert.equal(paintDecision({ stopped: true, current: true, hasCanvas: true, visible: true }), "drop");
  assert.equal(paintDecision({ stopped: false, current: false, hasCanvas: true, visible: true }), "drop");
  assert.equal(ackAfterFrame("painted"), true);
  assert.equal(ackAfterFrame("corrupt"), true);
  assert.equal(ackAfterFrame("dropped"), true);
  assert.equal(ackAfterFrame("held"), false);
});

test("fitFrame returns nothing for an empty viewport or frame", () => {
  assert.deepEqual(fitFrame({ width: 0, height: 100 }, { width: 10, height: 10 }), { width: 0, height: 0 });
  assert.deepEqual(fitFrame({ width: 100, height: 100 }, { width: 0, height: 10 }), { width: 0, height: 0 });
});
