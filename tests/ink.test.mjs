// Tests for the ink page change in static/js/ink.js. Run: node --test tests/
// The script is a classic browser script, so the test runs it in a VM context with
// stub browser objects and reads its function declarations from that context.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("../static/js/ink.js", import.meta.url), "utf8");
const ink = vm.createContext({
  document: { addEventListener() {} },
  window: { addEventListener() {} },
});
vm.runInContext(source, ink);

const VIEWPORTS = [
  { width: 375, height: 667 },
  { width: 1440, height: 900 },
];
const SEEDS = 50;

// Where the corner links sit: each corner, and the bottom center for the phone bar.
function originsFor({ width, height }) {
  return [
    { x: 30, y: 30 },
    { x: width - 30, y: 30 },
    { x: width - 30, y: height - 30 },
    { x: 30, y: height - 30 },
    { x: width / 2, y: height - 30 },
  ];
}

// A small seeded generator, so a failure shows the same shapes again.
function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// The outline of a blob: each Bezier segment sampled at small steps.
function outline(curves) {
  const points = [];
  for (const [p0, c1, c2, p3] of curves) {
    for (let step = 0; step < 16; step++) {
      const t = step / 16;
      const u = 1 - t;
      points.push([
        u * u * u * p0[0] + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t * t * t * p3[0],
        u * u * u * p0[1] + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t * t * t * p3[1],
      ]);
    }
  }
  return points;
}

function inside([x, y], polygon) {
  let result = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i];
    const [xj, yj] = polygon[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) result = !result;
  }
  return result;
}

// Points every 8 px on the screen edge. The blob is star-shaped around the link,
// but it can still dip in between two corners, so corners alone are not sufficient.
function screenEdge({ width, height }) {
  const points = [];
  for (let x = 0; x <= width; x += 8) points.push([x, 0], [x, height]);
  for (let y = 0; y <= height; y += 8) points.push([0, y], [width, y]);
  return points;
}

const CASES = VIEWPORTS.flatMap((viewport) =>
  originsFor(viewport).flatMap((origin) =>
    Array.from({ length: SEEDS }, (_, i) => {
      const seed = i + 1;
      return { viewport, origin, seed, frames: ink.inkFrames(origin, viewport, seeded(seed)) };
    }),
  ),
);

function eachCase(check) {
  for (const testCase of CASES) check(testCase);
}

function assertCovers(curves, viewport, message) {
  const polygon = outline(curves);
  for (const point of screenEdge(viewport)) {
    assert.ok(inside(point, polygon), `${message}: (${point}) is outside the blob`);
  }
}

test("the new page covers the full screen at the end", () => {
  eachCase(({ viewport, origin, frames, seed }) => {
    assertCovers(frames.at(-1).inner, viewport, `${viewport.width}x${viewport.height} from ${origin.x},${origin.y}, seed ${seed}`);
  });
});

test("the ink covers the full screen before the new page does", () => {
  eachCase(({ viewport, origin, frames, seed }) => {
    // From the frame where the ink is complete, the old page must not show again.
    const complete = frames.findIndex((frame) => frame.frontTime === 1);
    for (const frame of frames.slice(complete)) {
      assertCovers(frame.front, viewport, `${viewport.width}x${viewport.height} from ${origin.x},${origin.y}, seed ${seed}`);
    }
  });
});

test("the new page is hidden in the first frame", () => {
  eachCase(({ origin, frames }) => {
    for (const point of outline(frames[0].inner)) {
      assert.deepEqual(point.map(Math.round), [origin.x, origin.y].map(Math.round));
    }
  });
});

test("the edge is irregular at each moment", () => {
  eachCase(({ origin, frames, seed }) => {
    for (const frame of frames.slice(1, -1)) {
      for (const curves of [frame.front, frame.inner]) {
        const distances = curves.map(([p]) => Math.hypot(p[0] - origin.x, p[1] - origin.y));
        if (Math.min(...distances) === 0) continue;
        const ratio = Math.max(...distances) / Math.min(...distances);
        assert.ok(ratio > 1.15, `seed ${seed}: the edge is almost a circle (ratio ${ratio.toFixed(3)})`);
      }
    }
  });
});

test("the edge changes shape while it spreads, not only its size", () => {
  const viewport = VIEWPORTS[1];
  const origin = originsFor(viewport)[0];
  const frames = ink.inkFrames(origin, viewport, seeded(1));
  const shape = (curves) => {
    const distances = curves.map(([p]) => Math.hypot(p[0] - origin.x, p[1] - origin.y));
    const mean = distances.reduce((a, b) => a + b) / distances.length;
    return distances.map((d) => d / mean);
  };
  const early = shape(frames[4].front);
  const late = shape(frames[12].front);
  const change = Math.max(...early.map((value, i) => Math.abs(value - late[i])));
  assert.ok(change > 0.05, `the normalized shape changed only by ${change.toFixed(3)}`);
});

test("each click gives a different edge", () => {
  const viewport = VIEWPORTS[1];
  const origin = originsFor(viewport)[0];
  const first = ink.inkFrames(origin, viewport, seeded(1));
  const second = ink.inkFrames(origin, viewport, seeded(2));
  assert.notDeepEqual(first[10].front, second[10].front);
});

test("a longer reach takes longer, but less than in proportion", () => {
  assert.equal(ink.inkDuration(724), 550);
  const phone = ink.inkDuration(724);
  const desktop = ink.inkDuration(1657);
  assert.ok(desktop > phone, `desktop ${desktop} ms is not longer than phone ${phone} ms`);
  assert.ok(desktop / phone < 1657 / 724, `the duration grows as fast as the distance`);
});

test("the ink starts slowly and ends at the full size", () => {
  assert.equal(ink.ease(0), 0);
  assert.equal(ink.ease(1), 1);
  assert.ok(ink.ease(0.1) < 0.1, `ease(0.1) is ${ink.ease(0.1)}, so the start is not slow`);
  for (let i = 1; i <= 100; i++) {
    assert.ok(ink.ease(i / 100) >= ink.ease((i - 1) / 100), `the ink shrinks at ${i}%`);
  }
});

test("each keyframe edge has the same number of segments, so path() can interpolate", () => {
  eachCase(({ frames }) => {
    const counts = new Set(frames.flatMap((frame) => [frame.front.length, frame.inner.length]));
    assert.equal(counts.size, 1);
  });
});
