import { describe, it, expect } from 'vitest';

import { mulberry32, selectBySeed } from '../src/util/prng.js';

describe('mulberry32', () => {
  it('produces deterministic sequence for same seed', () => {
    const generatorA = mulberry32(1234);
    const generatorB = mulberry32(1234);

    const sequenceA = Array.from({ length: 5 }, () => generatorA());
    const sequenceB = Array.from({ length: 5 }, () => generatorB());

    expect(sequenceA).toStrictEqual(sequenceB);
  });

  it('produces values within [0, 1)', () => {
    const generator = mulberry32(5678);
    const value = generator();
    expect(value).toBeGreaterThanOrEqual(0);
    expect(value).toBeLessThan(1);
  });
});

describe('selectBySeed', () => {
  const options = ['Alice', 'Bob', 'Charlie'];

  it('returns consistent index for same seed', () => {
    const first = selectBySeed(options, 42);
    const second = selectBySeed(options, 42);
    expect(first).toStrictEqual(second);
  });

  it('throws when options are empty', () => {
    expect(() => selectBySeed([], 10)).toThrowError('NO_OPTIONS');
  });
});
