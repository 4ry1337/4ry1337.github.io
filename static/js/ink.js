// The ink page change. A click on a corner link sends a wave of ink across the
// screen from that link, and the new page follows the ink at a fixed distance, so
// the ink shows as a band between the two pages. The old page saves which link was
// clicked. The new page takes the position of that link and the size of the area
// to cover from the view-transition layer, and draws both edges by random midpoint
// displacement, so each edge has calm and ragged parts, changes while it spreads and
// is different on each click.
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
// The distance by which the new page follows the ink, as a part of the final radius.
// A distance, not a delay: with a delay and the slow-start easing, the ink covered
// the full screen before the new page showed. At 0.35 the ink alone covers at most
// about 70% of the screen in any frame (tests/ink.test.mjs).
const GAP = 0.35;
// The browser animates between the keyframes. path() interpolates only between
// paths with the same commands, so each edge has the same number of points.
const FRAME_COUNT = 24;
// The edge starts with a few points and splits each segment at its midpoint for
// each level, after Tyler Hobbs's watercolor method: 2 * 2^6 = 128 points. Few
// base points and few points in all give long waves along the edge.
const BASE_POINT_COUNT = 2;
const LEVEL_COUNT = 6;
// For each click: how much of the bump size each level keeps. Low gives a soft
// edge, high gives a ragged edge.
const DETAIL_RANGE = [0.4, 0.75];
// For each click: how far the edge goes in and out, as a part of the radius.
const DEPTH_RANGE = [0.25, 0.5];
// The covering radius comes from this many points on each curve segment. Between
// two samples, the curve can still be a little lower, so the radius gets a margin.
const CURVE_SAMPLES = 8;
const COVER_MARGIN = 1.02;

// The corner link the reader clicked, until the page changes.
let clicked = null;

document.addEventListener("click", (event) => {
  // A modifier key or another button opens the link elsewhere, so this page stays.
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const link = event.target.closest(".navigation_link");
  if (!link) return;
  // The link's view-transition name finds its group on the new page.
  clicked = { href: link.href, name: getComputedStyle(link).viewTransitionName };
});

// The URL check stops an old click from starting the ink on a later page change.
window.addEventListener("pageswap", (event) => {
  if (!event.viewTransition) return;
  if (clicked && event.activation && samePage(event.activation.entry.url, clicked.href)) {
    sessionStorage.setItem(STORAGE_KEY, clicked.name);
  } else {
    event.viewTransition.skipTransition();
  }
  clicked = null;
});

window.addEventListener("pagereveal", (event) => {
  const linkName = sessionStorage.getItem(STORAGE_KEY);
  sessionStorage.removeItem(STORAGE_KEY);
  if (!event.viewTransition) return;
  if (!linkName) {
    event.viewTransition.skipTransition();
    return;
  }

  const transition = event.viewTransition;
  // The type lets the CSS hide the new page until the ink animation starts.
  transition.types.add(TRANSITION_TYPE);
  transition.ready.then(
    () => {
      const layer = layerGeometry(linkName);
      // Without the link's group, the ink has no start point. A plain page change
      // is then better than ink from a wrong place.
      if (!layer) {
        transition.skipTransition();
        return;
      }
      const frames = inkFrames(layer.origin, layer.size, Math.random);
      animateInk(frames, layer.size, inkDuration(reachOf(layer.origin, layer.size)));
    },
    // The browser skipped the transition, for example after a slow load. The new
    // page then shows at once, which is correct.
    () => {},
  );
});

// The center of the clicked link and the size of the area to cover, both in the
// coordinates of the view-transition layer. The layer is the snapshot containing
// block: on mobile Chrome it includes the address bar, so it starts above the area
// that getBoundingClientRect measures from. Positions from the page were off by the
// address bar height there, and the layer strip behind the address bar was not
// covered. The browser sets each group's transform, width and height to its
// element's box in layer coordinates, so the group gives the link's position.
function layerGeometry(linkName) {
  const root = document.documentElement;
  const layer = getComputedStyle(root, "::view-transition");
  const group = getComputedStyle(root, `::view-transition-group(${CSS.escape(linkName)})`);
  const size = { width: parseFloat(layer.width), height: parseFloat(layer.height) };
  const linkWidth = parseFloat(group.width);
  const linkHeight = parseFloat(group.height);
  if (![size.width, size.height, linkWidth, linkHeight].every((value) => value > 0)) return null;
  const transform = group.transform === "none" ? new DOMMatrix() : new DOMMatrix(group.transform);
  const center = transform.transformPoint({ x: linkWidth / 2, y: linkHeight / 2 });
  return { origin: { x: center.x, y: center.y }, size };
}

