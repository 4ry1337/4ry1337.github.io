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
  URL,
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
    for (let step = 0; step < 4; step++) {
      const t = step / 4;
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

// Each frame has its own radius, so a frame could be smaller than the one before.
test("the ink and the new page never shrink", () => {
  eachCase(({ origin, frames, seed }) => {
    const size = (curves) => curves.reduce((sum, [p]) => sum + Math.hypot(p[0] - origin.x, p[1] - origin.y), 0) / curves.length;
    for (const key of ["front", "inner"]) {
      for (let i = 1; i < frames.length; i++) {
        assert.ok(size(frames[i][key]) >= size(frames[i - 1][key]) - 1e-9, `seed ${seed}: the ${key} edge shrinks at frame ${i}`);
      }
    }
  });
});

// With a radius larger than necessary, the screen was covered at about 45% of the
// duration, and the rest of the duration showed no change.
test("the new page still grows at two-thirds of the duration", () => {
  eachCase(({ viewport, origin, frames, seed }) => {
    const polygon = outline(frames[(frames.length - 1) * (2 / 3)].inner);
    const uncovered = screenEdge(viewport).some((point) => !inside(point, polygon));
    assert.ok(uncovered, `${viewport.width}x${viewport.height} from ${origin.x},${origin.y}, seed ${seed}: the new page already covers the screen`);
  });
});

test("the ink covers the full screen before the new page does", () => {
  eachCase(({ viewport, origin, frames, seed }) => {
    // From the frame where the ink is complete, the old page must not show again.
    // The ink does not change after that frame, so one check is sufficient.
    const complete = frames.findIndex((frame) => frame.frontScale === 1);
    assert.ok(complete < frames.length - 1, `seed ${seed}: the ink is complete only in the last frame`);
    assertCovers(frames[complete].front, viewport, `${viewport.width}x${viewport.height} from ${origin.x},${origin.y}, seed ${seed}`);
    for (const frame of frames.slice(complete)) assert.deepEqual(frame.front, frames[complete].front);
  });
});

// Points on a grid over the screen, to measure how much of it a blob covers.
function screenGrid({ width, height }) {
  const points = [];
  for (let x = 0; x <= 20; x++) for (let y = 0; y <= 12; y++) points.push([(x / 20) * width, (y / 12) * height]);
  return points;
}

// The ink must stay a band between the two pages. A screen that shows only ink
// hides where the page change goes. With a gap of 0.35, the worst of 500 clicks
// showed 70.3% ink alone. The 75% limit is our choice.
test("the ink alone never covers more than 75% of the screen", () => {
  for (const testCase of CASES.filter(({ seed }) => seed <= 15)) {
    const { viewport, origin, frames, seed } = testCase;
    const grid = screenGrid(viewport);
    for (const [index, frame] of frames.entries()) {
      const front = outline(frame.front);
      const inner = outline(frame.inner);
      const inkOnly = grid.filter((point) => inside(point, front) && !inside(point, inner)).length / grid.length;
      assert.ok(inkOnly <= 0.75, `${viewport.width}x${viewport.height} from ${origin.x},${origin.y}, seed ${seed}, frame ${index}: ink alone covers ${(inkOnly * 100).toFixed(1)}%`);
    }
  }
});

// How ragged an edge part is: the mean size of the turn between neighbor offsets.
function raggedness(offsets) {
  let sum = 0;
  for (let i = 0; i < offsets.length; i++) {
    const previous = offsets.at(i - 1);
    const next = offsets[(i + 1) % offsets.length];
    sum += Math.abs(previous - 2 * offsets[i] + next);
  }
  return sum / offsets.length;
}

// Raggedness divided by depth, so that a deep edge does not count as ragged. The
// 10th and 90th percentiles ignore single extreme clicks. With one fixed detail
// for all clicks, the ratio was 1.85.
test("some clicks give a soft edge and others a ragged edge", () => {
  const values = Array.from({ length: 50 }, (_, i) => {
    const offsets = ink.randomEdge(seeded(i + 1));
    return raggedness(offsets) / Math.max(...offsets.map(Math.abs));
  }).sort((a, b) => a - b);
  const ratio = values[45] / values[5];
  assert.ok(ratio > 3, `the 90th percentile edge is only ${ratio.toFixed(2)} times as ragged as the 10th`);
});

test("one edge has calm parts and ragged parts", () => {
  const ratios = Array.from({ length: 50 }, (_, i) => {
    const offsets = ink.randomEdge(seeded(i + 1));
    const sixth = offsets.length / 6;
    const parts = Array.from({ length: 6 }, (_, part) => raggedness(offsets.slice(part * sixth, (part + 1) * sixth)));
    return Math.max(...parts) / Math.min(...parts);
  });
  ratios.sort((a, b) => a - b);
  const median = ratios[ratios.length / 2];
  assert.ok(median > 2, `in the median edge, the most ragged part is only ${median.toFixed(2)} times as ragged as the calmest`);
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

// GitHub Pages redirects /note to /note/. The ink must still start.
test("a link and the URL after a slash redirect count as the same page", () => {
  assert.ok(ink.samePage("https://4ry1337.github.io/note/", "https://4ry1337.github.io/note"));
  assert.ok(ink.samePage("https://4ry1337.github.io/", "https://4ry1337.github.io"));
  assert.ok(ink.samePage("https://4ry1337.github.io/cv/", "https://4ry1337.github.io/cv/"));
});

test("different pages do not count as the same page", () => {
  assert.ok(!ink.samePage("https://4ry1337.github.io/note/", "https://4ry1337.github.io/cv/"));
  assert.ok(!ink.samePage("https://4ry1337.github.io/note/", "https://example.com/note/"));
  assert.ok(!ink.samePage("https://4ry1337.github.io/note/?a=1", "https://4ry1337.github.io/note/"));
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
