// The ink page change. A click on a corner link sends a wave of ink across the
// screen from that link, and the new page follows close behind the ink, so the ink
// shows as a band between the two pages. The old page saves the link center. The
// new page draws both edges from random noise, so each edge is irregular, changes
// while it spreads and is different on each click.
// Other page changes, such as a note card or the back button, get no animation.
// It runs only where the browser has cross-document view transitions, and the CSS
// turns them on only for readers who allow motion. Tests: tests/ink.test.mjs.

const STORAGE_KEY = "ink";
const TRANSITION_TYPE = "ink";

// The duration grows with the distance from the link to the farthest screen corner,
// but slower than the distance, as Material and IBM Motion advise: a larger screen
// takes longer, and its ink moves a little faster. A 375 by 667 phone with the link
// in a corner has a reach of 724 px and takes 550 ms. The square root is our choice,
// because no source gives a formula.
const REFERENCE_REACH = 724;
const REFERENCE_DURATION_MS = 550;
// Material's standard curve for a shape that grows on screen: a slow start, so the
// ink does not jump across the screen in the first frames.
const EASING = [0.4, 0, 0.2, 1];
// The part of the duration by which the new page starts after the ink.
const LAG = 0.3;
// The browser animates between the keyframes. path() interpolates only between
// paths with the same commands, so each edge has the same number of points.
const FRAME_COUNT = 24;
const POINT_COUNT = 48;
// How far the edge goes in and out, as a part of the radius.
const ROUGHNESS = 0.35;
// The waves around the edge: low ones give the blob shape, high ones the rough edge.
const HARMONICS = [2, 3, 4, 5, 6, 7, 9, 11];
// The curves between the points can dip a little inside them.
const COVER_MARGIN = 1.04;

// The corner link the reader clicked, until the page changes.
let clicked = null;

document.addEventListener("click", (event) => {
  // A modifier key or another button opens the link elsewhere, so this page stays.
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const link = event.target.closest(".navigation_link");
  if (!link) return;
  const box = link.getBoundingClientRect();
  clicked = { href: link.href, x: box.left + box.width / 2, y: box.top + box.height / 2 };
});

// The URL check stops an old click from starting the ink on a later page change.
window.addEventListener("pageswap", (event) => {
  if (!event.viewTransition) return;
  if (clicked && event.activation?.entry.url === clicked.href) {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ x: clicked.x, y: clicked.y }));
  } else {
    event.viewTransition.skipTransition();
  }
  clicked = null;
});

window.addEventListener("pagereveal", (event) => {
  const saved = sessionStorage.getItem(STORAGE_KEY);
  sessionStorage.removeItem(STORAGE_KEY);
  if (!event.viewTransition) return;
  if (!saved) {
    event.viewTransition.skipTransition();
    return;
  }

  const origin = JSON.parse(saved);
  const viewport = { width: innerWidth, height: innerHeight };
  const frames = inkFrames(origin, viewport, Math.random);
  const duration = inkDuration(reachOf(origin, viewport));
  // The type lets the CSS hide the new page until the ink animation starts.
  event.viewTransition.types.add(TRANSITION_TYPE);
  event.viewTransition.ready.then(
    () => animateInk(frames, viewport, duration),
    // The browser skipped the transition, for example after a slow load. The new
    // page then shows at once, which is correct.
    () => {},
  );
});

function animateInk(frames, viewport, duration) {
  // The easing is in the frames, so the timing between them is linear.
  const timing = { duration, fill: "both" };
  const screen = `M0 0H${viewport.width}V${viewport.height}H0Z`;
  const root = document.documentElement;
  // The old page is the screen minus the ink.
  root.animate(
    { clipPath: frames.map((frame) => `path(evenodd, "${screen}${pathData(frame.front)}")`) },
    { ...timing, pseudoElement: "::view-transition-old(root)" },
  );
  root.animate(
    { clipPath: frames.map((frame) => `path("${pathData(frame.inner)}")`) },
    { ...timing, pseudoElement: "::view-transition-new(root)" },
  );
}

