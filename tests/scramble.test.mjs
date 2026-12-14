// Tests for the name scramble in static/js/scramble.js. Run: node --test 'tests/*.test.mjs'
// The script is a classic browser script, so the test runs it in a VM context with
// stub browser objects and reads its function declarations from that context.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("../static/js/scramble.js", import.meta.url), "utf8");
const scramble = vm.createContext({ window: { addEventListener() {} } });
vm.runInContext(source, scramble);

// The heading text as the template writes it. The CSS shows it in capitals.
const NAME = "Rakhat Yskak";
const SEEDS = 200;
// The requirements. The script's own constants are not visible here, because the
// VM context only exposes function declarations.
const MAX_DURATION_MS = 500;
const CHANGE_INTERVAL_MS = 33;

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

function plan(seed) {
  return scramble.scramblePlan(NAME, seeded(seed));
}

test("the name ends as the real name", () => {
  for (let seed = 1; seed <= SEEDS; seed++) {
    const p = plan(seed);
    assert.equal(scramble.scrambleFrame(p, p.duration), NAME);
  }
});

test("the duration stays within the limit", () => {
  for (let seed = 1; seed <= SEEDS; seed++) {
    assert.ok(plan(seed).duration <= MAX_DURATION_MS, `seed ${seed}: ${plan(seed).duration} ms`);
  }
});

test("every frame has the name's length, and the space stays a space", () => {
  for (let seed = 1; seed <= 20; seed++) {
    const p = plan(seed);
    for (let time = 0; time <= p.duration; time += 7) {
      const frame = scramble.scrambleFrame(p, time);
      assert.equal(frame.length, NAME.length);
      assert.equal(frame[6], " ", `seed ${seed}, ${time} ms`);
    }
  }
});

// Compared in capitals, because the reader sees capitals.
test("at the start, no letter shows its real value", () => {
  for (let seed = 1; seed <= SEEDS; seed++) {
    const frame = scramble.scrambleFrame(plan(seed), 0);
    for (const [i, letter] of [...NAME].entries()) {
      if (letter !== " ") assert.notEqual(frame[i].toUpperCase(), letter.toUpperCase(), `seed ${seed}, letter ${i}`);
    }
  }
});

test("a letter does not change back after it shows its real value", () => {
  for (let seed = 1; seed <= 20; seed++) {
    const p = plan(seed);
    const settled = new Set();
    for (let time = 0; time <= p.duration; time += 5) {
      const frame = scramble.scrambleFrame(p, time);
      for (const i of settled) assert.equal(frame[i], NAME[i], `seed ${seed}, letter ${i}, ${time} ms`);
      [...frame].forEach((character, i) => {
        if (time >= p.letters[i].end) settled.add(i);
      });
    }
  }
});

// About 30 changes a second, like the libraries: on every frame of a 120 Hz screen,
// the characters would only flicker.
test("a random character stays for at least the change interval", () => {
  const p = plan(1);
  let checked = 0;
  for (let time = 0; time + CHANGE_INTERVAL_MS < p.letters[0].end; time += CHANGE_INTERVAL_MS) {
    assert.equal(scramble.scrambleFrame(p, time)[0], scramble.scrambleFrame(p, time + CHANGE_INTERVAL_MS - 1)[0], `${time} ms`);
    checked++;
  }
  // The loop must check something: an undefined interval once made it check nothing.
  assert.ok(checked >= 5, `only ${checked} intervals checked`);
});

test("the random characters do change between intervals", () => {
  const p = plan(1);
  const characters = new Set();
  for (let time = 0; time < p.letters[0].end; time += CHANGE_INTERVAL_MS) characters.add(scramble.scrambleFrame(p, time)[0]);
  assert.ok(characters.size >= 4, `the first letter showed only ${characters.size} characters`);
});

test("the letters resolve from left to right on average", () => {
  const firstHalf = [];
  const secondHalf = [];
  for (let seed = 1; seed <= SEEDS; seed++) {
    const ends = plan(seed).letters.filter((letter) => letter.end > 0).map((letter) => letter.end);
    firstHalf.push(...ends.slice(0, ends.length / 2));
    secondHalf.push(...ends.slice(ends.length / 2));
  }
  const mean = (values) => values.reduce((a, b) => a + b, 0) / values.length;
  assert.ok(mean(firstHalf) < mean(secondHalf) - 100, `${mean(firstHalf)} vs ${mean(secondHalf)}`);
});

test("each visit gives different random characters", () => {
  assert.notEqual(scramble.scrambleFrame(plan(1), 100), scramble.scrambleFrame(plan(2), 100));
});
