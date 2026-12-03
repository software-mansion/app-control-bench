// The one way each recurring label is drawn, on every page. A model is its name followed by its effort
// in muted text (never "(high)"); a tool is its name followed by its version; a run outcome is one
// status chip. Change the look here and in the `.label-*` / `.chip` rules, not at a call site.
import { ProviderLogo } from "./ProviderLogo";

export function ModelLabel({
  base,
  effort,
  provider,
}: {
  base: string;
  effort?: string | null;
  /** Pass to draw the provider mark before the name; omit where the row already shows it. */
  provider?: string | null;
}) {
  return (
    <span class="label-model">
      {provider !== undefined && <ProviderLogo provider={provider} />}
      <span class="label-name">{base}</span>
      {effort && <span class="label-effort">{effort}</span>}
    </span>
  );
}

export function ToolLabel({ label, version }: { label: string; version?: string | null }) {
  return (
    <span class="label-tool">
      <span class="label-name">{label}</span>
      {version && <span class="label-version">v{version}</span>}
    </span>
  );
}

/** Every state a run cell can be in, across both pages. */
export type RunState =
  | "success"
  | "partial"
  | "fail"
  | "error"
  | "pending"
  | "scoring"
  | "stale"
  | "annulled";

export const STATE_LABEL: Record<RunState, string> = {
  success: "Passed",
  partial: "Partial",
  fail: "Failed",
  error: "Judge error",
  pending: "Not run",
  scoring: "Scoring",
  stale: "Stale",
  annulled: "Annulled",
};

export function StatusChip({ state }: { state: RunState }) {
  return (
    <span class={`chip chip-${state}`}>
      <i aria-hidden="true" />
      {STATE_LABEL[state]}
    </span>
  );
}
