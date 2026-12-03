// The report page. Every number comes from one fixed `ReportView`, so the metric strip, leaderboard,
// matrix and the scatter describe the same set of eligible models.
import { useCallback, useEffect, useMemo, useState } from "preact/hooks";

import type {
  BuildManifest,
  LeaderRow,
  MatrixCell,
  MatrixRow,
  MethodExample,
  Model,
  ReportInitial,
  ReportView,
  RunIndex,
  StaleStat,
  Tool,
} from "../shared/contract";
import {
  COST_UNIT,
  fmtCost,
  fmtCostPerRun,
  fmtTime,
  pct,
  pct1,
} from "../shared/format";
import { deriveReportView } from "../shared/metrics";
import { fetchJson } from "../shared/resources";
import { Nav, ReportFooter, SectionHeader } from "../ui/Chrome";
import { EditionField, hasEditionChoice } from "../ui/Editions";
import {
  ToolVersionFields,
  defaultSelection,
  hasVersionChoice,
  sameToolIds,
  toolkitGroups,
  visibleToolIds,
  type VersionSelection,
} from "../ui/ToolVersions";
import { ModelLabel, type RunState, StatusChip, ToolLabel } from "../ui/Labels";
import { ProviderLogo } from "../ui/ProviderLogo";
import { EfficiencyPlot } from "./EfficiencyPlot";
import { HeroDither } from "./HeroDither";
import { MetricStrip } from "./MetricStrip";
import swmLogo from "../assets/swm-logo.svg";

type Lookup = {
  model: (id: string) => Model | undefined;
  tool: (id: string) => Tool | undefined;
  toolLabel: (id: string) => string;
};

function useLookup(models: Model[], tools: Tool[]): Lookup {
  return useMemo(() => {
    const byModel = new Map(models.map((m) => [m.id, m]));
    const byTool = new Map(tools.map((t) => [t.id, t]));
    return {
      model: (id) => byModel.get(id),
      tool: (id) => byTool.get(id),
      toolLabel: (id) => byTool.get(id)?.label ?? id,
    };
  }, [models, tools]);
}

// ---------------------------------------------------------------------------- tool versions

type VersionState = {
  groups: ReturnType<typeof toolkitGroups>;
  selection: VersionSelection;
  setVersion: (toolkit: string, value: string) => void;
  /** Start the one fetch a non-default selection needs, before the reader commits to one. */
  prefetch: () => void;
  /** The variants the numbers on screen describe. */
  tools: Tool[];
  view: ReportView;
  status: "ready" | "loading" | "error";
};

/**
 * The default view arrives prerendered, so reading the report costs no request. Only choosing another
 * version needs the full index: it is fetched once, then every later switch is re-derived in the
 * browser by the same `deriveReportView` the prerender ran — one aggregation, two callers, never a
 * second set of numbers.
 */
function useToolVersions(initial: ReportInitial): VersionState {
  const groups = useMemo(
    () => toolkitGroups(initial.tools, initial.defaultToolIds),
    [initial.tools, initial.defaultToolIds],
  );
  const [selection, setSelection] = useState<VersionSelection>(() => defaultSelection(groups));
  const [runIndex, setRunIndex] = useState<RunIndex | null>(null);
  const [failed, setFailed] = useState(false);

  const wanted = useMemo(() => visibleToolIds(groups, selection), [groups, selection]);
  const isDefault = sameToolIds(wanted, initial.defaultToolIds);
  const dataRoot = initial.manifest.dataRoot;

  const prefetch = useCallback(() => {
    if (runIndex || failed) return;
    // fetchJson dedupes by URL, so hovering the control repeatedly costs one request.
    fetchJson<RunIndex>(`${dataRoot}/run-index.json`)
      .then(setRunIndex)
      .catch(() => {
        // Fall back to what is on the page rather than leaving the control claiming a version whose
        // numbers never arrived.
        setSelection(defaultSelection(groups));
        setFailed(true);
      });
  }, [runIndex, failed, dataRoot, groups]);

  useEffect(() => {
    if (!isDefault) prefetch();
  }, [isDefault, prefetch]);

  const resolved = isDefault || !runIndex ? initial.defaultToolIds : wanted;
  const view = useMemo(
    () => (isDefault || !runIndex ? initial.view : deriveReportView(runIndex, wanted)),
    [isDefault, runIndex, wanted, initial.view],
  );
  const tools = useMemo(() => {
    const shown = new Set(resolved);
    return initial.tools.filter((tool) => shown.has(tool.id));
  }, [initial.tools, resolved]);

  return {
    groups,
    selection,
    setVersion: (toolkit, value) => setSelection((prev) => ({ ...prev, [toolkit]: value })),
    prefetch,
    tools,
    view,
    status: failed ? "error" : isDefault || runIndex ? "ready" : "loading",
  };
}

