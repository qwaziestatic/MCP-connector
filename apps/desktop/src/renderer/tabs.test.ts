import { describe, expect, it } from "vitest";
import { DEFAULT_TAB, LAST_TAB_KEY, readLastTab, saveLastTab, startTab, tabAfterKey, TABS } from "./tabs";

describe("the tab rail", () => {
  it("lists the tabs top to bottom, with Settings last", () => {
    expect(TABS.map((tab) => tab.label)).toEqual(["Approvals", "Activity", "Workspace", "Agents", "Web chats", "Apps", "Settings"]);
  });

  it("moves with the arrow keys, wraps round, and jumps with Home and End", () => {
    expect(tabAfterKey("approvals", "ArrowDown")).toBe("activity");
    expect(tabAfterKey("activity", "ArrowRight")).toBe("workspace");
    expect(tabAfterKey("activity", "ArrowUp")).toBe("approvals");
    expect(tabAfterKey("approvals", "ArrowLeft")).toBe("settings");
    expect(tabAfterKey("settings", "ArrowDown")).toBe("approvals");
    expect(tabAfterKey("apps", "Home")).toBe("approvals");
    expect(tabAfterKey("apps", "End")).toBe("settings");
  });

  it("ignores every other key, so no key approves anything from the rail", () => {
    for (const key of ["Enter", " ", "a", "Tab", "y"]) expect(tabAfterKey("approvals", key)).toBeNull();
  });
});

describe("the tab at start", () => {
  const memory = () => {
    const values = new Map<string, string>();
    return { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); } };
  };

  it("is the tab open last time, kept in storage", () => {
    const storage = memory();
    expect(readLastTab(storage)).toBe(DEFAULT_TAB);
    saveLastTab(storage, "agents");
    expect(storage.getItem(LAST_TAB_KEY)).toBe("agents");
    expect(readLastTab(storage)).toBe("agents");
  });

  it("is Approvals whenever something waits", () => {
    expect(startTab(2, "agents")).toBe("approvals");
    expect(startTab(0, "agents")).toBe("agents");
  });

  it("falls back to the default when storage is missing, refuses access, or holds something else", () => {
    expect(readLastTab(undefined)).toBe(DEFAULT_TAB);
    const refusing = { getItem: () => { throw new Error("denied"); }, setItem: () => { throw new Error("denied"); } };
    expect(readLastTab(refusing)).toBe(DEFAULT_TAB);
    expect(() => saveLastTab(refusing, "apps")).not.toThrow();
    const storage = memory();
    storage.setItem(LAST_TAB_KEY, "somewhere-else");
    expect(readLastTab(storage)).toBe(DEFAULT_TAB);
  });
});
