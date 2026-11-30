// What the side panel and the options page say about the connection to MCP
// Connector. Both show it beside the pairing steps, so it can say "above".
import type { ConnectionStatus } from "./worker.ts";

export interface StatusLine {
  readonly ok: boolean;
  readonly text: string;
  /** What helps: the app's download page, or checking again. */
  readonly actions: ReadonlyArray<"releases" | "retry">;
}

export function describeStatus(status: ConnectionStatus): StatusLine {
  switch (status.state) {
    case "connected":
      return {
        ok: true,
        text: `Connected to MCP Connector on port ${status.port}. ${status.tools.length} ${status.tools.length === 1 ? "tool" : "tools"} available.`,
        actions: ["retry"]
      };
    case "not-paired":
      return {
        ok: false,
        text: "Not set up yet: no key is saved. Follow the three steps above.",
        actions: ["releases"]
      };
    case "app-not-running":
      return {
        ok: false,
        text: "MCP Connector is not running, or its MCP server is stopped. Open the app and click Start MCP server on its Agents tab. If you do not have the app yet, install it from its Releases page.",
        actions: ["retry", "releases"]
      };
    case "wrong-key":
      return {
        ok: false,
        text: "MCP Connector refused the browser key. Copy the key again from the app's Web chats tab and paste it above. If web chats are turned off there, create a new key.",
        actions: ["retry"]
      };
    case "not-mcp-connector":
      return {
        ok: false,
        text: `Something is answering on port ${status.port}, but it is not MCP Connector. Check the port above: the app shows it on its Web chats tab.`,
        actions: ["retry"]
      };
    case "timeout":
      return { ok: false, text: "MCP Connector did not answer in time. Check that the app is still open.", actions: ["retry"] };
    case "error":
      return { ok: false, text: `MCP Connector reported a problem: ${status.message}`, actions: ["retry"] };
  }
}

/** The short status in the panel's header: green when connected, amber when the app is not running, grey otherwise. */
export interface StatusPill {
  readonly label: "Checking" | "Connected" | "Not connected" | "App not running";
  readonly tone: "success" | "warning" | "neutral";
}

export function pillFor(status: ConnectionStatus | null): StatusPill {
  if (status === null) return { label: "Checking", tone: "neutral" };
  if (status.state === "connected") return { label: "Connected", tone: "success" };
  if (status.state === "app-not-running") return { label: "App not running", tone: "warning" };
  return { label: "Not connected", tone: "neutral" };
}
