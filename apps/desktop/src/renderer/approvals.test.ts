import type { WorkflowPreview, WorkflowPreviewState } from "@mcp-connector/core";
import { NOTION_PAGE_TARGET as CORE_NOTION_PAGE_TARGET } from "@mcp-connector/core";
import { describe, expect, it } from "vitest";
import {
  formatPayload,
  groupRequests,
  nextAfterDecision,
  NOTION_PAGE_TARGET,
  relativeTime,
  runLabel,
  selectRequest,
  waitingCount,
  whatWillHappen
} from "./approvals";

let counter = 0;
function request(
  status: WorkflowPreviewState["status"],
  source: WorkflowPreview["source"],
  createdAt: string,
  overrides: Partial<WorkflowPreview> = {}
): WorkflowPreviewState {
  counter += 1;
  return {
    status,
    preview: {
      id: `request-${counter}`,
      action: "CREATE",
      target: NOTION_PAGE_TARGET,
      summary: `Request ${counter}`,
      payload: {},
      requiresApproval: true,
      source,
      createdAt,
      ...overrides
    }
  };
}

const ids = (states: readonly WorkflowPreviewState[]) => states.map((state) => state.preview.id);

describe("grouping the open requests", () => {
  const older = request("PREVIEWED", "mcp", "2026-11-28T10:00:00.000Z");
  const newer = request("PREVIEWED", "web", "2026-11-28T11:00:00.000Z");
  const yoursApproved = request("APPROVED", "ui", "2026-11-28T09:00:00.000Z");
  const agentApproved = request("APPROVED", "mcp", "2026-11-28T12:00:00.000Z");
  const states = [older, agentApproved, yoursApproved, newer];

  it("puts what waits for you first, newest at the top, and approved requests that others run after", () => {
    const { waiting, approved } = groupRequests(states);
    expect(ids(waiting)).toEqual(ids([newer, older, yoursApproved]));
    expect(ids(approved)).toEqual(ids([agentApproved]));
  });

  it("counts only what waits for you", () => {
    expect(waitingCount(states)).toBe(3);
    expect(waitingCount([agentApproved])).toBe(0);
    expect(waitingCount([])).toBe(0);
  });

  it("leaves out anything that is no longer open", () => {
    expect(waitingCount([request("EXECUTED", "mcp", "2026-11-28T10:00:00.000Z"), request("REJECTED", "ui", "2026-11-28T10:00:00.000Z")])).toBe(0);
  });

  it("keeps the chosen request selected while it is open, and otherwise picks the newest waiting", () => {
    expect(selectRequest(states, older.preview.id)).toBe(older.preview.id);
    expect(selectRequest(states, agentApproved.preview.id)).toBe(agentApproved.preview.id);
    expect(selectRequest(states, "gone")).toBe(newer.preview.id);
    expect(selectRequest(states, null)).toBe(newer.preview.id);
    expect(selectRequest([agentApproved], null)).toBeNull();
  });

  it("selects the next waiting request after a decision, and none when nothing waits", () => {
    // In list order: newer, older, yoursApproved.
    expect(nextAfterDecision(states, newer.preview.id)).toBe(older.preview.id);
    expect(nextAfterDecision(states, older.preview.id)).toBe(yoursApproved.preview.id);
    expect(nextAfterDecision(states, yoursApproved.preview.id)).toBe(older.preview.id);
    expect(nextAfterDecision(states, agentApproved.preview.id)).toBe(newer.preview.id);
    expect(nextAfterDecision([newer, agentApproved], newer.preview.id)).toBeNull();
  });
});

describe("what a request says", () => {
  it("names the Notion page target exactly as the core does", () => {
    expect(NOTION_PAGE_TARGET).toBe(CORE_NOTION_PAGE_TARGET);
  });

  it("says in one sentence what approving does, and that nothing happens before", () => {
    const cases: Array<[WorkflowPreviewState, string]> = [
      [request("PREVIEWED", "mcp", "2026-11-28T10:00:00.000Z"),
        "If you approve, an agent can create this page in your Notion database once, exactly as shown. Nothing is sent to Notion before you approve."],
      [request("PREVIEWED", "ui", "2026-11-28T10:00:00.000Z"),
        "If you approve, you can then create this page in your Notion database. Nothing is sent to Notion before that."],
      [request("PREVIEWED", "mcp", "2026-11-28T10:00:00.000Z", { action: "CALL", target: "Notes: add_note", payload: { server: "notes", serverName: "Notes", tool: "add_note", arguments: {} } }),
        "If you approve, an agent can run \"add_note\" on Notes once, with exactly these arguments. Nothing runs before you approve."],
      [request("PREVIEWED", "web", "2026-11-28T10:00:00.000Z", { action: "READ", target: "filesystem_read_file", payload: { file: "README.md", tool: "filesystem_read_file", arguments: { path: "README.md" } } }),
        "If you approve, a web chat can make this read once, exactly as shown, and sees what it returns. Nothing is read before you approve."],
      [request("PREVIEWED", "mcp", "2026-11-28T10:00:00.000Z", { action: "DELETE", target: "something" }),
        "If you approve, an agent can do this once, exactly as shown. Nothing happens before you approve."],
      [request("APPROVED", "web", "2026-11-28T10:00:00.000Z"),
        "You approved this. A web chat runs it next, once, exactly as approved; reject it to take your approval back before then."],
      [request("APPROVED", "ui", "2026-11-28T10:00:00.000Z"),
        "You approved this. It runs only when you click \"Create the page in Notion\"."]
    ];
    for (const [state, sentence] of cases) {
      expect(whatWillHappen(state)).toBe(sentence);
      expect(sentence).not.toMatch(/—|–/u);
    }
  });

  it("names the button that runs a request you made", () => {
    expect(runLabel(request("APPROVED", "ui", "2026-11-28T10:00:00.000Z").preview)).toBe("Create the page in Notion");
    expect(runLabel(request("APPROVED", "ui", "2026-11-28T10:00:00.000Z", { action: "UPDATE", target: "x" }).preview)).toBe("Run it now");
  });

  it("shows the arguments without the raw Notion block list", () => {
    expect(formatPayload({ title: "Plan", content: "# Plan\nSteps", notionBlocks: [{ type: "paragraph" }], count: 2 }))
      .toBe("title: Plan\ncontent:\n# Plan\nSteps\ncount: 2");
  });
});

describe("relativeTime", () => {
  const now = Date.parse("2026-11-28T12:00:00.000Z");
  it("says how long ago in a few words", () => {
    expect(relativeTime("2026-11-28T11:59:30.000Z", now)).toBe("just now");
    expect(relativeTime("2026-11-28T11:57:00.000Z", now)).toBe("3 min ago");
    expect(relativeTime("2026-11-28T09:00:00.000Z", now)).toBe("3 h ago");
    expect(relativeTime("2026-11-27T10:00:00.000Z", now)).toBe("yesterday");
    expect(relativeTime("2026-11-20T10:00:00.000Z", now)).toMatch(/20/u);
    // A clock slightly behind the request's is still "just now".
    expect(relativeTime("2026-11-28T12:00:05.000Z", now)).toBe("just now");
    expect(relativeTime("not a date", now)).toBe("");
  });
});
