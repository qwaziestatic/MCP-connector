// Everything waiting for a yes or no: a list on the left, the selected
// request on the right. Approving always takes a deliberate click: there is
// no keyboard shortcut, and a newly shown request's buttons stay disabled for
// a moment, so a double click cannot approve the next request too.
import { useEffect, useRef, useState } from "react";
import type { WorkflowPreviewState } from "@mcp-connector/core";
import { actionLabel } from "./audit-description";
import {
  formatPayload,
  groupRequests,
  relativeTime,
  requestSource,
  runLabel,
  sourceInSentence,
  whatWillHappen
} from "./approvals";

/** How long a newly shown request's buttons stay disabled. */
const ARM_DELAY_MS = 600;

export const EMPTY_APPROVALS = "Nothing is waiting. When an agent or a web chat asks to do something, it shows up here.";

export interface ApprovalsTabProps {
  readonly states: readonly WorkflowPreviewState[];
  readonly selectedId: string | null;
  readonly onSelect: (previewId: string) => void;
  readonly onApprove: (state: WorkflowPreviewState) => void;
  readonly onReject: (state: WorkflowPreviewState) => void;
  readonly onRun: (state: WorkflowPreviewState) => void;
  readonly busy: boolean;
  /** The time "how long ago" is counted from; it moves on while the window is open. */
  readonly now: number;
}

function clockTime(iso: string): string {
  return new Intl.DateTimeFormat(undefined, { timeStyle: "short" }).format(new Date(iso));
}

function RequestRow({ state, selected, now, onSelect }: {
  readonly state: WorkflowPreviewState;
  readonly selected: boolean;
  readonly now: number;
  readonly onSelect: (previewId: string) => void;
}): JSX.Element {
  return (
    <li>
      <button
        type="button"
        className="request-row"
        aria-current={selected ? "true" : undefined}
        onClick={() => onSelect(state.preview.id)}
      >
        <span className="request-row-top">
          <span className="request-row-source">{requestSource(state.preview.source)}</span>
          <time dateTime={state.preview.createdAt}>{relativeTime(state.preview.createdAt, now)}</time>
        </span>
        <span className="request-row-summary">{state.preview.summary}</span>
      </button>
    </li>
  );
}

function RequestDetail({ state, now, busy, onApprove, onReject, onRun }: {
  readonly state: WorkflowPreviewState;
  readonly now: number;
  readonly busy: boolean;
  readonly onApprove: (state: WorkflowPreviewState) => void;
  readonly onReject: (state: WorkflowPreviewState) => void;
  readonly onRun: (state: WorkflowPreviewState) => void;
}): JSX.Element {
  const { preview, status } = state;
  const [showDetails, setShowDetails] = useState(false);
  const [armed, setArmed] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    // After a decision the button that had focus is gone. Focus then moves to
    // this request's heading, never onto its Approve button; when focus is
    // anywhere else, such as the rail or the list, it stays there.
    if (document.activeElement === null || document.activeElement === document.body) heading.current?.focus();
    const timer = window.setTimeout(() => setArmed(true), ARM_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, []);

  const disabled = busy || !armed;
  const from = sourceInSentence(preview.source);
  return (
    <>
      <div className="detail-body">
        <h2 ref={heading} tabIndex={-1}>{preview.summary}</h2>
        <p className="detail-what">{whatWillHappen(state)}</p>
        <p className="muted">
          From {from} · {relativeTime(preview.createdAt, now)}, at {clockTime(preview.createdAt)}
          {status === "APPROVED" && <> · <span className="tag success">Approved</span></>}
        </p>
        <button
          type="button"
          className="button quiet"
          aria-expanded={showDetails}
          aria-controls={`details-${preview.id}`}
          onClick={() => setShowDetails((open) => !open)}
        >
          {showDetails ? "Hide details" : "Show details"}
        </button>
        {showDetails && (
          <div className="detail-raw" id={`details-${preview.id}`}>
            <p className="muted">{actionLabel(preview.action)} · {preview.target}</p>
            <pre>{formatPayload(preview.payload)}</pre>
          </div>
        )}
      </div>
      <div className="decision">
        <button type="button" className="button reject" onClick={() => onReject(state)} disabled={disabled}>Reject</button>
        {status === "PREVIEWED" && (
          <button type="button" className="button primary" onClick={() => onApprove(state)} disabled={disabled}>Approve</button>
        )}
        {status === "APPROVED" && preview.source === "ui" && (
          <button type="button" className="button primary" onClick={() => onRun(state)} disabled={disabled}>{runLabel(preview)}</button>
        )}
      </div>
    </>
  );
}

export function ApprovalsTab(props: ApprovalsTabProps): JSX.Element {
  const { waiting, approved } = groupRequests(props.states);
  const selected = [...waiting, ...approved].find((state) => state.preview.id === props.selectedId) ?? null;

  if (waiting.length === 0 && approved.length === 0) {
    return (
      <div className="page">
        <h1>Approvals</h1>
        <p className="empty">{EMPTY_APPROVALS}</p>
      </div>
    );
  }

  return (
    <div className="approvals">
      <nav className="approvals-list" aria-label="Requests">
        <div className="approvals-list-heading">
          <h1>Approvals</h1>
          <p className="muted">Nothing runs until you approve it here.</p>
        </div>
        {waiting.length === 0
          ? <p className="muted list-note">Nothing is waiting for you.</p>
          : (
            <ul className="request-list" aria-label="Waiting for you">
              {waiting.map((state) => (
                <RequestRow key={state.preview.id} state={state} selected={state === selected} now={props.now} onSelect={props.onSelect} />
              ))}
            </ul>
          )}
        {approved.length > 0 && (
          <>
            <h2 className="list-group">Approved, not run yet</h2>
            <ul className="request-list" aria-label="Approved, not run yet">
              {approved.map((state) => (
                <RequestRow key={state.preview.id} state={state} selected={state === selected} now={props.now} onSelect={props.onSelect} />
              ))}
            </ul>
          </>
        )}
      </nav>
      <section className="approvals-detail" aria-label="Selected request">
        {selected === null
          ? <p className="empty">{EMPTY_APPROVALS}</p>
          : (
            // Keyed by request, so a new request never inherits the last one's focus or open details.
            <RequestDetail
              key={selected.preview.id}
              state={selected}
              now={props.now}
              busy={props.busy}
              onApprove={props.onApprove}
              onReject={props.onReject}
              onRun={props.onRun}
            />
          )}
      </section>
    </div>
  );
}
