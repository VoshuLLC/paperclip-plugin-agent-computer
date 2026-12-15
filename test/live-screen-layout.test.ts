import { test } from "node:test";
import assert from "node:assert/strict";
import { fitFrame, pointerInFrame } from "../src/ui/live-screen-layout.ts";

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

test("fitFrame returns nothing for an empty viewport or frame", () => {
  assert.deepEqual(fitFrame({ width: 0, height: 100 }, { width: 10, height: 10 }), { width: 0, height: 0 });
  assert.deepEqual(fitFrame({ width: 100, height: 100 }, { width: 0, height: 10 }), { width: 0, height: 0 });
});
