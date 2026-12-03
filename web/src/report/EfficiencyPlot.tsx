// Completion against cost (or time), one point per model × tool configuration.
//
// Colour is the tool, the same colour the results strip gives it; shape is the model; a filled mark is
// the model's highest effort and a hollow one a lower effort, joined to it by a thin line. Filters hide
// points and refit both axes to what is left.
import { useCallback, useMemo, useRef, useState } from "preact/hooks";

import type { LeaderRow, Model, ReportView, Tool } from "../shared/contract";
import { xScale, yScale } from "../shared/efficiency";
import {
  COST_RUNS,
  COST_UNIT,
  fmtCost,
  fmtCostTick,
  fmtTime,
  modelEffortLabel,
  pct,
  pct1,
} from "../shared/format";
import { modelGroups } from "../shared/metrics";
import { SectionHeader } from "../ui/Chrome";
import { ModelLabel, ToolLabel } from "../ui/Labels";
import { toolColorClasses } from "./toolColors";

type Lookup = {
  model: (id: string) => Model | undefined;
  tool: (id: string) => Tool | undefined;
  toolLabel: (id: string) => string;
};

type Axis = "cost" | "time";

const SHAPES = ["circle", "square", "diamond", "triangle"] as const;
type Shape = (typeof SHAPES)[number];

const R = 6.5;

function Mark({
  shape,
  cx,
  cy,
  hollow,
}: {
  shape: Shape;
  cx: number;
  cy: number;
  hollow: boolean;
}) {
  const cls = hollow ? "ef-mark is-hollow" : "ef-mark";
  if (shape === "square") {
    const s = R * 0.9;
    return <rect class={cls} x={cx - s} y={cy - s} width={s * 2} height={s * 2} rx={1.5} />;
  }
  if (shape === "diamond") {
    const s = R * 1.25;
    return <path class={cls} d={`M${cx},${cy - s}L${cx + s},${cy}L${cx},${cy + s}L${cx - s},${cy}Z`} />;
  }
  if (shape === "triangle") {
    const s = R * 1.2;
    return <path class={cls} d={`M${cx},${cy - s}L${cx + s},${cy + s * 0.8}L${cx - s},${cy + s * 0.8}Z`} />;
  }
  return <circle class={cls} cx={cx} cy={cy} r={R} />;
}

/** Legend glyph for a model's shape, drawn the way the plot draws it. */
function ShapeGlyph({ shape, hollow = false }: { shape: Shape; hollow?: boolean }) {
  return (
    <svg class="ef-glyph" viewBox="-9 -9 18 18" aria-hidden="true">
      <Mark shape={shape} cx={0} cy={0} hollow={hollow} />
    </svg>
  );
}

function useWidth(fallback: number) {
  const [width, setWidth] = useState(fallback);
  const observer = useRef<ResizeObserver | null>(null);
  const ref = useCallback((el: HTMLDivElement | null) => {
    observer.current?.disconnect();
    if (!el || typeof ResizeObserver === "undefined") return;
    const measure = () => setWidth(Math.max(280, Math.round(el.clientWidth)));
    observer.current = new ResizeObserver(measure);
    observer.current.observe(el);
    measure();
  }, []);
  return { ref, width };
}

