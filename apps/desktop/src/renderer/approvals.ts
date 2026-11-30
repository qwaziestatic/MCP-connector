// What the Approvals tab shows, worked out from the open requests. Kept free
// of React so it can be tested on its own.
//
// The open requests are every preview that is waiting for a decision
// (PREVIEWED) or approved but not run yet (APPROVED). Two kinds of approved
// request behave differently:
//   - one you made in this window ("ui") is run by the app itself, so it
//     still needs you: you click a second button to run it;
//   - one an agent or a web chat made is run by them. It needs nothing more
//     from you, but you can still reject it to take your approval back.
import type { WorkflowPreview, WorkflowPreviewState } from "@mcp-connector/core";
import { sourceLabel } from "./audit-description";

/** The target of a Notion page preview; NOTION_PAGE_TARGET in @mcp-connector/core. */
export const NOTION_PAGE_TARGET = "Notion project page";

/** Whether the request is waiting for you: a yes or no, or the run of one you made in the app. */
export function needsYou(state: WorkflowPreviewState): boolean {
  return state.status === "PREVIEWED" || (state.status === "APPROVED" && state.preview.source === "ui");
}

function newestFirst(states: readonly WorkflowPreviewState[]): WorkflowPreviewState[] {
  return [...states].sort((a, b) => b.preview.createdAt.localeCompare(a.preview.createdAt));
}

/** The open requests in the order the list shows them: waiting for you, then approved and waiting to run elsewhere. */
export function groupRequests(states: readonly WorkflowPreviewState[]): {
  readonly waiting: WorkflowPreviewState[];
  readonly approved: WorkflowPreviewState[];
} {
  const open = newestFirst(states.filter((state) => state.status === "PREVIEWED" || state.status === "APPROVED"));
  return { waiting: open.filter(needsYou), approved: open.filter((state) => !needsYou(state)) };
}

/** How many requests wait for you: the number on the Approvals tab and in the window title. */
export function waitingCount(states: readonly WorkflowPreviewState[]): number {
  return groupRequests(states).waiting.length;
}

/** The request to show: the one asked for if it is still open, otherwise the newest one waiting for you. */
export function selectRequest(states: readonly WorkflowPreviewState[], wanted: string | null): string | null {
  const { waiting, approved } = groupRequests(states);
  if (wanted !== null && [...waiting, ...approved].some((state) => state.preview.id === wanted)) return wanted;
  return waiting[0]?.preview.id ?? null;
}

/**
 * The request to show once a decision on `decidedId` is made: the next one
 * waiting for you, from where the decided one was in the list, or none.
 */
export function nextAfterDecision(states: readonly WorkflowPreviewState[], decidedId: string): string | null {
  const { waiting } = groupRequests(states);
  const position = waiting.findIndex((state) => state.preview.id === decidedId);
  const rest = waiting.filter((state) => state.preview.id !== decidedId);
  if (rest.length === 0) return null;
  return rest[Math.min(Math.max(position, 0), rest.length - 1)]!.preview.id;
}

/** "Agent", "Web chat" or "You": who asked, for the list. */
export const requestSource = sourceLabel;

/** "an agent", "a web chat" or "you", for a sentence. */
export function sourceInSentence(source: WorkflowPreview["source"]): string {
  return source === "web" ? "a web chat" : source === "mcp" ? "an agent" : "you";
}

/** How long ago something happened, in a few words. */
export function relativeTime(iso: string, now: number): string {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "";
  const seconds = Math.max(0, Math.round((now - then) / 1000));
  if (seconds < 45) return "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  if (hours < 48) return "yesterday";
  return new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short" }).format(new Date(then));
}

/** The button that runs a request you made in the app, once you approved it. */
export function runLabel(preview: WorkflowPreview): string {
  return preview.action === "CREATE" && preview.target === NOTION_PAGE_TARGET ? "Create the page in Notion" : "Run it now";
}

function isObject(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** One plain sentence: what happens if you approve, or what happens next once you have. */
export function whatWillHappen(state: WorkflowPreviewState): string {
  const { preview, status } = state;
  const who = sourceInSentence(preview.source);
  const Who = who.charAt(0).toUpperCase() + who.slice(1);
  if (status === "APPROVED") {
    return preview.source === "ui"
      ? `You approved this. It runs only when you click "${runLabel(preview)}".`
      : `You approved this. ${Who} runs it next, once, exactly as approved; reject it to take your approval back before then.`;
  }
  if (preview.action === "CREATE" && preview.target === NOTION_PAGE_TARGET) {
    return preview.source === "ui"
      ? "If you approve, you can then create this page in your Notion database. Nothing is sent to Notion before that."
      : `If you approve, ${who} can create this page in your Notion database once, exactly as shown. Nothing is sent to Notion before you approve.`;
  }
  const payload = preview.payload;
  if (preview.action === "CALL" && typeof payload.tool === "string" && typeof payload.serverName === "string") {
    return `If you approve, ${who} can run "${payload.tool}" on ${payload.serverName} once, with exactly these arguments. Nothing runs before you approve.`;
  }
  if (preview.action === "READ" && isObject(payload.arguments)) {
    return `If you approve, ${who} can make this read once, exactly as shown, and sees what it returns. Nothing is read before you approve.`;
  }
  return `If you approve, ${who} can do this once, exactly as shown. Nothing happens before you approve.`;
}

// Notion pages show their readable content; the raw block list that will be
// sent is generated from the same data and is not repeated here.
const hiddenPayloadKeys = new Set(["notionBlocks"]);

/** The request's arguments as text, for "Show details". */
export function formatPayload(payload: Readonly<Record<string, unknown>>): string {
  return Object.entries(payload)
    .filter(([key]) => !hiddenPayloadKeys.has(key))
    .map(([key, value]) => typeof value === "string"
      ? `${key}:${value.includes("\n") ? "\n" : " "}${value}`
      : `${key}: ${JSON.stringify(value, null, 2)}`)
    .join("\n");
}
