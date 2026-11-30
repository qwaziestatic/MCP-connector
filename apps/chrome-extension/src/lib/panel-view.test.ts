import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { INITIAL_STATE, type RunState } from "./approval.ts";
import { pillFor } from "./status.ts";
import { cardView, defaultTab, summarizeArguments, tabAfterKey, toolLabel, WAITING_LABEL } from "./panel-view.ts";

describe("the panel's tabs", () => {
  it("opens on Connection until connected, then Tools, then Requests once instructions went in or requests exist", () => {
    assert.equal(defaultTab({ connected: false, instructionsInserted: true, hasRequests: true }), "connection");
    assert.equal(defaultTab({ connected: true, instructionsInserted: false, hasRequests: false }), "tools");
    assert.equal(defaultTab({ connected: true, instructionsInserted: true, hasRequests: false }), "requests");
    assert.equal(defaultTab({ connected: true, instructionsInserted: false, hasRequests: true }), "requests");
  });

  it("moves with the left and right arrows, Home and End, and ignores other keys", () => {
    assert.equal(tabAfterKey("tools", "ArrowRight"), "requests");
    assert.equal(tabAfterKey("connection", "ArrowRight"), "tools");
    assert.equal(tabAfterKey("tools", "ArrowLeft"), "connection");
    assert.equal(tabAfterKey("requests", "Home"), "tools");
    assert.equal(tabAfterKey("tools", "End"), "connection");
    for (const key of ["Enter", " ", "r", "ArrowDown"]) assert.equal(tabAfterKey("requests", key), null);
  });
});

describe("the status pill", () => {
  it("is green when connected, amber when the app is not running, and grey otherwise", () => {
    assert.deepEqual(pillFor({ state: "connected", port: 47820, tools: [] }), { label: "Connected", tone: "success" });
    assert.deepEqual(pillFor({ state: "app-not-running", port: 47820 }), { label: "App not running", tone: "warning" });
    for (const state of ["not-paired", "wrong-key", "not-mcp-connector", "timeout"] as const) {
      assert.deepEqual(pillFor({ state, port: 47820 }), { label: "Not connected", tone: "neutral" });
    }
    assert.deepEqual(pillFor({ state: "error", port: 47820, message: "x" }), { label: "Not connected", tone: "neutral" });
    assert.deepEqual(pillFor(null), { label: "Checking", tone: "neutral" });
  });
});

describe("what a request is called", () => {
  const tools = [{ name: "filesystem_read_file", title: "Read a file" }, { name: "notes__add_note" }];

  it("uses the tool's title, or its name in words", () => {
    assert.equal(toolLabel("filesystem_read_file", tools), "Read a file");
    assert.equal(toolLabel("notes__add_note", tools), "Notes add note");
    assert.equal(toolLabel("not-offered.any_more", tools), "Not offered any more");
    assert.equal(toolLabel("___", tools), "___");
  });

  it("sums up the arguments in a line, and cuts long values", () => {
    assert.equal(summarizeArguments({}), "No arguments");
    assert.equal(summarizeArguments({ path: "docs/plan.md", limit: 20 }), "path: docs/plan.md, limit: 20");
    assert.equal(summarizeArguments({ a: 1, b: [1, 2], c: { d: true }, e: null }), 'a: 1, b: [1,2], c: {"d":true}, and 1 more');
    const long = summarizeArguments({ text: `${"x".repeat(100)}\nmore` });
    assert.equal(long, `text: ${"x".repeat(59)}…`);
  });
});

describe("a request's state", () => {
  const states: Array<RunState | null> = [
    null,
    INITIAL_STATE,
    { phase: "waiting", previewId: "p", summary: "s", polls: 0, failures: 0 },
    { phase: "paused", previewId: "p", summary: "s" },
    { phase: "executing", previewId: "p", summary: "s" },
    { phase: "done", text: "ok", isError: false },
    { phase: "done", text: "bad", isError: true },
    { phase: "rejected" },
    { phase: "failed", message: "MCP Connector stopped answering." }
  ];

  it("names each state in words, with one next step", () => {
    assert.deepEqual(states.map((state) => [cardView(state, null, false).label, cardView(state, null, false).next]), [
      ["Ready to run", "run"],
      ["Running", null],
      [WAITING_LABEL, null],
      [WAITING_LABEL, "keep-waiting"],
      ["Running", null],
      ["Done", "put-result"],
      ["Failed", "put-result"],
      ["Rejected", "put-result"],
      ["Failed", "put-result"]
    ]);
    assert.equal(WAITING_LABEL, "Waiting for your OK in MCP Connector (Approvals tab)");
  });

  it("refuses a request that may not run, without a Run button", () => {
    const view = cardView(null, '"x" is not ticked for this chat.', false);
    assert.deepEqual([view.label, view.tone, view.detail, view.next], ["Refused", "danger", '"x" is not ticked for this chat.', null]);
  });

  it("says Put in chat once the result is in the chat box, and offers no further step", () => {
    for (const state of states.slice(5)) {
      const view = cardView(state, null, true);
      assert.deepEqual([view.label, view.next, view.canCopyResult], ["Put in chat", null, true]);
    }
  });

  it("is green only when done, and red only when refused, rejected or failed", () => {
    for (const state of states) {
      for (const handed of [false, true]) {
        const view = cardView(state, null, handed);
        if (view.tone === "success") assert.equal(view.label, "Done");
        if (view.tone === "danger") assert.ok(["Refused", "Rejected", "Failed"].includes(view.label), view.label);
      }
    }
  });

  it("lets a request be dismissed only before it runs or once it is finished", () => {
    assert.deepEqual(states.map((state) => cardView(state, null, false).canDismiss), [true, false, false, false, false, true, true, true, true]);
  });

  it("uses no dashes in its words", () => {
    for (const state of states) {
      const view = cardView(state, null, false);
      assert.doesNotMatch(`${view.label} ${view.detail ?? ""}`, /[–—]/u);
    }
  });
});
