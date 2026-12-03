import { describe, expect, it } from 'vitest';

import { xScale, yScale } from './efficiency';

describe('scales', () => {
  it('zooms the completion axis to a whole step below the lowest score', () => {
    expect(yScale(0.825).min).toBe(0.8);
    expect(yScale(0.05).min).toBe(0);
    expect(yScale(0.825).ticks.at(-1)).toBe(1);
  });
  it('starts the x axis at zero and ends on a tick past the largest value', () => {
    const s = xScale(0.006);
    expect(s.ticks[0]).toBe(0);
    expect(s.max).toBeGreaterThanOrEqual(0.006);
    expect(s.ticks.at(-1)).toBe(s.max);
  });
});
