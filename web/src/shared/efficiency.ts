// Pure geometry for the efficiency chart: completion against cost or time, one point per model × tool.
// Kept apart from the component so the scales can be tested without a DOM.

/** 1, 2, 2.5 or 5 × a power of ten: the step that puts about `count` ticks across `span`. */
export function niceStep(span: number, count: number): number {
  if (!(span > 0)) return 1;
  const raw = span / Math.max(1, count);
  const power = 10 ** Math.floor(Math.log10(raw));
  const unit = raw / power;
  const nice = unit <= 1 ? 1 : unit <= 2 ? 2 : unit <= 2.5 ? 2.5 : unit <= 5 ? 5 : 10;
  return nice * power;
}

/** A linear x scale from zero to a tick at or past the largest value. */
export function xScale(max: number, count = 5): { max: number; ticks: number[] } {
  if (!(max > 0)) return { max: 1, ticks: [0, 1] };
  const step = niceStep(max, count);
  const top = Math.ceil((max * 1.04) / step) * step;
  const ticks: number[] = [];
  for (let t = 0; t <= top + step / 2; t += step) ticks.push(Number(t.toPrecision(12)));
  return { max: top, ticks };
}

/**
 * The completion axis, zoomed to the points shown: from a whole step below the lowest score up to 100%.
 * Starting at zero would press twelve configurations scoring 82–100% into the top fifth of the chart.
 */
export function yScale(min: number): { min: number; ticks: number[] } {
  const span = Math.max(0.05, 1 - Math.min(1, Math.max(0, min)));
  const step = span > 0.5 ? 0.2 : span > 0.25 ? 0.1 : span > 0.1 ? 0.05 : 0.02;
  // the epsilon keeps 0.8 / 0.05 = 15.999… from flooring a whole step too low
  const bottom = Math.max(0, Math.floor((min - step / 2) / step + 1e-9) * step);
  const ticks: number[] = [];
  for (let t = bottom; t <= 1 + 1e-9; t += step) ticks.push(Math.round(t * 1000) / 1000);
  return { min: Math.round(bottom * 1000) / 1000, ticks };
}
