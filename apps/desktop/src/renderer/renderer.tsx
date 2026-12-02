// The window: a rail of tabs on the left and the selected tab's content on
// the right. Each tab's content is in its own file; the state they share, and
// every call to the main process, live here, as they did when the window was
// one long page.
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import type { AuditRecord, WorkflowPreviewState, WorkspaceSnapshot } from "@mcp-connector/core";
import type { VsCodeContext } from "../security/vscode-context-server";
import type { AgentConfigs } from "../shared/desktop-api";
import { ActivityTab, type StatusFilter } from "./activity-tab";
import { AgentsTab } from "./agents-tab";
import { nextAfterDecision, selectRequest, waitingCount } from "./approvals";
import { ApprovalsTab } from "./approvals-tab";
import { latestOnly } from "./latest";
import { ConnectionsCard, ipcErrorMessage } from "./connections-card";
import { ExternalServersCard } from "./external-servers-card";
import {
  ActivityIcon,
  AgentsIcon,
  AppsIcon,
  ApprovalsIcon,
  CloseIcon,
  SettingsIcon,
  WebChatsIcon,
  WorkspaceIcon
} from "./icons";
import { SettingsTab, type UpdaterStatus } from "./settings-tab";
import { readLastTab, saveLastTab, startTab, tabAfterKey, TABS, type TabId } from "./tabs";
import { WebChatsTab } from "./web-chats-tab";
import { WorkspaceTab } from "./workspace-tab";
import logo from "./logo.png";
import "./styles.css";
import "./motion.css";

const TAB_ICONS: Readonly<Record<TabId, () => JSX.Element>> = {
  approvals: ApprovalsIcon,
  activity: ActivityIcon,
  workspace: WorkspaceIcon,
  agents: AgentsIcon,
  "web-chats": WebChatsIcon,
  apps: AppsIcon,
  settings: SettingsIcon
};

