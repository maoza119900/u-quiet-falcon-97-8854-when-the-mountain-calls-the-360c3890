// A small seeded random number generator (mulberry32): the same seed gives
// the same pass, the same quest and the same clue, which is what makes the
// game repeatable and the screenshot scenes deterministic.

export function createRandom(seed) {
  let a = seed | 0;
  return function random() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** An integer in [0, n) from `random`. */
export function rollInt(random, n) {
  return Math.floor(random() * n);
}

/** Pick one element of `list` from `random`. */
export function rollPick(random, list) {
  return list[Math.floor(random() * list.length)];
}
