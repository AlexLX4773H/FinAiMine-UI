import { describe, expect, it } from 'vitest';
import { niceTicks } from './niceTicks';

describe('niceTicks', () => {
  it('picks round numbers inside the range', () => {
    expect(niceTicks(24012, 24488, 4)).toEqual([24200, 24400]);
  });

  it('steps by 1, 2, 2.5 or 5 times a power of ten', () => {
    expect(niceTicks(0, 10, 5)).toEqual([0, 2.5, 5, 7.5, 10]);
    expect(niceTicks(0, 100, 3)).toEqual([0, 50, 100]);
    expect(niceTicks(3.2, 4.2, 4)).toEqual([3.5, 4]);
  });

  it('has one tick for a flat range and none for a missing one', () => {
    expect(niceTicks(50, 50, 4)).toEqual([50]);
    expect(niceTicks(Number.NaN, 10, 4)).toEqual([]);
    expect(niceTicks(10, 0, 4)).toEqual([]);
  });
});