function toggle(set: ReadonlySet<string>, id: string): Set<string> {
  const next = new Set(set);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

export function EfficiencyPlot({
  view,
  lookup,
  tools,
}: {
  view: ReportView;
  lookup: Lookup;
  tools: Tool[];
}) {
  const baselineToolId = view.baselineToolId;
  const colors = useMemo(() => toolColorClasses(tools, baselineToolId), [tools, baselineToolId]);
  const models = useMemo(
    () => [...new Set(view.leaders.map((row) => row.modelId))].map((id) => lookup.model(id)).filter((m): m is Model => !!m),
    [view.leaders, lookup],
  );
  const groups = useMemo(() => modelGroups(models), [models]);
  const shapeOf = useMemo(() => {
    const map = new Map<string, Shape>();
    groups.forEach(([base], i) => map.set(base, SHAPES[i % SHAPES.length]));
    return map;
  }, [groups]);
  /** The highest effort in each family is drawn filled; every lower one hollow. */
  const isTopEffort = useMemo(() => {
    const top = new Set<string>();
    for (const [, members] of groups) {
      const best = members.reduce((a, b) => (b.effortRank > a.effortRank ? b : a));
      top.add(best.id);
    }
    return top;
  }, [groups]);

  // The baseline starts hidden: its points sit far below or far to the right of every tool, and the
  // axes would have to stretch to reach them.
  const [hiddenTools, setHiddenTools] = useState<Set<string>>(() => new Set([baselineToolId]));
  const [hiddenModels, setHiddenModels] = useState<Set<string>>(() => new Set());
  const [axis, setAxis] = useState<Axis>("cost");
  const [active, setActive] = useState<string | null>(null);
  const { ref, width } = useWidth(1200);

  const xOf = (row: LeaderRow) => (axis === "cost" ? row.avgPrice : row.avgSeconds);
  const shown = view.leaders.filter((row) => {
    const model = lookup.model(row.modelId);
    return (
      !hiddenTools.has(row.toolId) &&
      !(model && hiddenModels.has(model.base)) &&
      xOf(row) !== null
    );
  });

  const phone = width < 560;
  // the card's own inset, matching the padding of the tables beside it, so no label meets its edge
  const inset = phone ? 12 : 20;
  const height =
    (phone ? 340 : Math.round(Math.min(480, Math.max(360, width * 0.42)))) + 2 * inset;
  const margin = { top: 16 + inset, right: 22 + inset, bottom: 48 + inset, left: 58 + inset };
  const plotW = width - margin.left - margin.right;
  const plotH = height - margin.top - margin.bottom;

  const xs = xScale(Math.max(0, ...shown.map((row) => xOf(row) as number)), phone ? 4 : 6);
  const ys = yScale(shown.length ? Math.min(...shown.map((row) => row.completion)) : 0);
  const px = (v: number) => margin.left + (v / xs.max) * plotW;
  const py = (v: number) => margin.top + (1 - (v - ys.min) / (1 - ys.min)) * plotH;
  const key = (row: LeaderRow) => `${row.modelId}__${row.toolId}`;

  const points = shown.map((row) => ({
    row,
    key: key(row),
    x: xOf(row) as number,
    y: row.completion,
    px: px(xOf(row) as number),
    py: py(row.completion),
  }));

  // Effort ladders: one line per family × tool through its efforts, lowest first.
  const ladders: Array<{ id: string; toolId: string; d: string }> = [];
  for (const [base, members] of groups) {
    for (const tool of tools) {
      const steps = members
        .slice()
        .sort((a, b) => a.effortRank - b.effortRank)
        .map((m) => points.find((p) => p.row.modelId === m.id && p.row.toolId === tool.id))
        .filter((p): p is (typeof points)[number] => !!p);
      if (steps.length > 1) {
        ladders.push({
          id: `${base}__${tool.id}`,
          toolId: tool.id,
          d: steps.map((p, i) => `${i ? "L" : "M"}${p.px.toFixed(1)},${p.py.toFixed(1)}`).join(""),
        });
      }
    }
  }

  const fmtX = (v: number) =>
    axis === "cost" ? fmtCostTick(v) : v >= 60 ? fmtTime(v) : `${Math.round(v)}s`;
  const activePoint = points.find((p) => p.key === active) ?? null;
  const activeModel = activePoint ? lookup.model(activePoint.row.modelId) : undefined;

  const describe = (row: LeaderRow) => {
    const model = lookup.model(row.modelId);
    return `${model ? modelEffortLabel(model.base, model.effort) : row.modelId} with ${lookup.toolLabel(row.toolId)}: ${pct1(row.completion)} completion, ${fmtCost(row.avgPrice)} per ${COST_UNIT}, ${fmtTime(row.avgSeconds)} per run`;
  };

  return (
    <section class="efficiency-section" id="efficiency">
      <SectionHeader title="Efficiency">
        Completion against average cost per {COST_RUNS.toLocaleString("en-US")} tasks or time per
        run, all over the same runs, failures included. Up and to the left is better.
      </SectionHeader>
      <div class="ef-controls">
        <div class="pill-group" role="group" aria-label="Tools">
          {tools.map((tool) => {
            const on = !hiddenTools.has(tool.id);
            return (
              <button
                key={tool.id}
                type="button"
                class="pill"
                aria-pressed={on ? "true" : "false"}
                onClick={() => setHiddenTools((s) => toggle(s, tool.id))}
              >
                <i class={`pill-swatch ${colors.get(tool.id) ?? ""}`} aria-hidden="true" />
                {tool.label}
              </button>
            );
          })}
        </div>
        <div class="pill-group" role="group" aria-label="Models">
          {groups.map(([base]) => {
            const on = !hiddenModels.has(base);
            return (
              <button
                key={base}
                type="button"
                class="pill"
                aria-pressed={on ? "true" : "false"}
                onClick={() => setHiddenModels((s) => toggle(s, base))}
              >
                <ShapeGlyph shape={shapeOf.get(base) ?? "circle"} />
                {base}
              </button>
            );
          })}
        </div>
        <div class="pill-group ef-axis" role="group" aria-label="Horizontal axis">
          {(["cost", "time"] as const).map((option) => (
            <button
              key={option}
              type="button"
              class="pill"
              aria-pressed={axis === option ? "true" : "false"}
              onClick={() => setAxis(option)}
            >
              {option === "cost" ? `Cost per ${COST_UNIT}` : "Time per run"}
            </button>
          ))}
        </div>
      </div>
      <p class="ef-key">
        <span>
          <ShapeGlyph shape="circle" /> High effort
        </span>
        <span>
          <ShapeGlyph shape="circle" hollow /> Low effort
        </span>
      </p>

      <div class="ef-frame" ref={ref}>
        {shown.length === 0 ? (
          <p class="ef-empty">Nothing to plot. Turn on at least one tool and one model above.</p>
        ) : (
          <svg
            class={active ? "ef-plot is-dimming" : "ef-plot"}
            viewBox={`0 0 ${width} ${height}`}
            width={width}
            height={height}
            role="group"
            aria-label={`Completion against ${axis === "cost" ? "cost" : "time"}, one point per configuration`}
            onMouseLeave={() => setActive(null)}
          >
            {ys.ticks.map((t) => (
              <g key={`y${t}`}>
                <line class="ef-grid" x1={margin.left} x2={width - margin.right} y1={py(t)} y2={py(t)} />
                <text class="ef-tick" x={margin.left - 10} y={py(t) + 4} text-anchor="end">
                  {pct(t)}
                </text>
              </g>
            ))}
            {xs.ticks.map((t) => (
              <g key={`x${t}`}>
                <line class="ef-grid" x1={px(t)} x2={px(t)} y1={margin.top} y2={margin.top + plotH} />
                <text class="ef-tick" x={px(t)} y={margin.top + plotH + 18} text-anchor="middle">
                  {fmtX(t)}
                </text>
              </g>
            ))}
            <text class="ef-axis-label" x={margin.left + plotW / 2} y={height - 8 - inset} text-anchor="middle">
              {axis === "cost" ? `Cost per ${COST_UNIT}` : "Time per run"}
            </text>
            <text
              class="ef-axis-label"
              transform={`translate(${14 + inset},${margin.top + plotH / 2}) rotate(-90)`}
              text-anchor="middle"
            >
              Completion
            </text>

            {ladders.map((l) => (
              <path key={l.id} class={`ef-ladder ${colors.get(l.toolId) ?? ""}`} d={l.d} />
            ))}

            {points.map((p) => {
              const model = lookup.model(p.row.modelId);
              const shape = shapeOf.get(model?.base ?? "") ?? "circle";
              const lit = active === p.key;
              return (
                <g
                  key={p.key}
                  class={`ef-point ${colors.get(p.row.toolId) ?? ""}${lit ? " is-lit" : ""}`}
                  tabIndex={0}
                  role="img"
                  aria-label={describe(p.row)}
                  onMouseEnter={() => setActive(p.key)}
                  onFocus={() => setActive(p.key)}
                  onBlur={() => setActive(null)}
                >
                  {/* a larger invisible target than the mark itself */}
                  <circle class="ef-hit" cx={p.px} cy={p.py} r={13} />
                  <Mark shape={shape} cx={p.px} cy={p.py} hollow={!isTopEffort.has(p.row.modelId)} />
                </g>
              );
            })}

            {activePoint && (
              <g class="ef-cross" aria-hidden="true">
                <line x1={margin.left} x2={activePoint.px} y1={activePoint.py} y2={activePoint.py} />
                <line x1={activePoint.px} x2={activePoint.px} y1={activePoint.py} y2={margin.top + plotH} />
              </g>
            )}
          </svg>
        )}
        {activePoint && (
          <div
            class="ef-tip"
            role="tooltip"
            style={{
              left: `${Math.min(activePoint.px + 14, width - 230)}px`,
              top: `${Math.max(0, activePoint.py - 78)}px`,
            }}
          >
            <strong>
              <ModelLabel
                base={activeModel?.base ?? activePoint.row.modelId}
                effort={activeModel?.effort}
              />
              <span>
                <ToolLabel label={lookup.toolLabel(activePoint.row.toolId)} />
              </span>
            </strong>
            <dl>
              <dt>Completion</dt>
              <dd>{pct1(activePoint.row.completion)}</dd>
              <dt>Cost per {COST_UNIT}</dt>
              <dd>{fmtCost(activePoint.row.avgPrice)}</dd>
              <dt>Time per run</dt>
              <dd>{fmtTime(activePoint.row.avgSeconds)}</dd>
            </dl>
          </div>
        )}
      </div>
    </section>
  );
}