function ToolVersionBar({ state, manifest }: { state: VersionState; manifest: BuildManifest }) {
  if (!hasVersionChoice(state.groups) && !hasEditionChoice(manifest)) return null;
  return (
    <div class="tool-versions" role="group" aria-label="Edition and tool versions">
      <EditionField manifest={manifest} page="report" />
      <ToolVersionFields
        groups={state.groups}
        selection={state.selection}
        onChange={state.setVersion}
        onIntent={state.prefetch}
      />
      {state.status !== "ready" && (
        <span class="tool-versions-note" role="status">
          {state.status === "loading"
            ? "Loading runs…"
            : "Could not load the other versions — showing the default."}
        </span>
      )}
    </div>
  );
}

/** A catalog model drawn the one way every page draws it: provider mark, name, muted effort. */
function ModelCell({ model, id }: { model: Model | undefined; id: string }) {
  return model ? (
    <ModelLabel base={model.base} effort={model.effort} provider={model.provider} />
  ) : (
    <>{id}</>
  );
}

// ---------------------------------------------------------------------------- hero + findings

function Hero() {
  return (
    <section
      class="hero-copy benchmark-copy"
      aria-labelledby="benchmark-title"
    >
      <p>
        Created by
        <a href="https://swmansion.com/" target="_blank" rel="noopener">
          <img src={swmLogo} alt="Software Mansion" class="swm-logo" />
        </a>
      </p>
      <h1 id="benchmark-title">AppControlBench</h1>
      <p class="hero-lead">
        Compare models, tools, cost, and test runs across real iOS{" "}
        <span class="nowrap">app-control</span> tasks.
      </p>
    </section>
  );
}

// // ---------------------------------------------------------------------------- leaderboard

const GRADED = ["success", "partial", "fail"] as const;

const OUTCOME_LABEL: Record<(typeof GRADED)[number], string> = {
  success: "Passed",
  partial: "Partial",
  fail: "Failed",
};

function OutcomeBreakdown({ row }: { row: LeaderRow }) {
  const outcomes = GRADED.reduce(
    (sum, verdict) => sum + row.distribution[verdict],
    0,
  );
  if (outcomes === 0) return <span class="lb-outcome-na">n/a</span>;

  const summary = GRADED.map(
    (verdict) =>
      `${OUTCOME_LABEL[verdict]} ${pct(row.distribution[verdict] / outcomes)}`,
  );

  const label = `Task outcomes: ${summary.join(", ")}`;
  const tooltipId = `lb-outcomes-${row.modelId}-${row.toolId}`;

  return (
    <div class="lb-outcomes">
      <span
        class="lb-outcome-bar"
        role="img"
        aria-label={label}
        aria-describedby={tooltipId}
        tabIndex={0}
      >
        {GRADED.map((verdict) => {
          const count = row.distribution[verdict];
          return (
            count > 0 && (
              <i
                key={verdict}
                class={`lb-outcome-segment lb-${verdict}`}
                style={{ flex: `${count} 0 0` }}
              />
            )
          );
        })}
      </span>
      <span class="lb-outcome-tooltip" id={tooltipId} role="tooltip">
        {summary.join(", ")}
      </span>
      <span class="lb-outcome-summary" aria-hidden="true">
        {GRADED.map((verdict) => (
          <span key={verdict} class={`lb-outcome-value lb-${verdict}`}>
            <i aria-hidden="true" />
            <b>{pct(row.distribution[verdict] / outcomes)}</b>
            {OUTCOME_LABEL[verdict]}
          </span>
        ))}
      </span>
    </div>
  );
}

/**
 * Standard competition ranks ("1, 2, 2, 4"): a configuration shares its rank with every other at the
 * same completion score. `leaders` is already sorted, so equal scores are adjacent.
 */
function ranks(rows: LeaderRow[]): number[] {
  return rows.map((row, i) => {
    let first = i;
    while (first > 0 && rows[first - 1].completion === row.completion) first -= 1;
    return first + 1;
  });
}

