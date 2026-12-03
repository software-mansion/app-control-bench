import { describe, expect, it } from 'vitest';

import type { RunCell, RunIndex, Verdict } from './contract';
import { deriveReportView, wilson } from './metrics';

function cell(taskId: string, verdict: Verdict, wallSeconds: number | null, costUsd = 0.004): RunCell {
  return { modelId: 'm', toolId: 't', taskId, lifecycle: 'judged', verdict, wallSeconds, costUsd };
}

function index(cells: RunCell[]): RunIndex {
  return {
    schemaVersion: 4,
    scoring: {
      weights: { success: 1, partial: 0.5, fail: 0 },
      gradedVerdicts: ['success', 'partial', 'fail'],
      baselineToolId: 'none',
    },
    catalog: {
      models: [{ id: 'm', label: 'm', provider: null, base: 'm', effort: null, effortRank: 0 }],
      tools: [{ id: 't', toolkit: 't', label: 't', version: null, isLatest: true }],
      defaultToolIds: ['t'],
      tasks: cells.map((c) => ({ id: c.taskId, app: 'a', kind: 'k', prompt: '', annulled: false })),
    },
    cells,
  };
}

describe('wilson', () => {
  it('keeps a non-zero width at the ends of the scale', () => {
    const [lo, hi] = wilson(1, 60);
    expect(hi).toBeCloseTo(1, 12);
    expect(lo).toBeGreaterThan(0.93);
    expect(lo).toBeLessThan(0.95);
    expect(wilson(0, 60)[0]).toBe(0);
  });
  it('brackets the estimate', () => {
    const [lo, hi] = wilson(0.825, 60);
    expect(lo).toBeLessThan(0.825);
    expect(hi).toBeGreaterThan(0.825);
  });
});

describe('deriveReportView leaders', () => {
  it('times every graded run, failures included, and keeps the success-only mean beside it', () => {
    const view = deriveReportView(
      index([
        cell('a', 'success', 10),
        cell('b', 'fail', 50),
        cell('c', 'partial', 30),
        // a judge error is not a graded run, so it counts toward neither time nor completion
        cell('d', 'error', 1000),
      ]),
    );
    const [row] = view.leaders;
    expect(row.n).toBe(3);
    expect(row.avgSeconds).toBe(30);
    expect(row.avgSecondsSuccess).toBe(10);
    expect(row.completion).toBe(0.5);
    expect(row.completionLow).toBeLessThan(0.5);
    expect(row.completionHigh).toBeGreaterThan(0.5);
  });
  it('leaves a run with no wall time out of the time mean rather than counting it as instant', () => {
    const view = deriveReportView(index([cell('a', 'success', 20), cell('b', 'success', null)]));
    expect(view.leaders[0].avgSeconds).toBe(20);
  });
});
