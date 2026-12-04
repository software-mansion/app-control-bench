# The report and the public site

## Generating it

```bash
cd web
npm install
npm run build                    # -> ../public/index.html + ../public/index-runs.html
```

`npm run build` runs four steps in order (all from `web/`):

1. `runner/report_data.py` reads every edition's results ([`editions.md`](editions.md)), applies the
   public/stale/annulled gates, redacts, and writes one dataset per edition: normalized JSON under
   `public/data/v1/editions/<id>/`, screenshots under `public/artifacts/<id>/`, and
   `public/data/v1/editions.json` listing them.
2. `vite build` produces the browser bundles and one shared hashed stylesheet.
3. `vite build --config vite.config.ssr.ts` produces the Node prerender entry.
4. `node ../.vite-ssr/prerender.js` derives the default report view, renders both pages with Preact, and
   writes `public/index.html` and `public/index-runs.html` - once per edition: the edition the site opens
   on at the root, every other under `public/e/<id>/`.

The exporter owns `public/data` and `public/artifacts` and **prunes** them: a run that stops being
eligible has its JSON and its screenshot removed, rather than left behind from an earlier build.

Exporter flags: `--results` (default `results/`), `--out` (default `public`).

Env filters: `REPORT_APPS=bluesky,element`, `REPORT_MODELS=gpt_low,gpt_high`, `BENCH_PUBLIC=1` (hides
`INTERNAL_MODELS`; a no-op on `main`, where that set is empty).

Output is no longer one self-contained file. The pages link a shared hashed stylesheet and a page-specific
bundle, and the Run Explorer fetches a run's detail and transcript only when you open them — which is what
took `index-runs.html` from 17 MB to roughly 30 KB over the wire.

## Live preview while iterating

```bash
cd web
npm run dev                      # Vite dev server, hot module replacement
```

Exports the data once, then serves `web/` with HMR. Editing a component or either CSS file updates the
browser without a rebuild; re-run `npm run dev` to pick up new benchmark results.

Aggregation and rendering live in TypeScript under `web/src/`. `web/src/shared/metrics.ts` holds
`deriveReportView`, the single implementation both the prerender and the browser call —
`docs/report-frontend-contract.md` explains why that matters.

## What the report contains

- **Hero** - the title and one line on what the benchmark is. It names no winner: which configuration is
  "best" depends on whether the reader weighs completion, time or cost, so the page shows all three instead.
