// The folder agents may read.
import type { WorkspaceSnapshot } from "@mcp-connector/core";

export interface WorkspaceTabProps {
  readonly workspacePath: string | null;
  readonly snapshot: WorkspaceSnapshot | null;
  readonly busy: boolean;
  readonly onChoose: () => void;
  /** Shown only when this copy can sign in to Notion. */
  readonly notionSignInAvailable: boolean;
  readonly onPreviewNotionPage: () => void;
}

const entryLabels: Readonly<Record<WorkspaceSnapshot["entries"][number]["type"], string>> = {
  file: "File",
  directory: "Folder",
  symlink: "Link"
};

function formatBytes(sizeBytes: number): string {
  if (sizeBytes < 1024) return `${sizeBytes} B`;
  if (sizeBytes < 1024 * 1024) return `${(sizeBytes / 1024).toFixed(1)} KB`;
  return `${(sizeBytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function WorkspaceTab(props: WorkspaceTabProps): JSX.Element {
  const { snapshot, workspacePath } = props;
  return (
    <div className="page">
      <div className="page-heading">
        <div>
          <h1>Workspace</h1>
          <p className="page-intro">
            The folder agents and web chats may look at. They can read only inside it, never anywhere else on your computer.
          </p>
        </div>
        <button type="button" className="button primary" onClick={props.onChoose} disabled={props.busy}>
          {props.busy ? "Working..." : "Choose workspace"}
        </button>
      </div>
      <section className="section">
        <h2 className="path">{workspacePath ?? "No folder chosen yet"}</h2>
        {snapshot === null ? (
          <p className="muted">Choose a folder to see its files and README here. Nothing leaves your computer.</p>
        ) : (
          <>
            <dl className="stats">
              <div><dt>Files</dt><dd>{snapshot.entries.filter((entry) => entry.type === "file").length}</dd></div>
              <div><dt>Folders</dt><dd>{snapshot.entries.filter((entry) => entry.type === "directory").length}</dd></div>
              <div><dt>README</dt><dd>{snapshot.readme === null ? "No" : "Yes"}</dd></div>
            </dl>
            {props.notionSignInAvailable && (
              <div className="inline-action">
                <button type="button" className="button" onClick={props.onPreviewNotionPage} disabled={props.busy}>
                  Preview Notion page creation
                </button>
                <span className="muted">Makes a Notion page from this folder&apos;s README. It waits in Approvals until you approve it.</span>
              </div>
            )}
            <ul className="file-list" aria-label={`First ${Math.min(12, snapshot.entries.length)} of ${snapshot.entries.length} entries`}>
              {snapshot.entries.slice(0, 12).map((entry) => (
                <li className="file-row" key={entry.relativePath}>
                  <span className="file-kind">{entryLabels[entry.type]}</span>
                  <span className="file-name">{entry.relativePath}</span>
                  <span className="muted">{entry.type === "file" ? formatBytes(entry.sizeBytes) : ""}</span>
                </li>
              ))}
            </ul>
            {snapshot.entries.length > 12 && (
              <p className="muted">And {snapshot.entries.length - 12} more.</p>
            )}
          </>
        )}
      </section>
    </div>
  );
}
