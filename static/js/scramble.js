// The name on the home page appears from random characters, after Justin Windle's
// text scramble: each letter shows random characters until its own end time, and
// then its real value. The letters end mostly from left to right, in reading order.
// It plays only on the first visit to Home in a browser session, and not after the
// ink page change, which is already the motion for that page change. With reduced
// motion, the name shows at once.
// The heading keeps the real name for screen readers. A copy that screen readers
// ignore shows the random characters on top of it, as one string: text split into
// one element for each letter fails in most screen readers. Iosevka is monospace,
// so the copy has the width of the name at each moment. Tests: tests/scramble.test.mjs.

const SEEN_KEY = "scramble-seen";
const INK_TYPE = "ink";
// The random characters change about 30 times a second, as in the libraries. On each
// frame of a 120 Hz screen they would only flicker.
const CHANGE_INTERVAL_MS = 33;
// The first letter ends after FIRST_END_MS, the last near FIRST_END_MS + SPREAD_MS,
// and each letter ends up to JITTER_MS later, so all end within 900 ms. GSAP's
// example takes 50 ms for each letter, Windle's up to 1.3 s.
const FIRST_END_MS = 250;
const SPREAD_MS = 450;
const JITTER_MS = 200;
// The name is in capitals, so the random characters are capitals, digits and
// symbols that Iosevka has.
const CHARACTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#%&*+=<>/\\";

window.addEventListener("pagereveal", (event) => {
  const heading = document.querySelector("[data-scramble]");
  if (!heading) return;
  // Each visit to Home in the session counts, also one that does not play.
  const seen = sessionStorage.getItem(SEEN_KEY);
  sessionStorage.setItem(SEEN_KEY, "1");
  if (seen) return;
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  // static/js/ink.js adds its type in its own pagereveal listener, which runs first.
  if (event.viewTransition?.types.has(INK_TYPE)) return;
  play(heading, scramblePlan(heading.textContent, Math.random));
});

function play(heading, plan) {
  const copy = document.createElement("span");
  copy.className = "hero_scramble";
  copy.setAttribute("aria-hidden", "true");
  heading.append(copy);
  heading.classList.add("is-scrambling");

  let start = null;
  const draw = (time) => {
    start ??= time;
    const elapsed = time - start;
    if (elapsed >= plan.duration) {
      copy.remove();
      heading.classList.remove("is-scrambling");
      return;
    }
    copy.textContent = scrambleFrame(plan, elapsed);
    requestAnimationFrame(draw);
  };
  copy.textContent = scrambleFrame(plan, 0);
  requestAnimationFrame(draw);
}

// For each letter: when it shows its real value, a random seed for its characters,
// and the characters that it can show: all but its real value. The CSS shows the
// name in capitals, so the capital form counts as the real value. A space stays a
// space, so the two words keep their shape.
function scramblePlan(text, random) {
  const letters = [...text].map((character, i, all) => {
    if (/\s/.test(character)) return { character, end: 0 };
    const position = all.length > 1 ? i / (all.length - 1) : 0;
    return {
      character,
      end: FIRST_END_MS + position * SPREAD_MS + random() * JITTER_MS,
      seed: Math.floor(random() * 2 ** 32),
      choices: CHARACTERS.replace(character.toUpperCase(), ""),
    };
  });
  return { letters, duration: Math.max(...letters.map((letter) => letter.end)) };
}

// The text at a time. The character of a letter depends only on its seed and the
// number of whole change intervals, so a frame is the same for the same time.
function scrambleFrame(plan, time) {
  const tick = Math.floor(time / CHANGE_INTERVAL_MS);
  return plan.letters
    .map(({ character, end, seed, choices }) =>
      time >= end ? character : choices[mix(seed + tick * 0x9e3779b9) % choices.length],
    )
    .join("");
}

// An integer hash, so that the characters of consecutive intervals look random.
function mix(value) {
  let x = value >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d);
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b);
  return (x ^ (x >>> 16)) >>> 0;
}
