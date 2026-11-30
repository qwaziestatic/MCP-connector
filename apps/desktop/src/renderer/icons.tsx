// The window's icons. Each is drawn on a 24px grid with a 1.75px round stroke
// in the text colour, so they read as one set. Decorative: every icon sits
// next to a text label, so they are hidden from screen readers.
import type { ReactNode } from "react";

function Icon({ children }: { readonly children: ReactNode }): JSX.Element {
  return (
    <svg
      className="icon"
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

/** A shield with a tick: things waiting for your OK. */
export function ApprovalsIcon(): JSX.Element {
  return <Icon><path d="M12 3l7 3v5.5c0 4.3-3 7.9-7 9.5-4-1.6-7-5.2-7-9.5V6l7-3z" /><path d="M9 12l2 2 4-4" /></Icon>;
}

/** A clock: what happened, and when. */
export function ActivityIcon(): JSX.Element {
  return <Icon><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></Icon>;
}

/** A folder. */
export function WorkspaceIcon(): JSX.Element {
  return <Icon><path d="M3.5 7.5a2 2 0 0 1 2-2h4l2 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z" /></Icon>;
}

/** A terminal prompt: agents on this computer. */
export function AgentsIcon(): JSX.Element {
  return <Icon><rect x="3.5" y="4.5" width="17" height="15" rx="2" /><path d="M7.5 10l3 2.5-3 2.5" /><path d="M13 15.5h3.5" /></Icon>;
}

/** A speech bubble: web chats. */
export function WebChatsIcon(): JSX.Element {
  return <Icon><path d="M5.5 5h13a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H11l-4.5 3.5V17h-1a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z" /></Icon>;
}

/** Four squares: apps and services. */
export function AppsIcon(): JSX.Element {
  return (
    <Icon>
      <rect x="4" y="4" width="6.5" height="6.5" rx="1.5" />
      <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5" />
      <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5" />
      <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5" />
    </Icon>
  );
}

/** Two sliders: settings. */
export function SettingsIcon(): JSX.Element {
  return (
    <Icon>
      <path d="M4 8h9" /><path d="M17 8h3" /><circle cx="15" cy="8" r="2" />
      <path d="M4 16h3" /><path d="M11 16h9" /><circle cx="9" cy="16" r="2" />
    </Icon>
  );
}

/** A cross, for closing a message. */
export function CloseIcon(): JSX.Element {
  return <Icon><path d="M6.5 6.5l11 11" /><path d="M17.5 6.5l-11 11" /></Icon>;
}
