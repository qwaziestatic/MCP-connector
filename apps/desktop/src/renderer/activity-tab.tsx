// The audit log: every request and what came of it.
import { useMemo } from "react";
import type { AuditRecord } from "@mcp-connector/core";
import { actionLabel, describeAuditRecord, sourceLabel, statusLabel, statusTone } from "./audit-description";

export type StatusFilter = AuditRecord["status"] | "ALL";

export interface ActivityTabProps {
  readonly records: readonly AuditRecord[];
  readonly search: string;
  readonly onSearch: (search: string) => void;
  readonly status: StatusFilter;
  readonly onStatus: (status: StatusFilter) => void;
  readonly expandedId: string | null;
  readonly onExpand: (recordId: string | null) => void;
  readonly onRefresh: () => void;
  readonly busy: boolean;
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

const STATUS_OPTIONS: readonly StatusFilter[] = ["ALL", "PREVIEWED", "APPROVED", "REJECTED", "EXECUTED", "FAILED"];

export function ActivityTab(props: ActivityTabProps): JSX.Element {
  const { records, search, status } = props;
  const filtered = useMemo(() => {
    const wanted = search.trim().toLowerCase();
    return records.filter((record) => {
      if (status !== "ALL" && record.status !== status) return false;
      return wanted.length === 0
        || record.action.toLowerCase().includes(wanted)
        || actionLabel(record.action).toLowerCase().includes(wanted)
        || statusLabel(record.status).toLowerCase().includes(wanted)
        || record.target.toLowerCase().includes(wanted)
        || sourceLabel(record.source).toLowerCase().includes(wanted)
        || record.previewJson.toLowerCase().includes(wanted);
    });
  }, [records, search, status]);

  return (
    <div className="page">
      <div className="page-heading">
        <div>
          <h1>Activity</h1>
          <p className="page-intro">Every request, who made it, and what you decided. It is kept on this computer only.</p>
        </div>
        <button type="button" className="button" onClick={props.onRefresh} disabled={props.busy}>Refresh</button>
      </div>
      <div className="filters">
        <label>
          Search
          <input
            type="search"
            value={search}
            onChange={(event) => props.onSearch(event.target.value)}
            placeholder="What, where, who or details"
          />
        </label>
        <label>
          Status
          <select value={status} onChange={(event) => props.onStatus(event.target.value as StatusFilter)}>
            {STATUS_OPTIONS.map((option) => (
              <option key={option} value={option}>{option === "ALL" ? "All" : statusLabel(option)}</option>
            ))}
          </select>
        </label>
      </div>
      {records.length === 0 ? <p className="empty">Nothing has happened yet.</p> : filtered.length === 0 ? (
        <p className="empty">Nothing matches this search.</p>
      ) : (
        <ul className="activity-list">
          {filtered.slice(0, 50).map((record) => {
            const description = describeAuditRecord(record);
            const expanded = props.expandedId === record.id;
            return (
              <li key={record.id}>
                <button
                  type="button"
                  className="activity-row"
                  aria-expanded={expanded}
                  onClick={() => props.onExpand(expanded ? null : record.id)}
                >
                  <span className={`tag ${statusTone(record.status)}`}>{statusLabel(record.status)}</span>
                  <span className="activity-what">
                    <span className="activity-target">{actionLabel(record.action)} · {record.target}</span>
                    {description !== null && <span className="activity-description" title={description}>{description}</span>}
                  </span>
                  <span className="activity-source">{sourceLabel(record.source)}</span>
                  <time dateTime={record.createdAt}>{formatDate(record.createdAt)}</time>
                </button>
                {expanded && <pre className="activity-details">{record.previewJson}</pre>}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