// The same page, with or without a slash at the end of the path. GitHub Pages
// redirects /note to /note/, so the URL where a page change ends can differ from
// the link. A strict comparison then skipped the ink for each such link.
function samePage(first, second) {
  const key = (address) => {
    const url = new URL(address);
    return url.origin + url.pathname.replace(/\/+$/, "") + url.search;
  };
  return key(first) === key(second);
}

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
// screen pixels. The ink shape changes from a start shape to an end shape while
// it grows. The new page has the shape that the ink had GAP earlier. With an edge
// of its own, a finger of the ink could meet a dip of the new page, and the ink
// then covered most of the screen. frontScale is 1 from the frame where the ink
// has its full size.
function inkFrames(origin, viewport, random) {
  const edge = { start: randomEdge(random), end: randomEdge(random) };
  // Each shape gets the radius at which it covers the screen, times its growth. With
  // one radius for all shapes, a shape in the middle of the change could cover the
  // screen at half the duration, and the rest of the duration showed no change.
  const blobAt = (scale) => {
    const offsets = edgeAt(edge, scale);
    return blobCurves(origin, scale * coverRadius(origin, viewport, offsets), offsets);
  };

  return Array.from({ length: FRAME_COUNT + 1 }, (_, i) => {
    // One wave position moves both edges, so the new page stays GAP behind the ink.
    const wave = ease(i / FRAME_COUNT) * (1 + GAP);
    const frontScale = Math.min(1, wave);
    const innerScale = Math.max(0, wave - GAP);
    return { frontScale, front: blobAt(frontScale), inner: blobAt(innerScale) };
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

// The radial offset of each edge point, as a part of the radius. Each segment has
// its own spread, and its two halves get a smaller, slightly random spread. So
// one edge has calm parts and ragged parts. The detail and the depth are random
// for each click. The edge only moves points along their angle, so it never
// crosses itself.
function randomEdge(random) {
  const detail = between(random, DETAIL_RANGE);
  const depth = between(random, DEPTH_RANGE);
  let offsets = Array.from({ length: BASE_POINT_COUNT }, () => gaussian(random));
  let spreads = Array.from({ length: BASE_POINT_COUNT }, () => 0.3 + random() * 1.4);
  for (let level = 0; level < LEVEL_COUNT; level++) {
    const nextOffsets = [];
    const nextSpreads = [];
    offsets.forEach((offset, i) => {
      const following = offsets[(i + 1) % offsets.length];
      const spread = spreads[i] * detail;
      nextOffsets.push(offset, (offset + following) / 2 + gaussian(random) * spread);
      nextSpreads.push(spread * between(random, [0.6, 1.4]), spread * between(random, [0.6, 1.4]));
    });
    offsets = nextOffsets;
    spreads = nextSpreads;
  }
  const mean = offsets.reduce((sum, offset) => sum + offset, 0) / offsets.length;
  const largest = Math.max(...offsets.map((offset) => Math.abs(offset - mean)));
  return offsets.map((offset) => ((offset - mean) / largest) * depth);
}

// The edge between its start and end shapes. The cosine and sine weights keep the
// bumps as large in the middle as at the ends: plain averaging of two random
// edges makes the middle shapes smoother.
function edgeAt(edge, time) {
  const startWeight = Math.cos((time * Math.PI) / 2);
  const endWeight = Math.sin((time * Math.PI) / 2);
  return edge.start.map((start, i) => start * startWeight + edge.end[i] * endWeight);
}

// The smallest radius at which a shape covers the screen, from points sampled on
// the curve itself. A bound from the edge points alone was too large: it assumed
// that the curve dips to the lower point of each segment, so the screen was
// covered before the end. The shape grows from the link, so each curve point
// moves along its own angle, and its distance grows in proportion to the radius.
function coverRadius(origin, viewport, offsets) {
  const samples = blobCurves({ x: 0, y: 0 }, 1, offsets).flatMap((curve) =>
    Array.from({ length: CURVE_SAMPLES }, (_, step) => {
      const [x, y] = bezierPoint(curve, step / CURVE_SAMPLES);
      return { angle: normalAngle(Math.atan2(y, x)), distance: Math.hypot(x, y) };
    }),
  );
  const corners = [
    [0, 0],
    [viewport.width, 0],
    [viewport.width, viewport.height],
    [0, viewport.height],
  ].map(([x, y]) => ({
    angle: normalAngle(Math.atan2(y - origin.y, x - origin.x)),
    distance: Math.hypot(x - origin.x, y - origin.y),
  }));

  let radius = 0;
  samples.forEach((sample, i) => {
    radius = Math.max(radius, boundaryDistance(origin, viewport, sample.angle) / sample.distance);
    // A screen corner between two samples is the farthest boundary there.
    const next = samples[(i + 1) % samples.length];
    const span = normalAngle(next.angle - sample.angle);
    for (const corner of corners) {
      if (normalAngle(corner.angle - sample.angle) <= span) {
        radius = Math.max(radius, corner.distance / Math.min(sample.distance, next.distance));
      }
    }
  });
  return radius * COVER_MARGIN;
}

function normalAngle(angle) {
  const full = 2 * Math.PI;
  return ((angle % full) + full) % full;
}

function bezierPoint([p0, c1, c2, p3], t) {
  const u = 1 - t;
  return [0, 1].map((k) => u * u * u * p0[k] + 3 * u * u * t * c1[k] + 3 * u * t * t * c2[k] + t * t * t * p3[k]);
}

// The distance from a point on the screen to the screen boundary along an angle.
function boundaryDistance(origin, viewport, angle) {
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  const toX = dx > 0 ? (viewport.width - origin.x) / dx : dx < 0 ? -origin.x / dx : Infinity;
  const toY = dy > 0 ? (viewport.height - origin.y) / dy : dy < 0 ? -origin.y / dy : Infinity;
  return Math.min(toX, toY);
}

function between(random, [low, high]) {
  return low + random() * (high - low);
}

// A standard normal value from two uniform values (Box-Muller).
function gaussian(random) {
  return Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
}

// A closed Catmull-Rom curve through the edge points, as cubic Bezier segments.
function blobCurves(origin, radius, offsets) {
  const points = offsets.map((offset, i) => {
    const angle = (i / offsets.length) * 2 * Math.PI;
    const distance = radius * (1 + offset);
    return [origin.x + distance * Math.cos(angle), origin.y + distance * Math.sin(angle)];
  });
  const at = (i) => points[(i + points.length) % points.length];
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
