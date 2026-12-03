import { describe, expect, it } from 'vitest';
import { logTicks } from './scatter';

describe('logTicks', () => {
  it('puts 1, 2 and 5 of each decade inside the range', () => {
    // Per-run prices: $1.70 to $31 per 1k tasks.
    expect(logTicks(0.0017, 0.031)).toEqual([0.002, 0.005, 0.01, 0.02]);
  });
  it('returns nothing for an empty or non-positive range', () => {
    expect(logTicks(0, 1)).toEqual([]);
    expect(logTicks(0.5, 0.5)).toEqual([]);
  });
});
