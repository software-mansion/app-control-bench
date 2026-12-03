import { describe, expect, it } from 'vitest';
import { fmtCost, fmtCostPerRun, fmtCostTick } from './format';

describe('fmtCost', () => {
  it('prints dollars per 1,000 tasks', () => {
    expect(fmtCost(0.00416)).toBe('$4.16');
    expect(fmtCost(0.02678)).toBe('$26.78');
    expect(fmtCost(0.0001)).toBe('$0.10');
  });
  it('groups thousands', () => {
    expect(fmtCost(1.5)).toBe('$1,500.00');
    expect(fmtCost(1234.5678)).toBe('$1,234,567.80');
  });
  it('reads zero as free and missing as n/a', () => {
    expect(fmtCost(0)).toBe('free');
    expect(fmtCost(null)).toBe('n/a');
    expect(fmtCost(undefined)).toBe('n/a');
  });
});

describe('fmtCostTick', () => {
  it('drops the cents on whole dollars only', () => {
    expect(fmtCostTick(0)).toBe('$0');
    expect(fmtCostTick(0.005)).toBe('$5');
    expect(fmtCostTick(0.0025)).toBe('$2.50');
  });
});

describe('fmtCostPerRun', () => {
  it('prints one run to four decimals', () => {
    expect(fmtCostPerRun(0.00416)).toBe('$0.0042 per run');
    expect(fmtCostPerRun(0)).toBe('free');
    expect(fmtCostPerRun(null)).toBe('no cost data');
  });
});
