// The tabs in the window's left rail, and which one opens at start.
export const TABS = [
  { id: "approvals", label: "Approvals" },
  { id: "activity", label: "Activity" },
  { id: "workspace", label: "Workspace" },
  { id: "agents", label: "Agents" },
  { id: "web-chats", label: "Web chats" },
  { id: "apps", label: "Apps" },
  // Shown at the bottom of the rail, apart from the others.
  { id: "settings", label: "Settings" }
] as const;

export type TabId = (typeof TABS)[number]["id"];

export const DEFAULT_TAB: TabId = "approvals";
export const LAST_TAB_KEY = "mcp-connector.last-tab";

export function isTabId(value: unknown): value is TabId {
  return TABS.some((tab) => tab.id === value);
}

/**
 * The tab a key moves to in the rail, or null for any other key. The rail is
 * vertical, but left and right work too; both ends wrap round.
 */
export function tabAfterKey(current: TabId, key: string): TabId | null {
  const index = TABS.findIndex((tab) => tab.id === current);
  const last = TABS.length - 1;
  switch (key) {
    case "ArrowDown":
    case "ArrowRight":
      return TABS[index === last ? 0 : index + 1]!.id;
    case "ArrowUp":
    case "ArrowLeft":
      return TABS[index === 0 ? last : index - 1]!.id;
    case "Home":
      return TABS[0].id;
    case "End":
      return TABS[last]!.id;
    default:
      return null;
  }
}

type TabStorage = Pick<Storage, "getItem" | "setItem">;

/** The tab the user had open last. Storage can be missing or refuse access; then the default. */
export function readLastTab(storage: TabStorage | undefined): TabId {
  try {
    const saved = storage?.getItem(LAST_TAB_KEY);
    return isTabId(saved) ? saved : DEFAULT_TAB;
  } catch {
    return DEFAULT_TAB;
  }
}

export function saveLastTab(storage: TabStorage | undefined, tab: TabId): void {
  try {
    storage?.setItem(LAST_TAB_KEY, tab);
  } catch {
    // Only a convenience: the window still opens on a sensible tab.
  }
}

/** At start: Approvals if anything waits for you, otherwise the tab the user had open last. */
export function startTab(waiting: number, last: TabId): TabId {
  return waiting > 0 ? "approvals" : last;
}
