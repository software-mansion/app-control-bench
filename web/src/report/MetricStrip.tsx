// The three headline charts: completion, time and cost, one bar per model × tool configuration.
//
// Each chart sorts on its own metric, so the top row of each is the best at that one thing; hovering
// or focusing a configuration in any of them lights it in all three, which is how a reader follows
// one configuration across the strip. A bar's colour is its tool (theme.css --tool-*), so one tool can
// be followed down three independently sorted charts; the no-tool baseline is a neutral hatch.
import type { ComponentChildren } from "preact";
import { useMemo, useState } from "preact/hooks";

import type { LeaderRow, Model, ReportView, Tool } from "../shared/contract";
import {
  COST_UNIT,
  fmtCost,
  fmtCostPerRun,
  fmtTime,
  pct,
  pct1,
} from "../shared/format";
import { SectionHeader } from "../ui/Chrome";
import { ModelLabel, ToolLabel } from "../ui/Labels";
import { ProviderLogo } from "../ui/ProviderLogo";
import { toolColorClasses } from "./toolColors";

type Lookup = {
  model: (id: string) => Model | undefined;
  tool: (id: string) => Tool | undefined;
  toolLabel: (id: string) => string;
};

type Chart = {
  id: "completion" | "time" | "cost";
  title: string;
  better: string;
  value: (row: LeaderRow) => number | null;
  text: (row: LeaderRow) => string;
  hover: (row: LeaderRow) => string;
  /** Higher is better: sorted descending, and drawn on a fixed 0–100% scale. */
  descending: boolean;
  /**
   * Only configurations whose completion reaches this share are drawn. Speed and price mean little for
   * a configuration that mostly fails, and a cheap failure would otherwise top the chart.
   */
  minCompletion?: number;
};

/** The completion a configuration needs to appear in the time and cost charts. */
const MIN_COMPLETION = 0.9;
/** Absorbs float error, so a completion of exactly 90% is not dropped as 0.8999…. */
const EPSILON = 1e-9;

const CHARTS: Chart[] = [
  {
    id: "completion",
    title: "Completion",
    better: "Higher is better",
    value: (row) => row.completion,
    text: (row) => pct1(row.completion),
    hover: (row) =>
      `${pct1(row.completion)} of ${row.n} runs; 95% interval ${pct1(row.completionLow)}–${pct1(row.completionHigh)}`,
    descending: true,
  },
  {
    id: "time",
    title: "Time per run",
    better: "Lower is better",
    value: (row) => row.avgSeconds,
    text: (row) => fmtTime(row.avgSeconds),
    hover: (row) =>
      `${fmtTime(row.avgSeconds)} over all ${row.n} runs; ${fmtTime(row.avgSecondsSuccess)} over successful runs only`,
    descending: false,
    minCompletion: MIN_COMPLETION,
  },
  {
    id: "cost",
    title: `Cost per ${COST_UNIT}`,
    better: "Lower is better",
    value: (row) => row.avgPrice,
    text: (row) => fmtCost(row.avgPrice),
    hover: (row) => fmtCostPerRun(row.avgPrice),
    descending: false,
    minCompletion: MIN_COMPLETION,
  },
];

/**
 * A baseline bar this many times the longest tool bar would squeeze every tool into a sliver of the
 * chart. Past it, the scale is set by the tools and the baseline bar is cut at the edge, its full value
 * still printed beside it.
 */
const BREAK_RATIO = 1.5;
/** Headroom past the longest tool bar when the scale breaks, so the break mark has somewhere to sit. */
const BREAK_HEADROOM = 1.12;

const key = (row: LeaderRow) => `${row.modelId}__${row.toolId}`;

function sortRows(rows: LeaderRow[], chart: Chart): LeaderRow[] {
  return rows
    .map((row, i) => ({ row, i }))
    .sort((a, b) => {
      const va = chart.value(a.row);
      const vb = chart.value(b.row);
      if (va === null || vb === null) return Number(va === null) - Number(vb === null) || a.i - b.i;
      return (chart.descending ? vb - va : va - vb) || a.i - b.i;
    })
    .map((entry) => entry.row);
}