function HeroLeaderboard({
  view,
  lookup,
  versions,
  manifest,
}: {
  view: ReportView;
  lookup: Lookup;
  versions: VersionState;
  manifest: BuildManifest;
}) {
  const rows = view.leaders;
  const rankOf = ranks(rows);
  return (
    <>
      <div class="hero-leaderboard-intro">
        <div class="benchmark-hero-shell">
          <HeroDither />
          <div class="benchmark-paper-fade" aria-hidden="true" />
          <div class="benchmark-vignette" aria-hidden="true" />
          <div class="benchmark-stage">
            <Nav page="report" manifest={manifest} />
            <Hero />
          </div>
        </div>
      </div>
      <MetricStrip view={view} lookup={lookup} tools={versions.tools}>
        {/* Above the first number on the page, because it governs every number below it. */}
        <ToolVersionBar state={versions} manifest={manifest} />
      </MetricStrip>
      <section class="leaderboard-section">
        <SectionHeader title="Leaderboard" id="leaderboard">
          Completion assigns 1 to success, 0.5 to partial, and 0 to failure. Configurations with the
          same completion share a rank and are listed fastest first. Time and cost are means over
          all runs.
        </SectionHeader>
      <div class="leaderboard-wrap">
        <table class="leaderboard">
          <thead>
            <tr>
              <th>Rank</th>
              <th>Model</th>
              <th>Tool</th>
              <th>Completion</th>
              <th>Time per run</th>
              <th>Cost per {COST_UNIT}</th>
              <th>
                Task outcomes
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => {
              const rank = rankOf[i];
              const version = lookup.tool(row.toolId)?.version;
              return (
                <tr
                  key={`${row.modelId}__${row.toolId}`}
                  class={rank <= 3 ? "top-rank" : undefined}
                >
                  <td class="rank-pos">{String(rank).padStart(2, "0")}</td>
                  <th scope="row">
                    <span class="rank-model">
                      <ModelCell model={lookup.model(row.modelId)} id={row.modelId} />
                      <span class="leaderboard-mobile-tool">
                        <ToolLabel label={lookup.toolLabel(row.toolId)} version={version} />
                      </span>
                    </span>
                  </th>
                  <td class="lb-tool">
                    <ToolLabel label={lookup.toolLabel(row.toolId)} version={version} />
                  </td>
                  <td class="lb-completion num">{pct1(row.completion)}</td>
                  <td
                    class="lb-time num"
                    title={`${fmtTime(row.avgSecondsSuccess)} over successful runs only`}
                  >
                    {fmtTime(row.avgSeconds)}
                  </td>
                  <td
                    class="lb-cost num"
                    title={fmtCostPerRun(row.avgPrice)}
                  >
                    {fmtCost(row.avgPrice)}
                  </td>
                  <td class="lb-score">
                    <OutcomeBreakdown row={row} />
                    <div class="leaderboard-mobile-metrics">
                      <span>
                        <small>Time per run</small>
                        <b>{fmtTime(row.avgSeconds)}</b>
                      </span>
                      <span>
                        <small>Cost per {COST_UNIT}</small>
                        <b title={fmtCostPerRun(row.avgPrice)}>
                          {fmtCost(row.avgPrice)}
                        </b>
                      </span>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      </section>
    </>
  );
}

// ---------------------------------------------------------------------------- matrix

/** "Stale, awaiting re-run", naming the older version when the score was borrowed from one. */
function staleLabel(cell: StaleStat, lookup: Lookup): string {
  if (!cell.staleToolId) return "Stale, awaiting re-run";
  const version = lookup.tool(cell.staleToolId)?.version;
  return `Stale from ${version ? `v${version}` : "an unversioned run"}, awaiting re-run`;
}

const STALE_TITLE =
  "Nothing current exists here, so this is the newest older result: an earlier harness or tool version. It is excluded from every other score until re-run.";

function MatrixRowCells({ row, lookup }: { row: MatrixRow; lookup: Lookup }) {
  const label =
    row.kind === "child" ? (
      <th class="rh sub">{row.label}</th>
    ) : row.modelId ? (
      <th class="rh">
        <ModelCell model={lookup.model(row.modelId)} id={row.modelId} />
      </th>
    ) : (
      <th class="rh">
        <ProviderLogo provider={row.family || null} />
        {row.label}
      </th>
    );
  return (
    <tr
      class={row.kind === "child" ? "grp-child" : "grp-parent"}
      data-family={row.family || undefined}
    >
      {label}
      {row.cells.map((cell, i) =>
        cell.value === null && cell.n === 0 ? (
          <td key={i} class="mc empty">
            Not run
          </td>
        ) : cell.stale ? (
          <td key={i} class="mc stale" title={STALE_TITLE}>
            <span class="mp">{pct1(cell.value)}</span>
            <span class="mst">{staleLabel(cell, lookup)}</span>
            <span class="mn">n={cell.n}</span>
          </td>
        ) : (
          // --hm is read by report.css:106,115 to shade the cell; it is a number fed to a theme token,
          // not a raw style value.
          <td
            key={i}
            class={cell.win ? "mc win" : "mc"}
            style={{ "--hm": cell.heat.toFixed(3) }}
          >
            <span class="mp">{pct1(cell.value)}</span>
            <span class="mn">n={cell.n}</span>
          </td>
        ),
      )}
    </tr>
  );
}

type MobileMatrixGroup = {
  id: string;
  label: string;
  family: string;
  cell: MatrixCell;
  variants: Array<{ label: string; cell: MatrixCell }>;
};

/** Current scores rank first, stale ones after them, unscored last. */
function scoreTier(cell: MatrixCell): number {
  return cell.value === null ? 2 : cell.stale ? 1 : 0;
}

function mobileMatrixGroups(
  rows: MatrixRow[],
  toolIndex: number,
): MobileMatrixGroup[] {
  const groups: MobileMatrixGroup[] = [];

  for (const row of rows) {
    const cell = row.cells[toolIndex];
    if (!cell) continue;

    if (row.kind === "parent") {
      groups.push({
        id: `mobile-tool-group-${groups.length}`,
        label: row.base,
        family: row.family,
        cell,
        variants: [],
      });
      continue;
    }

    groups.at(-1)?.variants.push({ label: row.label, cell });
  }

  return groups.sort(
    (a, b) =>
      scoreTier(a.cell) - scoreTier(b.cell) ||
      (b.cell.value ?? -Infinity) - (a.cell.value ?? -Infinity) ||
      a.label.localeCompare(b.label),
  );
}

function MobileToolComparison({
  view,
  lookup,
}: {
  view: ReportView;
  lookup: Lookup;
}) {
  const toolIds = useMemo(
    () =>
      [...view.matrix.toolIds].sort(
        (a, b) =>
          lookup.toolLabel(a).localeCompare(lookup.toolLabel(b)) ||
          a.localeCompare(b),
      ),
    [lookup, view.matrix.toolIds],
  );
  const [pickedToolId, setPickedToolId] = useState(toolIds[0] ?? "");
  const [expandedGroupId, setExpandedGroupId] = useState<string | null>(null);
  // A version switch can drop the picked column from the page.
  const selectedToolId = toolIds.includes(pickedToolId)
    ? pickedToolId
    : (toolIds[0] ?? "");
  const toolIndex = view.matrix.toolIds.indexOf(selectedToolId);
  const overall =
    toolIndex >= 0 ? view.matrix.overallRow[toolIndex] : undefined;
  const groups = useMemo(
    () =>
      toolIndex >= 0 ? mobileMatrixGroups(view.matrix.rows, toolIndex) : [],
    [toolIndex, view.matrix.rows],
  );

  if (!selectedToolId || !overall) return null;

  return (
    <div class="mobile-tool-comparison">
      <label class="mobile-tool-selector">
        <span>Tool</span>
        <select
          value={selectedToolId}
          onChange={(event) => {
            setPickedToolId(event.currentTarget.value);
            setExpandedGroupId(null);
          }}
          aria-label="Select a tool to rank models by completion score"
        >
          {toolIds.map((toolId) => {
            const tool = lookup.tool(toolId);
            const label = tool?.label ?? toolId;
            return (
              <option key={toolId} value={toolId}>
                {tool?.version ? `${label} v${tool.version}` : label}
              </option>
            );
          })}
        </select>
      </label>

      <div class="mobile-tool-overall">
        <span>Average completion score</span>
        <div>
          <strong>{pct1(overall.value)}</strong>
          <small>n={overall.n}</small>
          {overall.stale && (
            <small class="mst">{staleLabel(overall, lookup)}</small>
          )}
        </div>
      </div>

      <ol class="mobile-tool-ranking">
        {groups.map((group, index) => {
          const rowContent = (
            <>
              <span class="mobile-tool-rank">{index + 1}</span>
              <span
                class={
                  group.cell.stale
                    ? "mobile-tool-model stale"
                    : "mobile-tool-model"
                }
              >
                <ProviderLogo provider={group.family || null} />
                {group.label}
                {group.cell.stale && (
                  <small class="mst">{staleLabel(group.cell, lookup)}</small>
                )}
              </span>
              <span
                class={
                  group.cell.stale
                    ? "mobile-tool-score stale"
                    : "mobile-tool-score"
                }
              >
                {pct1(group.cell.value)}
              </span>
            </>
          );

          if (group.variants.length === 0) {
            return (
              <li key={group.id}>
                <div class="mobile-tool-rank-row" style={{ cursor: "default" }}>
                  {rowContent}
                </div>
              </li>
            );
          }

          const expanded = group.id === expandedGroupId;
          const detailId = `mobile-tool-detail-${group.id}`;
          return (
            <li key={group.id}>
              <button
                class="mobile-tool-rank-row"
                type="button"
                aria-expanded={expanded}
                aria-controls={detailId}
                onClick={() => setExpandedGroupId(expanded ? null : group.id)}
              >
                {rowContent}
                <span class="mobile-tool-chevron" aria-hidden="true">
                  <svg
                    width="15"
                    height="15"
                    viewBox="0 0 15 15"
                    fill="none"
                    xmlns="http://www.w3.org/2000/svg"
                  >
                    <path
                      d="M3.13523 6.15803C3.3241 5.95657 3.64052 5.94637 3.84197 6.13523L7.5 9.56464L11.158 6.13523C11.3595 5.94637 11.6759 5.95657 11.8648 6.15803C12.0536 6.35949 12.0434 6.67591 11.842 6.86477L7.84197 10.6148C7.64964 10.7951 7.35036 10.7951 7.15803 10.6148L3.15803 6.86477C2.95657 6.67591 2.94637 6.35949 3.13523 6.15803Z"
                      fill="currentColor"
                      fillRule="evenodd"
                      clipRule="evenodd"
                    />
                  </svg>
                </span>
              </button>
              <div
                id={detailId}
                class="mobile-tool-detail"
                hidden={!expanded}
                aria-label={`${group.label} completion score details`}
              >
                <ul>
                  {group.variants.map((variant) => (
                    <li key={variant.label}>
                      <span>{variant.label}</span>
                      <b>{pct1(variant.cell.value)}</b>
                      <small>
                        n={variant.cell.n}
                        {variant.cell.stale &&
                          ` · ${staleLabel(variant.cell, lookup)}`}
                      </small>
                    </li>
                  ))}
                </ul>
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function ComparisonMatrix({
  view,
  lookup,
}: {
  view: ReportView;
  lookup: Lookup;
}) {
  return (
    <section class="compare-section" id="compare">
      <SectionHeader title="Tool comparison">
        Completion score by model and tool, partial outcomes at half credit. Every judged run
        counts, failures included; judge errors do not. Where a version has no current result, the
        newest older one (an earlier harness or tool version) is shown instead, marked stale.
      </SectionHeader>
      <MobileToolComparison view={view} lookup={lookup} />
      <div class="matrix-wrap">
        <section class="hero" id="stat-hero">
          <table class="mt">
            <thead>
              <tr>
                <th class="rh">Model</th>
                {view.matrix.toolIds.map((toolId) => {
                  const tool = lookup.tool(toolId);
                  return (
                    <th key={toolId}>
                      <ToolLabel label={tool?.label ?? toolId} version={tool?.version} />
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {view.matrix.rows.map((row, i) => (
                <MatrixRowCells key={i} row={row} lookup={lookup} />
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th class="rh ov">Overall</th>
                {view.matrix.overallRow.map((cell, i) => (
                  <td
                    key={i}
                    class={cell.stale ? "mc ovc stale" : "mc ovc"}
                    title={cell.stale ? STALE_TITLE : undefined}
                  >
                    <span class="mp">{pct1(cell.value)}</span>
                    {cell.stale && (
                      <span class="mst">{staleLabel(cell, lookup)}</span>
                    )}
                    <span class="mn">n={cell.n}</span>
                  </td>
                ))}
              </tr>
            </tfoot>
          </table>
        </section>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------- methodology

/** report.py's method_time — fmtTime, except a missing duration reads as "0s" rather than "n/a". */
function methodTime(seconds: number | null): string {
  return fmtTime(seconds ?? 0);
}

const RAIL = [
  [
    "1",
    "Arrange",
    "A fresh simulator clone and re-seeded app state; the agent gets only the task text and its tool",
  ],
  [
    "2",
    "Act",
    "It drives the device until it decides it is done or the clock runs out",
  ],
  ["3", "Capture", "The final screenshot"],
  [
    "4",
    "Judge",
    "A vision model matches that against the judge screen description",
  ],
] as const;

function titleCase(s: string): string {
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

function Methodology({
  examples,
  lookup,
  weights,
}: {
  examples: MethodExample[];
  lookup: Lookup;
  weights: Record<string, number>;
}) {
  const [active, setActive] = useState(0);
  const current = examples[active] ?? examples[0];
  return (
    <section class="methodology-section" id="methodology">
      <SectionHeader title="Methodology">
        Every run follows the same four steps, ending with a vision model that grades the final
        screen against a description of the expected result. Pick a task to see one run end to end.
      </SectionHeader>
      {examples.length > 0 && (
        <div class="method-walkthrough">
          <div class="method-rail">
            {RAIL.map(([num, label, copy]) => (
              <div key={num}>
                <span class="method-step-head">
                  <i class="method-step-num">{num}</i>
                  <span class="method-step">{label}</span>
                </span>
                <p>{copy}</p>
              </div>
            ))}
          </div>
          <div class="method-example-layout" id="method-examples">
            <nav class="method-task-index" aria-label="Worked task examples">
              {examples.map((example, i) => (
                <button
                  key={example.taskId}
                  type="button"
                  data-example={i}
                  aria-current={i === active ? "true" : "false"}
                  onClick={() => setActive(i)}
                >
                  <span class="method-task-top">
                    <span class="method-eyebrow">
                      {titleCase(example.app)} · {example.action}
                    </span>
                    <StatusChip state={(example.verdict ?? "pending") as RunState} />
                  </span>
                  <span class="method-task-title">{example.title}</span>
                  <span class="method-task-meta">
                    {methodTime(example.wallSeconds)}
                  </span>
                </button>
              ))}
            </nav>
            <div class="method-work" id="method-task-detail">
              {current && (
                <article class={`method-task-detail ${current.verdict}`}>
                  <div class="method-work-hero">
                    <div class="method-hero-copy">
                      <div class="method-detail-meta">
                        <span class="method-eyebrow">{current.taskId}</span>
                        <span>
                          <b>Model</b>{" "}
                          <ModelCell model={lookup.model(current.modelId)} id={current.modelId} />
                        </span>
                        <span>
                          <b>Tool</b>{" "}
                          <ToolLabel label={lookup.toolLabel(current.toolId)} version={lookup.tool(current.toolId)?.version} />
                        </span>
                      </div>
                      <p class="method-prompt">{current.prompt}</p>
                      <div class="method-verdict">
                        <StatusChip state={(current.verdict ?? "pending") as RunState} />
                        <span class="method-score">
                          {(weights[current.verdict ?? ""] ?? 0).toFixed(1)}
                        </span>
                        <span class="method-meta">
                          Confidence{" "}
                          {current.confidence === null
                            ? "n/a"
                            : current.confidence.toFixed(2).replace(/^0/, "")}
                        </span>
                        <p class="method-reason">{current.reason}</p>
                      </div>
                    </div>
                    <div class="method-hero-shot">
                      {current.screenshotHref ? (
                        <img
                          key={current.taskId}
                          src={current.screenshotHref}
                          alt={`Final screenshot for ${current.taskId}, graded ${current.verdict}`}
                          loading="lazy"
                        />
                      ) : null}
                    </div>
                  </div>
                </article>
              )}
            </div>
          </div>
          <p class="method-limit-note">
            The judge is never told which model produced a screenshot, though
            the action names reveal which tool drove the device.
          </p>
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------- page

export function ReportPage({ initial }: { initial: ReportInitial }) {
  // The lookup spans the whole catalog, not just the visible variants: a methodology example names the
  // exact variant that produced it, which may be one the reader has switched away from.
  const lookup = useLookup(initial.models, initial.tools);
  const versions = useToolVersions(initial);
  const view = versions.view;

  return (
    <>
      <main id="top">
        <HeroLeaderboard view={view} lookup={lookup} versions={versions} manifest={initial.manifest} />
        <ComparisonMatrix view={view} lookup={lookup} />
        <EfficiencyPlot view={view} lookup={lookup} tools={versions.tools} />
        <Methodology
          examples={initial.methodExamples}
          lookup={lookup}
          weights={view.scoringWeights}
        />
      </main>
      <ReportFooter provenance={initial.provenance} release={initial.manifest.release} />
    </>
  );
}