// The ink front and the new page edge for each keyframe, as Bezier segments in
// screen pixels. frontTime is 1 from the frame where the ink covers the screen.
function inkFrames(origin, viewport, random) {
  const reach = reachOf(origin, viewport);
  const front = randomEdge(random);
  const inner = randomEdge(random);
  const frontRadius = coverRadius(reach, front);
  const innerRadius = coverRadius(reach, inner);

  return Array.from({ length: FRAME_COUNT + 1 }, (_, i) => {
    const progress = i / FRAME_COUNT;
    const frontTime = Math.min(1, progress / (1 - LAG));
    const innerTime = Math.max(0, (progress - LAG) / (1 - LAG));
    return {
      frontTime,
      front: blobCurves(origin, frontRadius * ease(frontTime), front, frontTime),
      inner: blobCurves(origin, innerRadius * ease(innerTime), inner, innerTime),
    };
  });
}

// The distance from the link to the farthest screen corner.
function reachOf(origin, viewport) {
  return Math.hypot(
    Math.max(origin.x, viewport.width - origin.x),
    Math.max(origin.y, viewport.height - origin.y),
  );
}

function inkDuration(reach) {
  return REFERENCE_DURATION_MS * Math.sqrt(reach / REFERENCE_REACH);
}

// The EASING cubic Bezier as a function of time, like CSS cubic-bezier(). The
// curve gives time and progress for each parameter t. Bisection finds the t for
// a time, because the time part of the curve only grows.
function ease(time) {
  // Exact at the ends: the new page is fully hidden at 0 and fully shown at 1.
  if (time <= 0) return 0;
  if (time >= 1) return 1;
  const [x1, y1, x2, y2] = EASING;
  const bezier = (t, a, b) => 3 * (1 - t) ** 2 * t * a + 3 * (1 - t) * t ** 2 * b + t ** 3;
  let low = 0;
  let high = 1;
  for (let i = 0; i < 30; i++) {
    const middle = (low + high) / 2;
    if (bezier(middle, x1, x2) < time) low = middle;
    else high = middle;
  }
  return bezier((low + high) / 2, y1, y2);
}

// Each wave has a random size, start angle and drift. The drift turns the wave
// while the ink spreads, so the shape changes and does not only grow.
function randomEdge(random) {
  return HARMONICS.map((harmonic) => ({
    harmonic,
    amplitude: (0.5 + random()) / harmonic,
    phase: random() * 2 * Math.PI,
    drift: (random() - 0.5) * 4,
  }));
}

// The edge offset at an angle, from -1 to 1.
function edgeOffset(edge, angle, time) {
  let sum = 0;
  let total = 0;
  for (const { harmonic, amplitude, phase, drift } of edge) {
    sum += amplitude * Math.sin(harmonic * angle + phase + drift * time);
    total += amplitude;
  }
  return sum / total;
}

// The final radius at which the deepest dip of the edge reaches the far corner.
function coverRadius(reach, edge) {
  let deepest = 1;
  for (let i = 0; i < 360; i++) {
    deepest = Math.min(deepest, edgeOffset(edge, (i / 360) * 2 * Math.PI, 1));
  }
  return (reach * COVER_MARGIN) / (1 + ROUGHNESS * deepest);
}

// A closed Catmull-Rom curve through the edge points, as cubic Bezier segments.
function blobCurves(origin, radius, edge, time) {
  const points = Array.from({ length: POINT_COUNT }, (_, i) => {
    const angle = (i / POINT_COUNT) * 2 * Math.PI;
    const distance = radius * (1 + ROUGHNESS * edgeOffset(edge, angle, time));
    return [origin.x + distance * Math.cos(angle), origin.y + distance * Math.sin(angle)];
  });
  const at = (i) => points[(i + POINT_COUNT) % POINT_COUNT];
  return points.map((_, i) => {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    return [
      p1,
      [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6],
      [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6],
      p2,
    ];
  });
}

function pathData(curves) {
  const format = ([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`;
  const segments = curves.map(([, c1, c2, end]) => `C${format(c1)} ${format(c2)} ${format(end)}`);
  return `M${format(curves[0][0])}${segments.join("")}Z`;
}
