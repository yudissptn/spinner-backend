
import { describe, it, expect } from 'vitest';

import { mulberry32, selectBySeed } from '../src/util/prng.js';

const SAMPLE_SEEDS = [0, 1, 42, 123, 999999, 0xffffffff];

describe('Determinism Spec', () => {
  it.each(SAMPLE_SEEDS)('mulberry32 produces stable sequence for seed %d', (seed) => {
    const a = mulberry32(seed);
    const b = mulberry32(seed);

    const seqA = Array.from({ length: 10 }, () => a());
    const seqB = Array.from({ length: 10 }, () => b());

    expect(seqA).toStrictEqual(seqB);
  });

  it('mulberry32 diverges for different seeds', () => {
    const a = mulberry32(111);
    const b = mulberry32(112);

    const seqA = Array.from({ length: 5 }, () => a());
    const seqB = Array.from({ length: 5 }, () => b());

    expect(seqA).not.toStrictEqual(seqB);
  });

  it.each(SAMPLE_SEEDS)('selectBySeed picks deterministic index for seed %d', (seed) => {
    const options = ['Alpha', 'Beta', 'Gamma', 'Delta'];
    const first = selectBySeed(options, seed);
    const second = selectBySeed(options, seed);
    expect(first).toStrictEqual(second);
  });

  it('selectBySeed respects option ordering changes', () => {
    const optionsA = ['Alpha', 'Beta', 'Gamma'];
    const optionsB = ['Gamma', 'Beta', 'Alpha'];
    const seed = 1234;

    const resultA = selectBySeed(optionsA, seed);
    const resultB = selectBySeed(optionsB, seed);

    expect(resultA).not.toStrictEqual(resultB);
  });
});
