// Page chrome shared by the report and the explorer: the header nav, the section header and the
// site footer.
import type { ComponentChildren } from "preact";

import type { BuildManifest, Provenance } from "../shared/contract";
import { pageHref } from "../shared/editions";
import { GithubMark } from "./GithubMark";

export const REPO_URL =
  "https://github.com/software-mansion/app-control-bench";

/**
 * The pages are separate files, so the current one is marked rather than routed to. Same markup on
 * all of them - only the report has a dark hero behind it, so `site-nav--inverted` flips the color
 * tokens (cream-on-dark -> ink-on-light) elsewhere without touching sizing/layout.
 */
export function Nav({
  page,
  manifest,
}: {
  page: "report" | "explorer" | "telemetry";
  /** Carries the edition, so the links stay inside the edition the reader is looking at. */
  manifest: BuildManifest;
}) {
  return (
    <header
      class={
        page === "report"
          ? "site-nav site-nav--benchmark"
          : "site-nav site-nav--benchmark site-nav--inverted"
      }
    >
      <div class="nav-brand-group">
        <a class="nav-wordmark" href={pageHref(manifest, "report")}>
          AppControlBench
        </a>
      </div>
      <div class="nav-links">
        <a
          href={pageHref(manifest, "report")}
          class={page === "report" ? "nav-link is-active" : "nav-link"}
          aria-current={page === "report" ? "page" : undefined}
        >
          Report
        </a>
        <a
          href={pageHref(manifest, "explorer")}
          class={page === "explorer" ? "nav-link is-active" : "nav-link"}
          aria-current={page === "explorer" ? "page" : undefined}
        >
          Run explorer
        </a>
        {/* Telemetry is internal: publish.yaml drops web/index-telemetry.html from the public
            environment, so the link must not appear on a site that has no such page. __HAS_TELEMETRY__
            is a build-time literal off that same file, so the public bundle drops this branch. */}
        {__HAS_TELEMETRY__ && (
          <a
            href={pageHref(manifest, "telemetry")}
            class={page === "telemetry" ? "nav-link is-active" : "nav-link"}
            aria-current={page === "telemetry" ? "page" : undefined}
          >
            Telemetry
          </a>
        )}
        <a
          href={REPO_URL}
          class="nav-link nav-github"
          target="_blank"
          rel="noopener"
          aria-label="GitHub repository"
        >
          <GithubMark />
        </a>
      </div>
    </header>
  );
}

/**
 * The one section header on every page: the title, a visible description under it, and an optional
 * aside (a control or version bar) on the right. No tooltips: every section says what it shows.
 */
export function SectionHeader({
  title,
  id,
  titleId,
  children,
  aside,
  level = 2,
}: {
  title: string;
  /** 1 where the section is the page (the run explorer), 2 inside the report. */
  level?: 1 | 2;
  id?: string;
  titleId?: string;
  children?: ComponentChildren;
  aside?: ComponentChildren;
}) {
  return (
    <header class="section-intro" id={id}>
      <div>
        {level === 1 ? <h1 id={titleId}>{title}</h1> : <h2 id={titleId}>{title}</h2>}
        {children ? <p>{children}</p> : null}
      </div>
      {aside}
    </header>
  );
}

/** "bluesky v1.122.0 (7f5dd40)", the commit linking to GitHub. */
function AppVersion({
  info,
}: {
  info: { version?: string; commit?: string; repo?: string };
}) {
  const short = info.commit?.slice(0, 7);
  return (
    <>
      {info.version && <span>v{info.version}</span>}
      {short &&
        (info.repo ? (
          <a
            class="footer-link footer-commit"
            href={`https://github.com/${info.repo}/commit/${info.commit}`}
            target="_blank"
            rel="noopener"
          >
            {short}
          </a>
        ) : (
          <span class="footer-commit">{short}</span>
        ))}
    </>
  );
}

/**
 * The export's one-line edition and judge summaries ("edition X · harness Y · OpenCode Z",
 * "judge M vision · iOS Simulator", both written by runner/report_data.py), split into labelled facts.
 */
function summaryFacts(provenance: Provenance): [string, string][] {
  const parts = [
    ...(provenance.editionLine?.split(" · ") ?? []),
    ...provenance.judgeLine.split(" · "),
  ];
  return parts.map((part): [string, string] => {
    const [, word, rest] = /^(\S+) (.+)$/.exec(part) ?? [];
    if (word === "edition") return ["Edition", rest];
    if (word === "harness") return ["Harness", rest];
    if (word === "judge") return ["Judge", rest.replace(/ vision$/, "")];
    if (word === "OpenCode") return ["Agent", part];
    if (/simulator/i.test(part)) return ["Device", part];
    return ["Note", part];
  });
}

export function ReportFooter({
  provenance,
  release,
}: {
  provenance: Provenance;
  /** The build's release tag (`BuildManifest.release`), linked to the commit it names. */
  release?: string;
}) {
  // Every version of a toolkit the export carries, not just the one the page opens on: the footer is
  // provenance, so it states what the data covers rather than what is currently on screen.
  const tools = Object.entries(provenance.toolVersions);
  const apps = Object.entries(provenance.appVersions).filter(
    ([, info]) => info.version || info.commit,
  );
  return (
    <footer class="site-footer">
      <dl class="provenance">
        {summaryFacts(provenance).map(([label, value]) => (
          <div key={label + value}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
        {tools.length > 0 && (
          <div>
            <dt>Tools</dt>
            {tools.map(([tool, versions]) => (
              <dd key={tool}>
                {tool} <span>{versions.map((v) => `v${v}`).join(", ")}</span>
              </dd>
            ))}
          </div>
        )}
        {apps.length > 0 && (
          <div>
            <dt>Apps</dt>
            {apps.map(([app, info]) => (
              <dd key={app}>
                {app} <AppVersion info={info} />
              </dd>
            ))}
          </div>
        )}
      </dl>
      <div class="footer-base">
        <span>
          Generated {provenance.generatedAt}
          {release && (
            <>
              {" from "}
              <a
                class="footer-link"
                href={`${REPO_URL}/tree/${encodeURIComponent(release)}`}
                target="_blank"
                rel="noopener"
              >
                {release}
              </a>
            </>
          )}
        </span>
        <a
          class="footer-link"
          href="https://swmansion.com/privacy/policy"
          target="_blank"
          rel="noopener"
        >
          Privacy policy
        </a>
      </div>
    </footer>
  );
}