/** The scale's maximum, and whether the baseline bars run past it. */
function domain(
  rows: LeaderRow[],
  chart: Chart,
  baselineToolId: string,
): { max: number; broken: boolean } {
  if (chart.descending) return { max: 1, broken: false };
  const values = (filter: (row: LeaderRow) => boolean) =>
    rows.filter(filter).map(chart.value).filter((v): v is number => v !== null && v > 0);
  const tools = values((row) => row.toolId !== baselineToolId);
  const all = values(() => true);
  const allMax = all.length ? Math.max(...all) : 1;
  const toolMax = tools.length ? Math.max(...tools) : 0;
  if (toolMax > 0 && allMax > toolMax * BREAK_RATIO) {
    return { max: toolMax * BREAK_HEADROOM, broken: true };
  }
  return { max: allMax, broken: false };
}

function ConfigLabel({ row, lookup }: { row: LeaderRow; lookup: Lookup }) {
  const model = lookup.model(row.modelId);
  const tool = lookup.tool(row.toolId);
  return (
    <span class="ms-label">
      <span class="ms-logo">
        <ProviderLogo provider={model?.provider ?? null} />
      </span>
      <span class="ms-model">
        <ModelLabel base={model?.base ?? row.modelId} effort={model?.effort} />
      </span>
      <span class="ms-tool">
        <ToolLabel label={tool?.label ?? row.toolId} />
      </span>
    </span>
  );
}

function Bar({
  row,
  chart,
  max,
  fill,
  baseline,
}: {
  row: LeaderRow;
  chart: Chart;
  max: number;
  fill: string;
  baseline: boolean;
}) {
  const value = chart.value(row);
  if (value === null) {
    return (
      <span class="ms-track">
        <span class="ms-plot" />
        <span class="ms-value ms-na">n/a</span>
      </span>
    );
  }
  const raw = max > 0 ? value / max : 0;
  const clipped = raw > 1;
  const width = Math.min(1, raw);
  return (
    <span class="ms-track">
      <span class="ms-plot">
        <span
          class={`ms-bar ${fill}${clipped ? " is-clipped" : ""}`}
          style={{ "--w": width }}
        />
        {chart.id === "completion" && (
          <span
            class="ms-whisker"
            style={{ "--lo": row.completionLow, "--hi": row.completionHigh }}
            aria-hidden="true"
          />
        )}
        {clipped && <span class="ms-break" aria-hidden="true" />}
      </span>
      <span class={`ms-value${baseline ? " is-baseline" : ""}`}>{chart.text(row)}</span>
    </span>
  );
}