/** localStorage, or undefined where the page may not use it. */
function tabStorage(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

interface McpStatus {
  readonly enabled: boolean;
  readonly url: string | null;
  readonly bearerToken: string | null;
}

interface VsCodeStatus extends McpStatus {
  readonly latestContext: VsCodeContext | null;
}

/** "How long ago" moves on while the window is open. */
const CLOCK_INTERVAL_MS = 30_000;

export function App(): JSX.Element {
  const [tab, setTab] = useState<TabId>(() => readLastTab(tabStorage()));
  const tabButtons = useRef(new Map<TabId, HTMLButtonElement>());
  const startTabChosen = useRef(false);
  const [now, setNow] = useState(() => Date.now());

  const [workspacePath, setWorkspacePath] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<WorkspaceSnapshot | null>(null);
  const [pendingPreviews, setPendingPreviews] = useState<readonly WorkflowPreviewState[]>([]);
  const [selectedRequest, setSelectedRequest] = useState<string | null>(null);
  const [auditRecords, setAuditRecords] = useState<readonly AuditRecord[]>([]);
  const [auditSearch, setAuditSearch] = useState("");
  const [auditStatus, setAuditStatus] = useState<StatusFilter>("ALL");
  const [expandedAuditId, setExpandedAuditId] = useState<string | null>(null);
  const [mcpStatus, setMcpStatus] = useState<McpStatus>({ enabled: false, url: null, bearerToken: null });
  const [confirmingNewToken, setConfirmingNewToken] = useState(false);
  const [vscodeStatus, setVscodeStatus] = useState<VsCodeStatus>({ enabled: false, url: null, bearerToken: null, latestContext: null });
  const [updaterStatus, setUpdaterStatus] = useState<UpdaterStatus>({
    enabled: false,
    phase: "disabled",
    currentVersion: "unknown",
    availableVersion: null,
    downloadedVersion: null,
    progressPercent: null,
    lastCheckedAt: null,
    message: null
  });
  const [version, setVersion] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  // Hidden until the connector list says this copy can sign in to Notion.
  const [notionSignInAvailable, setNotionSignInAvailable] = useState(false);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // These are loaded from several places (a tab opening, a change in the main
  // process, a button), so only the newest answer is shown.
  const [applyAudit] = useState(() => latestOnly<readonly AuditRecord[]>(setAuditRecords));
  const [applyMcp] = useState(() => latestOnly<McpStatus>(setMcpStatus));
  const [applyVscode] = useState(() => latestOnly<VsCodeStatus>(setVscodeStatus));

  const waiting = waitingCount(pendingPreviews);

  /** Opens a tab. Only a tab the user picks is remembered for the next start. */
  const openTab = (next: TabId, options: { readonly remember: boolean }): void => {
    setTab(next);
    if (options.remember) saveLastTab(tabStorage(), next);
  };

  const refreshAudit = (): Promise<void> => applyAudit(window.desktopApi.workflow.listAuditRecords());

  const refreshListeners = (): Promise<void> => Promise.all([
    applyMcp(window.desktopApi.mcp.getStatus()),
    applyVscode(window.desktopApi.vscode.getStatus())
  ]).then(() => undefined);

  const refreshPending = async (): Promise<void> => {
    setPendingPreviews(await window.desktopApi.workflow.listPending());
  };

  useEffect(() => {
    void Promise.all([
      refreshAudit(),
      window.desktopApi.workflow.listPending().then((states) => {
        setPendingPreviews(states);
        // At start: Approvals if anything waits, otherwise the tab open last time.
        if (!startTabChosen.current) {
          startTabChosen.current = true;
          setTab((current) => startTab(waitingCount(states), current));
        }
      }),
      refreshListeners(),
      window.desktopApi.updater.getStatus().then(setUpdaterStatus),
      window.desktopApi.app.getVersion().then(setVersion),
      window.desktopApi.app.getStartupProblems().then((problems) => {
        if (problems.length > 0) setError(problems.join(" "));
      })
    ]).catch((cause: unknown) => {
      setError(ipcErrorMessage(cause, "Unable to load the activity history."));
    });
  }, []);

  useEffect(() => window.desktopApi.workflow.subscribe((states) => {
    setPendingPreviews(states);
    // A request that is made, decided or run is also a new line in Activity,
    // whoever made it. A failure here is reported when Activity next opens.
    void refreshAudit().catch(() => undefined);
  }), []);

  // A tab shows what is true when it opens, not what was true at start:
  // agents and web chats make requests, and listeners can stop, while it is closed.
  useEffect(() => {
    if (tab === "activity") {
      void refreshAudit().catch((cause: unknown) => setError(ipcErrorMessage(cause, "Unable to load the activity history.")));
    }
    if (tab === "agents" || tab === "web-chats") {
      void refreshListeners().catch((cause: unknown) => {
        setError(ipcErrorMessage(cause, "Unable to load the status of the MCP server and the VS Code listener."));
      });
    }
  }, [tab]);

  // A click on a desktop notification opens that request.
  useEffect(() => window.desktopApi.workflow.onShowRequest((previewId) => {
    openTab("approvals", { remember: false });
    setSelectedRequest(previewId);
  }), []);

  // Keep a request selected: the one chosen while it is open, otherwise the newest waiting.
  useEffect(() => {
    setSelectedRequest((current) => selectRequest(pendingPreviews, current));
  }, [pendingPreviews]);

  useEffect(() => {
    document.title = waiting > 0 ? `(${waiting}) MCP Connector` : "MCP Connector";
  }, [waiting]);

  useEffect(() => {
    const clock = window.setInterval(() => setNow(Date.now()), CLOCK_INTERVAL_MS);
    return () => window.clearInterval(clock);
  }, []);

  useEffect(() => {
    void window.desktopApi.connectors.list()
      .then((connectors) => setNotionSignInAvailable(connectors.some((connector) => connector.id === "notion" && connector.signInAvailable)))
      // The Apps tab reports a failure to load the connectors.
      .catch(() => undefined);
  }, []);

  // Show the workspace remembered from an earlier session.
  useEffect(() => {
    void (async () => {
      const selectedPath = await window.desktopApi.filesystem.getSelectedWorkspace();
      if (selectedPath === null) return;
      setWorkspacePath(selectedPath);
      setSnapshot(await window.desktopApi.filesystem.inspectWorkspace(selectedPath));
    })().catch((cause: unknown) => {
      setError(ipcErrorMessage(cause, "Unable to inspect the saved workspace."));
    });
  }, []);

  useEffect(() => {
    if (updaterStatus.phase !== "checking" && updaterStatus.phase !== "downloading") {
      return;
    }

    const poll = window.setInterval(() => {
      void window.desktopApi.updater.getStatus().then(setUpdaterStatus).catch(() => undefined);
    }, 1000);
    return () => window.clearInterval(poll);
  }, [updaterStatus.phase]);

  const chooseWorkspace = async (): Promise<void> => {
    setError(null);
    const selectedPath = await window.desktopApi.filesystem.chooseWorkspace();
    if (selectedPath === null) return;

    setBusy(true);
    try {
      const nextSnapshot = await window.desktopApi.filesystem.inspectWorkspace(selectedPath);
      setWorkspacePath(selectedPath);
      setSnapshot(nextSnapshot);
    } catch (cause: unknown) {
      setError(ipcErrorMessage(cause, "Unable to inspect workspace."));
    } finally {
      setBusy(false);
    }
  };

  const createNotionPreview = async (): Promise<void> => {
    if (snapshot === null || workspacePath === null) return;

    setError(null);
    setBusy(true);
    try {
      const preview = await window.desktopApi.workflow.createNotionPagePreview(
        workspacePath.split(/[\\/]/u).filter((part) => part.length > 0).pop() ?? "Project",
        snapshot.readme ?? "No README was found for this workspace."
      );
      await refreshPending();
      await refreshAudit();
      // It waits in Approvals, like any other request.
      setSelectedRequest(preview.id);
      openTab("approvals", { remember: false });
    } catch (cause: unknown) {
      setError(ipcErrorMessage(cause, "Unable to create preview."));
    } finally {
      setBusy(false);
    }
  };

  /** Approves, rejects or runs a request, then shows the next one waiting. */
  const decide = async (state: WorkflowPreviewState, decision: "approve" | "reject" | "run"): Promise<void> => {
    const id = state.preview.id;
    const fallback = decision === "run" ? "Unable to execute approved action." : "Unable to record approval decision.";
    setError(null);
    setBusy(true);
    try {
      if (decision === "approve") await window.desktopApi.workflow.approve(id);
      else if (decision === "reject") await window.desktopApi.workflow.reject(id);
      else await window.desktopApi.workflow.executeApproved(id);
      // A request you made here still needs you once approved: it stays selected for its run.
      const stays = decision === "approve" && state.preview.source === "ui";
      if (!stays) setSelectedRequest(nextAfterDecision(pendingPreviews, id));
      await refreshPending();
      await refreshAudit();
    } catch (cause: unknown) {
      setError(ipcErrorMessage(cause, fallback));
      await refreshPending().catch(() => undefined);
    } finally {
      setBusy(false);
    }
  };

  const updateMcp = async (enabled: boolean): Promise<void> => {
    setError(null);
    setBusy(true);
    try {
      await applyMcp(enabled ? window.desktopApi.mcp.stop() : window.desktopApi.mcp.start());
    } catch (cause: unknown) {
      setError(ipcErrorMessage(cause, "Unable to update MCP server."));
    } finally {
      setBusy(false);
    }
  };

  const copyValue = async (label: string, value: string | null): Promise<void> => {
    if (value === null) return;
    await navigator.clipboard.writeText(value);
    setCopied(label);
    window.setTimeout(() => setCopied(null), 1800);
  };

  const copyAgentConfig = async (agent: keyof AgentConfigs): Promise<void> => {
    setError(null);
    try {
      const configs = await window.desktopApi.mcp.getAgentConfigs();
      const config = configs[agent];
      if (config === null) {
        throw new Error("Stdio setup is only available in the installed app.");
      }
      await copyValue(agent, config);
    } catch (cause: unknown) {
      setError(ipcErrorMessage(cause, "Unable to build the agent setup."));
    }
  };

  // Two clicks, so a stray click cannot disconnect every agent that is set up.
  const regenerateMcpToken = async (): Promise<void> => {
    if (!confirmingNewToken) {
      setConfirmingNewToken(true);
      return;
    }
    setConfirmingNewToken(false);
    setError(null);
    setBusy(true);
    try {
      await applyMcp(window.desktopApi.mcp.regenerateToken());
    } catch (cause: unknown) {
      setError(ipcErrorMessage(cause, "Unable to create a new token."));
    } finally {
      setBusy(false);
    }
  };

  const updateVscode = async (enabled: boolean): Promise<void> => {
    setError(null);
    setBusy(true);
    try {
      await applyVscode(enabled ? window.desktopApi.vscode.stop() : window.desktopApi.vscode.start());
    } catch (cause: unknown) {
      setError(ipcErrorMessage(cause, "Unable to update VS Code listener."));
    } finally {
      setBusy(false);
    }
  };

  const updaterAction = async (action: () => Promise<UpdaterStatus>, fallback: string): Promise<void> => {
    setError(null);
    setBusy(true);
    try {
      setUpdaterStatus(await action());
      setUpdaterStatus(await window.desktopApi.updater.getStatus());
    } catch (cause: unknown) {
      setError(ipcErrorMessage(cause, fallback));
    } finally {
      setBusy(false);
    }
  };

  const quitAndInstallUpdate = async (): Promise<void> => {
    setError(null);
    setBusy(true);
    try {
      await window.desktopApi.updater.quitAndInstall();
    } catch (cause: unknown) {
      setError(ipcErrorMessage(cause, "Unable to install update."));
    } finally {
      setBusy(false);
    }
  };

  /** Arrow keys, Home and End move between tabs; the tab under focus opens. */
  const onRailKey = (event: KeyboardEvent<HTMLDivElement>): void => {
    const next = tabAfterKey(tab, event.key);
    if (next === null) return;
    event.preventDefault();
    openTab(next, { remember: true });
    tabButtons.current.get(next)?.focus();
  };

  const renderTab = (id: TabId): JSX.Element => {
    const Icon = TAB_ICONS[id];
    const label = TABS.find((candidate) => candidate.id === id)!.label;
    const selected = tab === id;
    const count = id === "approvals" && waiting > 0 ? waiting : 0;
    return (
      <button
        key={id}
        ref={(element) => {
          if (element === null) tabButtons.current.delete(id);
          else tabButtons.current.set(id, element);
        }}
        type="button"
        role="tab"
        id={`tab-${id}`}
        className="rail-tab"
        aria-selected={selected}
        aria-controls="tab-panel"
        tabIndex={selected ? 0 : -1}
        onClick={() => openTab(id, { remember: true })}
      >
        <span className="rail-icon">
          <Icon />
          {count > 0 && (
            <span className="count-badge" aria-label={`${count} waiting`}>{count > 99 ? "99+" : count}</span>
          )}
        </span>
        <span className="rail-label">{label}</span>
      </button>
    );
  };

  return (
    <div className="app">
      <div className="rail" role="tablist" aria-label="MCP Connector" aria-orientation="vertical" onKeyDown={onRailKey}>
        <img className="app-logo" src={logo} alt="" aria-hidden="true" width={32} height={32} draggable={false} />
        {TABS.filter((candidate) => candidate.id !== "settings").map((candidate) => renderTab(candidate.id))}
        <span className="rail-spacer" />
        {renderTab("settings")}
      </div>

      <main className="content">
        {error !== null && (
          <div className="alert" role="alert">
            <p>{error}</p>
            <button type="button" className="icon-button" aria-label="Dismiss this message" onClick={() => setError(null)}>
              <CloseIcon />
            </button>
          </div>
        )}
        <div
          className={`tab-panel${tab === "approvals" ? " fill" : ""}`}
          id="tab-panel"
          role="tabpanel"
          aria-labelledby={`tab-${tab}`}
        >
          {tab === "approvals" && (
            <ApprovalsTab
              states={pendingPreviews}
              selectedId={selectedRequest}
              onSelect={setSelectedRequest}
              onApprove={(state) => void decide(state, "approve")}
              onReject={(state) => void decide(state, "reject")}
              onRun={(state) => void decide(state, "run")}
              busy={busy}
              now={now}
            />
          )}
          {tab === "activity" && (
            <ActivityTab
              records={auditRecords}
              search={auditSearch}
              onSearch={setAuditSearch}
              status={auditStatus}
              onStatus={setAuditStatus}
              expandedId={expandedAuditId}
              onExpand={setExpandedAuditId}
              onRefresh={() => void refreshAudit().catch((cause: unknown) => setError(ipcErrorMessage(cause, "Unable to load the activity history.")))}
              busy={busy}
            />
          )}
          {tab === "workspace" && (
            <WorkspaceTab
              workspacePath={workspacePath}
              snapshot={snapshot}
              busy={busy}
              onChoose={() => void chooseWorkspace()}
              notionSignInAvailable={notionSignInAvailable}
              onPreviewNotionPage={() => void createNotionPreview()}
            />
          )}
          {tab === "agents" && (
            <AgentsTab
              mcp={mcpStatus}
              vscode={vscodeStatus}
              busy={busy}
              copied={copied}
              onToggleMcp={() => void updateMcp(mcpStatus.enabled)}
              onCopyAgentConfig={(agent) => void copyAgentConfig(agent)}
              onCopy={(label, value) => void copyValue(label, value)}
              confirmingNewToken={confirmingNewToken}
              onNewToken={() => void regenerateMcpToken()}
              onToggleVsCode={() => void updateVscode(vscodeStatus.enabled)}
            />
          )}
          {tab === "web-chats" && (
            <WebChatsTab
              onError={setError}
              copyText={async (label, value) => copyValue(label, value)}
              copied={copied}
              mcp={mcpStatus}
            />
          )}
          {tab === "apps" && (
            <div className="page">
              <h1>Apps</h1>
              <p className="page-intro">
                Services and other MCP servers that agents can use through MCP Connector. Whatever they ask to change
                still waits for your approval.
              </p>
              <ConnectionsCard
                onError={setError}
                copyText={async (label, value) => copyValue(label, value)}
                copied={copied}
              />
              <ExternalServersCard onError={setError} />
            </div>
          )}
          {tab === "settings" && (
            <SettingsTab
              version={version}
              updater={updaterStatus}
              busy={busy}
              onCheck={() => void updaterAction(() => window.desktopApi.updater.check(), "Unable to check for updates.")}
              onDownload={() => void updaterAction(() => window.desktopApi.updater.download(), "Unable to download update.")}
              onInstall={() => void quitAndInstallUpdate()}
              onOpenLogs={() => void window.desktopApi.app.openLogsFolder().catch((cause: unknown) => {
                setError(ipcErrorMessage(cause, "Unable to open the logs folder."));
              })}
            />
          )}
        </div>
      </main>
    </div>
  );
}