- **Results strip** - three charts side by side, completion, time per run and cost per 1,000 tasks, with one
  bar per model × tool configuration (`web/src/report/MetricStrip.tsx`). Each chart sorts on its own metric,
  so its top row is the best at that one thing; hovering or focusing a configuration lights it in all three.
  A bar's colour is its tool (`--tool-*` in `runner/theme.css`, the one place a result takes a hue), so a
  tool can be followed down three independently sorted charts; the no-tool baseline is a neutral hatch. Completion carries a 95% interval whisker (Wilson, over the
  configuration's runs). The time and cost charts draw only configurations with at least 90% completion
  (`MIN_COMPLETION`), since speed and price mean little for a configuration that mostly fails and a cheap
  failure would otherwise top the chart; a note under each says how many fall below. Scales are linear from zero; where a baseline bar would run past 1.5 times the longest
  tool bar, the scale is set by the tools and the baseline bar is cut at the edge with its full value printed.
  Tool pills above the charts hide any tool, the baseline included, which refits the scales. Below 1000px,
  where the charts stack, one shows at a time and metric pills pick it. The edition and tool-version controls sit in the
  strip's header, above the first number on the page.
- **Leaderboard** - every configuration, ranked by completion score; configurations with the same score share
  a rank and are listed fastest first. Time and cost are means over the same runs as completion, failures and
  timeouts included; hovering a time shows the success-only mean.
- **Comparison matrix** - completion score, model × tool, with family-grouped parent/child rows (a model's
  effort ladder collapses under its parent).
- **Editions** - every page shows one edition, a frozen harness, OpenCode version, model roster and judge.
  The Edition select beside the tool-version controls switches to another edition's own prerendered page in
  place (it fetches the page and renders its embedded payload, so the scroll position survives);
  it does not render when the export carries a single edition. Nothing on a page comes from another edition.
- **Tool versions** - the axis is a tool *variant*, one version of one toolkit (`argent@0.15.0`), so a new
  version of a toolkit is a column beside the old one and never a replacement for it. Both pages show the
  newest version of each toolkit and hide the rest behind a per-toolkit select ("all versions" puts them
  side by side); the control does not render at all for a toolkit that has only one version, which is the
  case on `main` today. Choosing a non-default version on the report page fetches `run-index.json` once and
  re-derives every number through the same `deriveReportView` the prerender ran - the default view still
  costs no request. See [`tool-versions.md`](tool-versions.md) for the data format.
- **No single-dimension breakdowns.** Earlier versions averaged time and cost per model and per tool. Those
  bars mixed configurations that behave nothing alike - a model's no-tool runs, where it builds its own
  harness, dominated its "time by model" bar - so the results strip compares model × tool pairs instead.
  There is no by-task-type or by-navigation-category breakdown either - `runner/bench.py` records
  `nav_category` in every `meta.json`, but the report contract leaves it out deliberately
  (`web/src/shared/contract.ts`), so rendering it would be new scope.
- **Cost is shown per 1,000 tasks** everywhere on the page (`fmtCost` in `web/src/shared/format.ts`): the results
  strip, the leaderboard and the efficiency chart. The data stays in USD per run, and hovering a cost shows that
  per-run figure to four decimals. A run costs fractions of a cent (0.2-2.7 cents in the December 2026 edition),
  so dollars per run rounded nearly everything to `$0.00`.
- **Efficiency chart** - completion against cost per 1,000 tasks, or against time per run (a switch), one
  point per model × tool, all over the same runs (`web/src/report/EfficiencyPlot.tsx`, geometry in
  `web/src/shared/efficiency.ts`). Colour is the tool, the same colour the results strip gives it; shape is
  the model family; the highest effort is filled and a lower one hollow, joined by a thin effort-ladder line.
  Tool and model chips hide points and refit both axes; the completion axis is zoomed to the points shown
  rather than starting at zero. The no-tool baseline starts hidden, since its points would stretch both axes
  far past every tool. There are no permanent labels: hovering or focusing a point shows its numbers.
- **Per-task grid** - every run, with its `final.png`, a query/filter panel, a coverage bar, and a modal
  showing the parsed transcript.
- **Methodology** - scoring definitions, judge input, benchmark scope, limitations, and exact provenance.

Scoring: **strict success** counts only `success`. **Completion score** assigns `success` = 1.0,
`partial` = 0.5, and `fail` = 0. `error` and unjudged runs are excluded from the denominator, not scored
0.0. An `error` is a judge failure (5 API retries exhausted, or an unparseable reply), not an agent failure,
so counting it as a zero would charge the model for the judge's flake.

The dashboard's `success rate` card is a **different, stricter number**: `success / judged`
(`runner/dashboard.py`), where a `partial` sits in the denominator and contributes nothing. A run set with
many partials therefore reads lower on the dashboard than in the report.

**Exclusions:** runs whose harness stamp ≠ the current one are marked `polluted`, rendered as a `stale`
chip, and excluded from every aggregate. The one exception is a Tool comparison cell (or its footer) with
no current-harness run: instead of `pending` it shows the newest older result - the column's own
older-harness runs, else the newest older version of the same toolkit that the page is not showing
(down to the unversioned runs). That score is marked `stale - pending re-run`, naming the version it came
from, and kept off the heatmap. A newer version never stands in for an older one. Annulled tasks are
excluded entirely.

**Costs** are summed from `step_finish.cost` in each run's `transcript.jsonl`. Local models show as `free`.

**Redaction:** embedded transcripts have the repo root rewritten to `<repo>`, and **any** `/Users/<name>`
to `~` - by pattern, because a transcript carries the paths of the host that ran it (usually radoniusz)
rather than the one exporting it.

## The theme: one file, no exceptions

**`runner/theme.css` is the only file in the repo allowed to contain a raw style value** - a colour, font
stack, font size, shadow or z-index. Everything else (`report.css`, `web/src/**`) reaches them
through `var(--token)`.

```
runner/theme.css        every raw value: palette -> semantic -> type -> geometry -> elevation -> motion -> layers
runner/report.css       the report's components. var() only, zero literals
runner/check_theme.py   the guard: exits non-zero on any hardcoded value. Run it by hand
```

Both stylesheets are imported by `web/src/styles/index.css`, and Vite emits **one shared hashed
stylesheet** that both pages link — replacing the 106 KB that used to be inlined into each page
separately. They stay in `runner/` so the `stylized` branch reskin remains a `theme.css` value swap.
Both files hold only what the two pages render: a rule or token no page uses is deleted.

- **Reskinning = editing `theme.css` and nothing else.** Changing the accent used to mean touching a CSS
  block, a Python dict and two JS maps.
- **Layered on purpose.** A component names a *meaning* (`--accent`, `--ok`), never a hue (`--p-navy`). That
  is why the dark theme can swap the accent from navy to mint without a single component knowing.
- **The heatmap does not follow the accent.** It has its own hue, `--heat`, defaulting to `--heat-classic`
  (`#2563eb`, the pre-navy accent). The heatmap is the one place a colour is a *scale* rather than an
  emphasis: it ramps to 62% tint (`--tw-heat-floor` + `--tw-heat-range`), and navy at 62% is already
  near-black, so the top of the scale collapses into a dark slab and the cell's own percentage (`--ink`)
  stops reading against it. The tweaks panel's **heatmap colour** control swaps `--heat` between
  `--heat-classic` and `--heat-navy` (= follow the accent). In dark both resolve to mint - dark's accent was
  never navy, so the switch is a deliberate no-op there, and the classic blue is never let onto the graphite
  ground (it is the exact contrast failure dark got its own accent to avoid).
- **The heatmap ramp has two shapes, and the exponential one is a tweak** (**exponential heat**, on by
  default). Scores bunch near the top, so the linear ramp paints almost every cell a solid blue and the
  scale stops discriminating. The tweak raises `--hm` (the cell's raw `score / top score`) to
  `--tw-heat-exp` (default `11`, live-tunable in the panel), which flattens the low end - most cells read as
  untinted and only the leaders reach full colour. It keeps the endpoints: the strongest cell still lands on
  the same 62% tint, and the floor drops to 0 (`--tw-heat-exp-floor`) because a tinted "weakest" cell is the
  thing the curve exists to get rid of. The curve lives in `report.css`, **not** in the `--hm` value, so the
  toggle repaints without re-rendering the table and the Python-rendered and JS-re-rendered tables agree. It
  is a separate rule, not a swap of the linear ramp's terms: a browser without CSS `pow()` drops that one
  declaration and keeps the linear heatmap rather than losing the cell background entirely (verified in
  Chromium and WebKit, both of which do resolve it).
- **Not tokenised on purpose:** one-off padding, margins, grid templates, media-query breakpoints. Those are
  intra-component layout, not theme; a `--sp-9px` used once is indirection, not a design system.

Run the guard before pushing:

```bash
python3 runner/check_theme.py     # exit 1 on any violation; run it by hand, there is no CI
```

### Conventions

Each recurring element has one look, defined once. Change it there, not at a call site.

- **Type:** one face, DM Sans, everywhere except the hero title and the nav wordmark (VT323). No
  monospace: figures line up through `font-variant-numeric: tabular-nums` on `body`. Five text sizes,
  picked by role: `--fs-xs` 11px (captions, ticks, counts), `--fs-sm` 12.5px (controls, field labels, chart
  labels, chips), `--fs-md` 14px (table rows), `--fs-lg` 16px (prose), `--fs-xl` 20px (sub-headings). Above
  them sit `--fs-metric`, `--fs-section-title` and the hero sizes. No uppercase, tracked labels.
- **Text colour:** the warm ramp only, `--ink`, `--tx`, `--mut` and `--faint`. Descriptions, notes and
  secondary labels are `--mut`; `--faint` is for small captions only (rank numbers, "Higher is better"),
  never for names or full-size text.
- **Section header:** `SectionHeader` (`web/src/ui/Chrome.tsx`): a title, a visible description, and an
  optional aside such as the edition and version fields. The run explorer's page header is the same
  component at `level={1}`. No tooltip headers. Dialog sections use a 14px semibold title, as the charts do.
- **Model and tool names:** `ModelLabel` and `ToolLabel` (`web/src/ui/Labels.tsx`): the name, then its
  effort or version in muted text of the same size. Never "(high)". Text-only contexts (aria labels,
  titles, search) use `modelEffortLabel()`, which follows the same rule.
- **Run outcome:** `StatusChip`: a 24px tinted pill with a dot, in sentence case ("Passed", "Not run").
- **Chart controls:** `.pill` inside `.pill-group`: a 28px outlined toggle, ink when pressed. `.pill.is-primary`
  is the one filled action.
- **Form fields:** a sentence-case label over a 36px control, on both pages.
- **Bars:** `--bar-h` (10px) and `--bar-radius` (2px), shared by the results strip and the leaderboard.

## Deploying

The public site, [appcontrolbench.swmansion.com](https://appcontrolbench.swmansion.com), is built from a
tagged commit of this repository: `npm run build` in `web/`, served as static files. The tag is the
checkpoint the live site corresponds to.

Pushing a release tag deploys it: `.github/workflows/trigger-site.yml` starts the build pipeline with
the tag in `RELEASE_TAG`. A push to `main` rebuilds the staging site the same way, with no tag.

### Releases

A release tag is `v<YYYY>.<MM>.<N>`:

- `<YYYY>.<MM>` is the edition the site opens on, with the month zero-padded so the tag reads like the
  edition's id: edition `2026-12` is released as `v2026.12.*`, and `2027-03` as `v2027.03.*`.
- `<N>` counts the releases of that edition, from 0: `v2026.12.0` launches the December 2026 edition, and a
  later fix, rewording or added cell in it is `v2026.12.1`. The next edition starts again at 0.

The tags are not semantic versions (a padded month is not valid semver), and nothing parses them as one.
Zero-padding keeps them in order when listed as plain text.

The export enforces the rule: `runner/report_data.py` fails the build if `RELEASE_TAG` is malformed or
names an edition other than the one the site opens on. A release build carries its tag in
`BuildManifest.release`, and the footer of every page links it to the tagged tree on GitHub, so a reader
can get from the page to the exact state of the repository it was built from. Any other build has no
release and shows none.

## The `stylized` branch

`stylized` reskins the report as a **1-bit monochrome phosphor CRT terminal**. The look was arrived at by
hard iteration and the rules are firm:

- **1-bit colour + ordered dithering is the technique.** Tones are faked with 2px SVG alpha masks
  (`--dth-25/50/75`), never smooth midtones or alpha fills.
- **One hue per theme, no mixing.** Green phosphor by default; the amber tweak swaps the *whole* tube. Never
  amber-in-green. This is why the semantic green/amber/red verdict colours are gone.
- **Meaning by shape, not colour.** Verdicts are a filled / dithered / hollow square.
- **Sharp, never blurry.** No glow blobs, no bloom.
- **Utilitarian, no posing.** No fake telemetry chrome, no blinking cursors, no decorative glyphs. Only real
  information.
- Glitches are rare, sharp, and JS-random (not a CSS loop); horizontal disturbance is a low-amplitude
  `skewX` shear, not a jerk. `svg { shape-rendering: crispEdges }` so diagonals stair-step.

Fonts (VT323, Share Tech Mono) are embedded from `runner/fonts/` so the pages need no third-party request.

**When syncing `main` into `stylized`,** port the structural changes (e.g. new tweak variables) but **reject
anything that adds a second colour** - including `main`'s per-company brand colours.

Since `main`'s values now all live in `theme.css`, that sync got much cheaper: `stylized` overrides the
*values* (one phosphor hue) and inherits the *structure*. `report.css` should merge clean. Note that
`preview.py`'s live badge no longer carries its own green/amber/red - it reads `--ok`/`--warn`/`--bad`, so
it stops violating the one-hue rule on that branch for free.
