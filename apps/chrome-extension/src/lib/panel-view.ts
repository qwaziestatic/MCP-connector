// What the side panel shows, worked out without the DOM so it can be tested:
// which tab opens, what a request is called, and what state it is in, with
// the one button for its next step.
import { isFinished, type RunState } from "./approval.ts";
import type { McpTool } from "./mcp-client.ts";

export type PanelTab = "tools" | "requests" | "connection";

export const PANEL_TABS: ReadonlyArray<{ readonly id: PanelTab; readonly label: string }> = [
  { id: "tools", label: "Tools" },
  { id: "requests", label: "Requests" },
  { id: "connection", label: "Connection" }
];

/**
 * The tab the panel opens on: Connection until it is connected; then Tools
 * until instructions went into this chat, or the chat already has requests;
 * then Requests.
 */
export function defaultTab(input: { readonly connected: boolean; readonly instructionsInserted: boolean; readonly hasRequests: boolean }): PanelTab {
  if (!input.connected) return "connection";
  return input.instructionsInserted || input.hasRequests ? "requests" : "tools";
}

/** The tab a key moves to in the tab bar, or null for any other key. Both ends wrap round. */
export function tabAfterKey(current: PanelTab, key: string): PanelTab | null {
  const index = PANEL_TABS.findIndex((tab) => tab.id === current);
  const last = PANEL_TABS.length - 1;
  switch (key) {
    case "ArrowRight": return PANEL_TABS[index === last ? 0 : index + 1]!.id;
    case "ArrowLeft": return PANEL_TABS[index === 0 ? last : index - 1]!.id;
    case "Home": return PANEL_TABS[0]!.id;
    case "End": return PANEL_TABS[last]!.id;
    default: return null;
  }
}

/** A tool's name in plain words: its title from MCP Connector, or its name with the separators as spaces. */
export function toolLabel(name: string, tools: readonly McpTool[]): string {
  const title = tools.find((tool) => tool.name === name)?.title?.trim();
  if (title !== undefined && title.length > 0) return title;
  const words = name.replace(/[_.-]+/gu, " ").trim();
  return words.length === 0 ? name : `${words.charAt(0).toUpperCase()}${words.slice(1)}`;
}

const MAX_VALUE_LENGTH = 60;
const MAX_SHOWN_ARGUMENTS = 3;

function shortValue(value: unknown): string {
  const text = typeof value === "string" ? value.replace(/\s+/gu, " ") : JSON.stringify(value) ?? String(value);
  return text.length > MAX_VALUE_LENGTH ? `${text.slice(0, MAX_VALUE_LENGTH - 1)}…` : text;
}

/** A request's arguments in one short line; the full JSON is behind "Show details". */
export function summarizeArguments(args: Readonly<Record<string, unknown>>): string {
  const entries = Object.entries(args);
  if (entries.length === 0) return "No arguments";
  const shown = entries.slice(0, MAX_SHOWN_ARGUMENTS).map(([key, value]) => `${key}: ${shortValue(value)}`).join(", ");
  const more = entries.length - MAX_SHOWN_ARGUMENTS;
  return more > 0 ? `${shown}, and ${more} more` : shown;
}

export type CardTone = "neutral" | "success" | "danger";
/** The one button for a request's next step. Run and Put result are never offered together. */
export type NextStep = "run" | "put-result" | "keep-waiting";

export interface CardView {
  readonly label: string;
  readonly tone: CardTone;
  /** A sentence under the state, or null. */
  readonly detail: string | null;
  readonly next: NextStep | null;
  readonly canCopyResult: boolean;
  readonly canDismiss: boolean;
}

export const WAITING_LABEL = "Waiting for your OK in MCP Connector (Approvals tab)";

/**
 * A request's state in words. "Refused" is for a request the extension will
 * not run (a tool not ticked, an invalid request); "Rejected", the desktop
 * app's word, for one you rejected there. `refusal` is why the request may
 * not run, from the checks every request passes, or null. `handedOver` is whether its
 * result was put in the chat box.
 */
export function cardView(state: RunState | null, refusal: string | null, handedOver: boolean): CardView {
  if (state === null) {
    return refusal === null
      ? { label: "Ready to run", tone: "neutral", detail: null, next: "run", canCopyResult: false, canDismiss: true }
      : { label: "Refused", tone: "danger", detail: refusal, next: null, canCopyResult: false, canDismiss: true };
  }
  const finished = isFinished(state);
  if (finished && handedOver) {
    return { label: "Put in chat", tone: "neutral", detail: null, next: null, canCopyResult: true, canDismiss: true };
  }
  switch (state.phase) {
    case "calling":
      return { label: "Running", tone: "neutral", detail: "Asking MCP Connector…", next: null, canCopyResult: false, canDismiss: false };
    case "waiting":
      return { label: WAITING_LABEL, tone: "neutral", detail: null, next: null, canCopyResult: false, canDismiss: false };
    case "paused":
      return {
        label: WAITING_LABEL,
        tone: "neutral",
        detail: "It still waits in the app, but this panel stopped checking.",
        next: "keep-waiting",
        canCopyResult: false,
        canDismiss: false
      };
    case "executing":
      return { label: "Running", tone: "neutral", detail: "Approved. Running it now…", next: null, canCopyResult: false, canDismiss: false };
    case "done":
      return state.isError
        ? { label: "Failed", tone: "danger", detail: "The tool reported an error.", next: "put-result", canCopyResult: true, canDismiss: true }
        : { label: "Done", tone: "success", detail: null, next: "put-result", canCopyResult: true, canDismiss: true };
    case "rejected":
      return {
        label: "Rejected",
        tone: "danger",
        detail: "You rejected this request in MCP Connector. Nothing ran.",
        next: "put-result",
        canCopyResult: true,
        canDismiss: true
      };
    case "failed":
      return { label: "Failed", tone: "danger", detail: state.message, next: "put-result", canCopyResult: true, canDismiss: true };
  }
}