function toggle(set: ReadonlySet<string>, id: string): Set<string> {
  const next = new Set(set);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

export function MetricStrip({
  view,
  lookup,
  tools,
  children,
}: {
  view: ReportView;
  lookup: Lookup;
  /** The visible tool variants, in catalog order: the order tool colours are dealt in. */
  tools: Tool[];
  /** Controls that govern every number below (edition and tool versions). */
  children?: ComponentChildren;
}) {
  const [hiddenTools, setHiddenTools] = useState<ReadonlySet<string>>(() => new Set());
  const [active, setActive] = useState<string | null>(null);
  const [activeTool, setActiveTool] = useState<string | null>(null);
  /** Below 1000px the charts stack, so one is shown at a time; wider, this is ignored. */
  const [shown, setShown] = useState<Chart["id"]>("completion");
  const baselineToolId = view.baselineToolId;

  const fills = useMemo(() => toolColorClasses(tools, baselineToolId), [tools, baselineToolId]);

  const rows = useMemo(
    () => view.leaders.filter((row) => !hiddenTools.has(row.toolId)),
    [view.leaders, hiddenTools],
  );
  // The task set, not one row's graded count: a row missing a judge verdict would undercount it.
  const runs = Math.max(0, ...view.leaders.map((row) => row.n));
  const lit = (row: LeaderRow) =>
    active ? key(row) === active : activeTool ? row.toolId === activeTool : false;
  const dimming = active !== null || activeTool !== null;

  return (
    <section class="metric-strip-section" id="results" aria-labelledby="results-title">
      <SectionHeader title="Results" titleId="results-title" aside={children}>
        Every model and tool pairing, ranked three ways.
        {runs > 0 && ` Each configuration ran the same ${runs} tasks once.`} Time and cost are means over all of those runs, failures included, and rank only
        configurations that complete at least {pct(MIN_COMPLETION)} of them. Whiskers mark a 95% interval on completion.
      </SectionHeader>

      <div class="ms-controls">
        <div class="pill-group ms-metric-switch" role="group" aria-label="Metric">
          {CHARTS.map((chart) => (
            <button
              key={chart.id}
              type="button"
              class="pill"
              aria-pressed={shown === chart.id ? "true" : "false"}
              aria-controls={`ms-chart-${chart.id}`}
              onClick={() => setShown(chart.id)}
            >
              {chart.title}
            </button>
          ))}
        </div>
        <div class="pill-group" role="group" aria-label="Tools">
          {tools.map((tool) => {
            const on = !hiddenTools.has(tool.id);
            return (
              <button
                key={tool.id}
                type="button"
                class="pill"
                aria-pressed={on ? "true" : "false"}
                onClick={() => {
                  // Hiding the hovered tool would leave every remaining row dimmed until the pointer moves.
                  if (on) setActiveTool(null);
                  setHiddenTools((s) => toggle(s, tool.id));
                }}
                onMouseEnter={() => on && setActiveTool(tool.id)}
                onMouseLeave={() => setActiveTool(null)}
              >
                <i class={`pill-swatch ${fills.get(tool.id) ?? ""}`} aria-hidden="true" />
                {tool.label}
              </button>
            );
          })}
        </div>
      </div>

      <div
        class={dimming ? "ms-grid is-dimming" : "ms-grid"}
        onMouseLeave={() => setActive(null)}
      >
        {CHARTS.map((chart) => {
          const floor = chart.minCompletion;
          const eligible =
            floor === undefined
              ? rows
              : rows.filter((row) => row.completion >= floor - EPSILON);
          const sorted = sortRows(eligible, chart);
          const { max, broken } = domain(eligible, chart, baselineToolId);
          return (
            <figure
              class={`ms-chart ms-${chart.id}${shown === chart.id ? " is-shown" : ""}`}
              id={`ms-chart-${chart.id}`}
              key={chart.id}
            >
              <figcaption>
                <h3>{chart.title}</h3>
                <span>{chart.better}</span>
              </figcaption>
              <ol>
                {sorted.map((row) => {
                  const baseline = row.toolId === baselineToolId;
                  return (
                    <li
                      key={key(row)}
                      class={lit(row) ? "ms-row is-lit" : "ms-row"}
                      tabIndex={0}
                      title={chart.hover(row)}
                      onMouseEnter={() => setActive(key(row))}
                      onFocus={() => setActive(key(row))}
                      onBlur={() => setActive(null)}
                    >
                      <ConfigLabel row={row} lookup={lookup} />
                      <Bar
                        row={row}
                        chart={chart}
                        max={max}
                        fill={fills.get(row.toolId) ?? "tc-0"}
                        baseline={baseline}
                      />
                    </li>
                  );
                })}
              </ol>
              {floor !== undefined && sorted.length === 0 && (
                <p class="ms-note">No shown configuration reaches {pct(floor)} completion.</p>
              )}
              {floor !== undefined && sorted.length > 0 && (
                <p class="ms-note">
                  {rows.length - sorted.length > 0
                    ? `Only configurations at ${pct(floor)} completion or above; ${rows.length - sorted.length} below it are left out.`
                    : `Only configurations at ${pct(floor)} completion or above.`}
                </p>
              )}
              {broken && (
                <p class="ms-note">
                  Baseline bars run past the scale; their full value is printed.
                </p>
              )}
            </figure>
          );
        })}
      </div>
    </section>
  );
}
