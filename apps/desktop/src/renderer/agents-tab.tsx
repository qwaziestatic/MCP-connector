// How AI agents on this computer connect: the MCP server, its token and the
// ready-made setups, and the VS Code context listener.
import type { VsCodeContext } from "../security/vscode-context-server";
import type { AgentConfigs } from "../shared/desktop-api";

/** Agents that connect over HTTP, in the order their buttons appear. */
const httpAgents: readonly { readonly key: keyof AgentConfigs; readonly name: string }[] = [
  { key: "claudeCode", name: "Claude Code" },
  { key: "cursor", name: "Cursor" },
  { key: "vsCode", name: "VS Code (Copilot)" },
  { key: "codex", name: "Codex" },
  { key: "geminiCli", name: "Gemini CLI" },
  { key: "windsurf", name: "Windsurf" }
];

interface Listener {
  readonly enabled: boolean;
  readonly url: string | null;
  readonly bearerToken: string | null;
}

export interface AgentsTabProps {
  readonly mcp: Listener;
  readonly vscode: Listener & { readonly latestContext: VsCodeContext | null };
  readonly busy: boolean;
  /** The label of the value just copied, for the button's "Copied" state. */
  readonly copied: string | null;
  readonly onToggleMcp: () => void;
  readonly onCopyAgentConfig: (agent: keyof AgentConfigs) => void;
  readonly onCopy: (label: string, value: string | null) => void;
  readonly confirmingNewToken: boolean;
  readonly onNewToken: () => void;
  readonly onToggleVsCode: () => void;
}

function RunningTag({ running }: { readonly running: boolean }): JSX.Element {
  return <span className={`tag ${running ? "success" : "neutral"}`}>{running ? "Running" : "Stopped"}</span>;
}

function Value({ label, value, copyLabel, copied, onCopy }: {
  readonly label: string;
  readonly value: string | null;
  readonly copyLabel: string;
  readonly copied: string | null;
  readonly onCopy: (label: string, value: string | null) => void;
}): JSX.Element {
  return (
    <div className="value-row">
      <span className="value-label">{label}</span>
      <code>{value}</code>
      <button type="button" className="button" onClick={() => onCopy(copyLabel, value)}>{copied === copyLabel ? "Copied" : "Copy"}</button>
    </div>
  );
}

export function AgentsTab(props: AgentsTabProps): JSX.Element {
  const { mcp, vscode, busy, copied } = props;
  return (
    <div className="page">
      <h1>Agents</h1>
      <p className="page-intro">
        AI agents on this computer, such as Claude Code or Cursor, reach your tools through MCP Connector.
        Anything they ask to change waits in Approvals.
      </p>

      <section className="section">
        <div className="section-heading">
          <h2>Connection for agents</h2>
          <RunningTag running={mcp.enabled} />
        </div>
        <p className="muted">
          It listens only on this computer (127.0.0.1) and every agent needs its token. The address and token stay
          the same after restarts, so you set up each agent once. If it is running when you close the app, it starts
          again next time.
        </p>
        <div className="button-row">
          <button type="button" className={`button ${mcp.enabled ? "" : "primary"}`} onClick={props.onToggleMcp} disabled={busy}>
            {mcp.enabled ? "Stop MCP server" : "Start MCP server"}
          </button>
        </div>

        <h3>Copy the setup for your agent:</h3>
        <div className="button-row">
          {httpAgents.map(({ key, name }) => (
            <button type="button" key={key} className="button" onClick={() => props.onCopyAgentConfig(key)} disabled={mcp.url === null}>
              {copied === key ? "Copied" : name}
            </button>
          ))}
        </div>
        <p className="muted help">
          Claude Code and Gemini CLI: run the copied command in a terminal. Cursor: add the entry to
          ~/.cursor/mcp.json. VS Code: run &quot;MCP: Open User Configuration&quot; and add the entry. Codex: add
          the table to ~/.codex/config.toml. Windsurf: add the entry to its mcp_config.json, from
          Cascade&apos;s MCP settings.
        </p>
        <p className="muted help">
          For agents that only support stdio, copy a setup that starts MCP Connector in stdio mode.
          It passes everything on to this window, so keep the app open with the MCP server running.
        </p>
        <div className="button-row">
          <button type="button" className="button" onClick={() => props.onCopyAgentConfig("claudeCodeStdio")} disabled={mcp.url === null}>
            {copied === "claudeCodeStdio" ? "Copied" : "Copy stdio setup for Claude Code"}
          </button>
          <button type="button" className="button" onClick={() => props.onCopyAgentConfig("stdioJson")} disabled={mcp.url === null}>
            {copied === "stdioJson" ? "Copied" : "Copy stdio JSON"}
          </button>
        </div>
        {mcp.url !== null && (
          <div className="values">
            <Value label="Address" value={mcp.url} copyLabel="endpoint" copied={copied} onCopy={props.onCopy} />
            <Value label="Token" value={mcp.bearerToken} copyLabel="token" copied={copied} onCopy={props.onCopy} />
            <div className="value-row">
              <span className="value-label">New token</span>
              <span className={props.confirmingNewToken ? "warning-text" : "muted"}>
                {props.confirmingNewToken
                  ? "Agents set up with the current token will stop working. Click again to confirm."
                  : "Create a new token if this one was shared by mistake."}
              </span>
              <button type="button" className="button" onClick={props.onNewToken} disabled={busy}>
                {props.confirmingNewToken ? "Confirm new token" : "New token"}
              </button>
            </div>
          </div>
        )}
      </section>

      <section className="section">
        <div className="section-heading">
          <h2>VS Code editor context</h2>
          <RunningTag running={vscode.enabled} />
        </div>
        <p className="muted">
          Lets the MCP Connector VS Code extension share the file you are editing. It listens only on this computer,
          receives cleaned-up editor context, and cannot run anything.
        </p>
        <div className="button-row">
          <button type="button" className={`button ${vscode.enabled ? "" : "primary"}`} onClick={props.onToggleVsCode} disabled={busy}>
            {vscode.enabled ? "Stop listener" : "Start listener"}
          </button>
        </div>
        {vscode.url !== null && (
          <div className="values">
            <Value label="Address" value={vscode.url} copyLabel="vscode-endpoint" copied={copied} onCopy={props.onCopy} />
            <Value label="Token" value={vscode.bearerToken} copyLabel="vscode-token" copied={copied} onCopy={props.onCopy} />
            {vscode.latestContext !== null && <p className="muted">Latest workspace: {vscode.latestContext.workspacePath}</p>}
          </div>
        )}
      </section>
    </div>
  );
}
