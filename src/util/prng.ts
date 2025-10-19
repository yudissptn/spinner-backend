/**
 * Creates a Mulberry32 pseudo-random number generator.
 *
 * Mulberry32 is a fast, deterministic PRNG suitable for cases where
 * reproducibility across languages/runtimes is important and full
 * cryptographic strength is not required.
 *
 * @param seed - Unsigned 32-bit integer seed provided by the caller.
 * @returns A function that yields a floating-point number in [0, 1).
 */
export const mulberry32 = (seed: number): (() => number) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

/**
 * Deterministically selects a spin option based on seed and snapshot.
 *
 * @param options - Array snapshot of options to choose from (must be non-empty).
 * @param seed - Shared seed ensuring all clients derive the same index.
 * @throws Will throw `Error('NO_OPTIONS')` when the options array is empty.
 * @returns Object containing the selected index and value.
 */
export const selectBySeed = (options: string[], seed: number): { index: number; value: string } => {
  if (options.length === 0) {
    throw new Error('NO_OPTIONS');
  }
  const prng = mulberry32(seed);
  const index = Math.floor(prng() * options.length);
  return {
    index,
    value: options[index]
  };
};
