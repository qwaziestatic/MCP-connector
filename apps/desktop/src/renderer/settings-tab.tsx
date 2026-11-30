// App updates, the app's version, and its log.
import type { DesktopApi } from "../shared/desktop-api";

export type UpdaterStatus = Awaited<ReturnType<DesktopApi["updater"]["getStatus"]>>;

export interface SettingsTabProps {
  readonly version: string | null;
  readonly updater: UpdaterStatus;
  readonly busy: boolean;
  readonly onCheck: () => void;
  readonly onDownload: () => void;
  readonly onInstall: () => void;
  readonly onOpenLogs: () => void;
}

/** The updater's state in plain words. */
const PHASE_LABELS: Readonly<Record<UpdaterStatus["phase"], string>> = {
  disabled: "Turned off",
  idle: "Not checked yet",
  checking: "Checking",
  available: "Update available",
  unavailable: "Up to date",
  downloading: "Downloading",
  downloaded: "Ready to install",
  error: "Problem"
};

function formatDate(value: string): string {
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

export function SettingsTab(props: SettingsTabProps): JSX.Element {
  const { updater, busy } = props;
  const tone = updater.phase === "available" || updater.phase === "downloaded"
    ? "success"
    : updater.phase === "error" ? "danger" : "neutral";
  return (
    <div className="page">
      <h1>Settings</h1>

      <section className="section">
        <div className="section-heading">
          <h2>Updates</h2>
          <span className={`tag ${tone}`}>{PHASE_LABELS[updater.phase] ?? updater.phase}</span>
        </div>
        <p className="muted">
          You have version {updater.currentVersion}. Updates never install on their own: you choose when to check,
          download and install.
        </p>
        {updater.lastCheckedAt !== null && <p className="muted">Last checked: {formatDate(updater.lastCheckedAt)}</p>}
        {updater.message !== null && <p className="muted">{updater.message}</p>}
        {updater.progressPercent !== null && <p className="muted">Downloaded: {updater.progressPercent.toFixed(1)}%</p>}
        <div className="button-row">
          <button type="button" className="button" onClick={props.onCheck} disabled={busy || !updater.enabled}>Check for updates</button>
          <button type="button" className="button" onClick={props.onDownload} disabled={busy || updater.phase !== "available"}>Download update</button>
          <button type="button" className="button primary" onClick={props.onInstall} disabled={busy || updater.phase !== "downloaded"}>Install and restart</button>
        </div>
      </section>

      <section className="section">
        <h2>About</h2>
        <p className="muted">MCP Connector {props.version === null ? "" : `version ${props.version}`}</p>
        <p className="muted">
          The log records the app&apos;s start-up steps and any problems. It never contains tokens or passwords.
        </p>
        <div className="button-row">
          <button type="button" className="button" onClick={props.onOpenLogs}>Open logs folder</button>
        </div>
      </section>
    </div>
  );
}
