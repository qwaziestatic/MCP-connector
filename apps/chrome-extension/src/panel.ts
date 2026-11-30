// The side panel. Everything the user decides happens here: which tools a
// chat may use, and the Run button for each request. The ChatGPT page cannot
// reach this page, so it cannot click Run.
//
// Three tabs: Tools (tick tools, insert instructions), Requests (one card per
// request, with the one button for its next step) and Connection (pairing,
// the same form as the options page).
import { ask, button, element, messageOf } from "./ask.ts";
import { advance, follow, INITIAL_STATE, outcomeText, type RunState } from "./lib/approval.ts";
import { mergeChatCards } from "./lib/cards.ts";
import { buildInstructions } from "./lib/instructions.ts";
import type { McpTool } from "./lib/mcp-client.ts";
import { isContentScriptOf, readPageState, type PageCommand, type PageProblem, type PageState } from "./lib/messages.ts";
import { cardView, defaultTab, PANEL_TABS, summarizeArguments, tabAfterKey, toolLabel, type PanelTab } from "./lib/panel-view.ts";
import { parseRequest, unfence } from "./lib/request.ts";
import { formatResult, type ToolAnswer } from "./lib/result.ts";
import { chatIdOf } from "./lib/tools.ts";
import type { ConnectionStatus } from "./lib/worker.ts";
import { createPairingForm, statusPill } from "./pairing.ts";

/** One request, found in the chat or pasted, and how far it got. */
interface Card {
  readonly id: string;
  readonly text: string;
  readonly origin: "chat" | "pasted";
  /** Null until the user clicks Run. */
  state: RunState | null;
  /** The tool it ran, kept for the result's heading. */
  tool: string;
  /** Whether its result was put in the chat box. */
  handedOver: boolean;
}

const RESULT_PREVIEW_LENGTH = 2_000;

const byId = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const pill = byId("pill");
const tabBar = byId("tab-bar");
const requestsCount = byId("requests-count");
const notice = byId("notice");
const toolsEmpty = byId("tools-empty");
const toolsBody = byId("tools-body");
const toolList = byId("tools");
const insertButton = byId<HTMLButtonElement>("insert-instructions");
const requestsEmpty = byId("requests-empty");
const requestsBody = byId("requests-body");
const pageNote = byId("page-note");
const requestsHint = byId("requests-hint");
const requestList = byId("requests");
const pasteText = byId<HTMLTextAreaElement>("paste-text");
const pasteDetails = byId<HTMLDetailsElement>("paste");

let status: ConnectionStatus | null = null;
/** The ChatGPT tab this panel is showing, or null when the active tab is something else. */
let tabId: number | null = null;
let chatId: string | null = null;
let ticked: string[] = [];
/** Whether the content script answered, and whether it recognised the page. */
let pageReachable = false;
/** The part of the page the extension did not recognise, or null. */
let pageProblem: PageProblem | null = null;
/** Each tab's requests, newest first. They are cleared when the tab moves to another chat. */
const cardsByTab = new Map<number, Card[]>();
/** The chat each tab last showed, so a move is noticed even if this panel was showing another tab. */
const chatByTab = new Map<number, string | null>();
/** The tabs whose chat got the instructions from this panel. Cleared, like the requests, on a move to another chat. */
const instructedTabs = new Set<number>();
/** The requests whose details are open. */
const openDetails = new Set<string>();
let pastedCount = 0;
/**
 * The tab shown. Null until it is worked out: then the default for this chat
 * and connection is chosen once, so the panel never jumps while it is used.
 */
let shownTab: PanelTab | null = null;

const connected = (): boolean => status?.state === "connected";
const tools = (): readonly McpTool[] => status?.state === "connected" ? status.tools : [];
const cards = (): Card[] => tabId === null ? [] : cardsByTab.get(tabId) ?? [];

function say(text: string | null): void {
  notice.hidden = text === null;
  notice.textContent = text ?? "";
}

// ---------------------------------------------------------------- the page

async function toPage<T>(command: PageCommand): Promise<T | null> {
  if (tabId === null) return null;
  try {
    return await chrome.tabs.sendMessage(tabId, command) as T;
  } catch {
    // No content script in the tab: it was open before the extension was installed or reloaded.
    return null;
  }
}

/** What the panel says after handing something to the chat. */
const HANDED_OVER = {
  result: {
    inChatBox: "The result is in the chat box. Read it, then press Send.",
    copied: "The result was copied. Paste it into the chat box, then press Send.",
    notCopied: "The result could not be copied. Select it here and copy it by hand."
  },
  instructions: {
    inChatBox: "The instructions are in the chat box. Read them, then press Send.",
    copied: "The chat box could not be filled, so the instructions were copied. Paste them into the chat box, then press Send.",
    notCopied: "The instructions could not be put in the chat box or copied."
  }
} as const;
type Handed = keyof typeof HANDED_OVER;
type Delivery = keyof (typeof HANDED_OVER)[Handed];

/** Puts text in the chat box, or copies it when the chat box cannot be reached. It never sends the message. */
async function giveToChat(text: string, what: Handed): Promise<Delivery> {
  const answer = await toPage<{ ok: boolean }>({ type: "insert-text", text });
  if (answer?.ok === true) {
    say(HANDED_OVER[what].inChatBox);
    return "inChatBox";
  }
  return copy(text, what);
}

async function copy(text: string, what: Handed): Promise<Delivery> {
  try {
    await navigator.clipboard.writeText(text);
    say(HANDED_OVER[what].copied);
    return "copied";
  } catch {
    say(HANDED_OVER[what].notCopied);
    return "notCopied";
  }
}

async function applyPageState(state: PageState): Promise<void> {
  if (tabId === null) return;
  pageReachable = true;
  pageProblem = state.problem;
  await moveToChat(state.chatId);
  cardsByTab.set(tabId, mergeChatCards(cardsByTab.get(tabId) ?? [], state.blocks, (block): Card => (
    { id: block.id, text: block.text, origin: "chat", state: null, tool: "", handedOver: false }
  )));
  render();
}

/** Follows the tab to another chat. Ticks and requests belong to one chat. */
async function moveToChat(next: string | null): Promise<void> {
  if (tabId === null) return;
  const previous = chatByTab.get(tabId);
  // A new chat gets its address with its first message; it is still the same chat.
  const sameChat = previous === undefined || previous === next || previous === null;
  chatByTab.set(tabId, next);
  chatId = next;
  if (!sameChat) {
    cardsByTab.delete(tabId);
    instructedTabs.delete(tabId);
    shownTab = null;
  }
  if (connected()) {
    ticked = await ask<string[]>({ type: "get-ticks", tabId, chatId }).catch(() => []);
  }
}

async function bindToActiveTab(): Promise<void> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  // Chrome gives this extension a tab's address only for chatgpt.com.
  const isChat = tab?.id !== undefined && typeof tab.url === "string" && tab.url.startsWith("https://chatgpt.com/");
  const nextTab = isChat ? tab.id! : null;
  if (nextTab !== tabId) {
    tabId = nextTab;
    chatId = nextTab === null ? null : chatByTab.get(nextTab) ?? null;
    ticked = [];
    shownTab = null;
    say(null);
  }
  pageReachable = false;
  pageProblem = null;
  if (tabId !== null) {
    const state = readPageState(await toPage<unknown>({ type: "get-page-state" }));
    if (state !== null) {
      await applyPageState(state);
      return;
    }
    await moveToChat(chatIdOf(new URL(tab!.url!).pathname));
  }
  render();
}

// ---------------------------------------------------------------- running

async function run(card: Card): Promise<void> {
  if (tabId === null) return;
  const parsed = parseRequest(card.text, ticked);
  if (!parsed.ok) return;
  card.tool = parsed.request.tool;
  card.state = INITIAL_STATE;
  render();
  let first: RunState;
  try {
    // The worker checks the request again, against the ticks it keeps itself.
    const answer = await ask<ToolAnswer>({ type: "run", tabId, chatId, text: card.text });
    first = advance(INITIAL_STATE, { type: "answer", answer });
  } catch (error) {
    first = advance(INITIAL_STATE, { type: "error", message: messageOf(error) });
  }
  await followCard(card, first);
}

async function followCard(card: Card, state: RunState): Promise<void> {
  await follow(state, {
    status: (previewId) => ask<string>({ type: "preview-status", previewId }),
    execute: (previewId) => ask<ToolAnswer>({ type: "finish-preview", previewId }),
    wait: (ms) => new Promise((resolve) => window.setTimeout(resolve, ms)),
    onState: (next) => {
      card.state = next;
      render();
    }
  });
}

async function putResultInChat(card: Card): Promise<void> {
  const outcome = card.state === null ? null : outcomeText(card.state);
  if (outcome === null) return;
  if (await giveToChat(formatResult(card.tool, outcome), "result") === "inChatBox") card.handedOver = true;
  render();
}

function copyResult(card: Card): void {
  const outcome = card.state === null ? null : outcomeText(card.state);
  if (outcome !== null) void copy(formatResult(card.tool, outcome), "result");
}

function dismiss(card: Card): void {
  if (tabId === null) return;
  cardsByTab.set(tabId, cards().filter((other) => other !== card));
  openDetails.delete(card.id);
  render();
}

// ---------------------------------------------------------------- drawing

/** Keeps keyboard focus on the same control when a list is drawn again. */
function keepingFocus(draw: () => void): void {
  const key = document.activeElement instanceof HTMLElement ? document.activeElement.dataset.focusKey : undefined;
  draw();
  if (key !== undefined) {
    [...document.querySelectorAll<HTMLElement>("[data-focus-key]")].find((node) => node.dataset.focusKey === key)?.focus();
  }
}

function focusKey<T extends HTMLElement>(node: T, key: string): T {
  node.dataset.focusKey = key;
  return node;
}

function currentTab(): PanelTab {
  if (shownTab !== null) return shownTab;
  const tab = defaultTab({
    connected: connected(),
    instructionsInserted: tabId !== null && instructedTabs.has(tabId),
    hasRequests: cards().length > 0
  });
  // Chosen for good only once the connection is known, so "Checking" does not fix it on Connection.
  if (status !== null) shownTab = tab;
  return tab;
}

function openTab(tab: PanelTab): void {
  shownTab = tab;
  render();
}

function renderTabBar(current: PanelTab): void {
  for (const { id } of PANEL_TABS) {
    const tabButton = byId<HTMLButtonElement>(`tab-${id}`);
    const panel = byId(`panel-${id}`);
    const selected = id === current;
    tabButton.setAttribute("aria-selected", String(selected));
    tabButton.tabIndex = selected ? 0 : -1;
    panel.hidden = !selected;
  }
  const ready = connected() && tabId !== null
    ? cards().filter((card) => card.state === null && parseRequest(card.text, ticked).ok).length
    : 0;
  requestsCount.hidden = ready === 0;
  requestsCount.textContent = ready > 99 ? "99+" : String(ready);
  const requestsTab = byId("tab-requests");
  if (ready > 0) requestsTab.setAttribute("aria-label", `Requests, ${ready} not run yet`);
  else requestsTab.removeAttribute("aria-label");
  // Notices are about the chat: instructions and results.
  notice.classList.toggle("off-tab", current === "connection");
}

/** Why Tools and Requests cannot be used yet, or null when they can. */
function unavailable(): string | null {
  if (tabId === null) return "Open a chat on chatgpt.com in this window to use your tools there.";
  if (!connected()) return "Connect to MCP Connector first, on the Connection tab.";
  return null;
}

function renderTools(): void {
  keepingFocus(() => toolList.replaceChildren(...tools().map((tool) => {
    const box = focusKey(element("input"), `tool:${tool.name}`);
    box.type = "checkbox";
    box.checked = ticked.includes(tool.name);
    box.addEventListener("change", () => {
      const wanted = box.checked ? [...ticked, tool.name] : ticked.filter((name) => name !== tool.name);
      if (tabId === null) return;
      void ask<string[]>({ type: "set-ticks", tabId, chatId, tools: wanted })
        .then((saved) => { ticked = saved; })
        .catch((error: unknown) => say(messageOf(error)))
        .finally(render);
    });
    const text = element("span", {}, [
      element("strong", { text: tool.name }),
      element("span", { className: "muted small", text: tool.description ?? tool.title ?? "" })
    ]);
    return element("label", { className: "tool" }, [box, text]);
  })));
  if (tools().length === 0) toolList.append(element("p", { className: "muted", text: "MCP Connector offers no tools right now." }));
  insertButton.disabled = ticked.length === 0;
}

/** The tool and arguments a request names, read loosely, for a request that may not run. */
function readLoosely(text: string): { readonly tool: string | null; readonly args: Record<string, unknown> | null } {
  try {
    const value: unknown = JSON.parse(text);
    if (typeof value !== "object" || value === null || Array.isArray(value)) return { tool: null, args: null };
    const { tool, arguments: args } = value as Record<string, unknown>;
    return {
      tool: typeof tool === "string" ? tool.slice(0, 64) : null,
      args: typeof args === "object" && args !== null && !Array.isArray(args) ? args as Record<string, unknown> : null
    };
  } catch {
    return { tool: null, args: null };
  }
}

function renderCard(card: Card): HTMLElement {
  const parsed = parseRequest(card.text, ticked);
  const loose = parsed.ok ? null : readLoosely(card.text);
  const toolName = parsed.ok ? parsed.request.tool : card.tool.length > 0 ? card.tool : loose?.tool ?? null;
  const args = parsed.ok ? parsed.request.arguments : loose?.args ?? null;
  const view = cardView(card.state, parsed.ok ? null : parsed.reason, card.handedOver);

  const node = element("article", { className: "card" }, [
    element("div", { className: "card-top" }, [
      element("strong", { className: "card-title", text: toolName === null ? "Request" : toolLabel(toolName, tools()) }),
      element("span", { className: "muted small", text: card.origin === "chat" ? "From the chat" : "Pasted" })
    ])
  ]);
  if (args !== null) node.append(element("p", { className: "card-args", text: summarizeArguments(args) }));

  const stateLine = element("p", { className: `card-state ${view.tone}` }, [
    element("span", { className: "dot" }),
    element("span", { text: view.label })
  ]);
  node.append(stateLine);
  if (view.detail !== null) node.append(element("p", { className: "card-detail muted", text: view.detail }));

  const state = card.state;
  if (state?.phase === "done" && !card.handedOver) {
    const outcome = outcomeText(state) ?? "";
    const shown = outcome.length > RESULT_PREVIEW_LENGTH ? `${outcome.slice(0, RESULT_PREVIEW_LENGTH)}…` : outcome;
    node.append(element("pre", { className: "result", text: shown }));
  }

  const detailsOpen = openDetails.has(card.id);
  const detailsId = `details-${card.id.replace(/[^A-Za-z0-9_-]/gu, "_")}`;
  if (detailsOpen) {
    const raw = parsed.ok ? JSON.stringify({ tool: parsed.request.tool, arguments: parsed.request.arguments }, null, 2) : card.text.slice(0, RESULT_PREVIEW_LENGTH);
    const pre = element("pre", { className: "details", text: raw });
    pre.id = detailsId;
    node.append(pre);
  }

  const actions = element("div", { className: "actions" });
  if (view.next === "run") {
    actions.append(focusKey(button("Run", () => void run(card), "primary"), `${card.id}:next`));
  } else if (view.next === "put-result") {
    actions.append(focusKey(button("Put result in chat", () => void putResultInChat(card), "primary"), `${card.id}:next`));
  } else if (view.next === "keep-waiting" && state?.phase === "paused") {
    actions.append(focusKey(button("Keep waiting", () => void followCard(card, advance(state, { type: "keep-waiting" })), "primary"), `${card.id}:next`));
  }
  if (view.canCopyResult) actions.append(focusKey(button("Copy result", () => copyResult(card)), `${card.id}:copy`));
  const toggle = focusKey(button(detailsOpen ? "Hide details" : "Show details", () => {
    if (detailsOpen) openDetails.delete(card.id);
    else openDetails.add(card.id);
    render();
  }, "quiet"), `${card.id}:details`);
  toggle.setAttribute("aria-expanded", String(detailsOpen));
  if (detailsOpen) toggle.setAttribute("aria-controls", detailsId);
  actions.append(toggle);
  if (view.canDismiss) actions.append(focusKey(button("Dismiss", () => dismiss(card), "quiet"), `${card.id}:dismiss`));
  node.append(actions);
  return node;
}

function pageNoteText(): string | null {
  if (!pageReachable) {
    return "This tab was open before the extension was ready, so requests in the chat are not picked up. "
      + "Reload the tab, or use Paste a request and Copy result.";
  }
  switch (pageProblem) {
    case "replies":
      return "The ChatGPT page looks different from what this extension knows: it cannot find ChatGPT's "
        + "replies, so requests in the chat do not show up here. Copy each request into Paste a request, and use Copy result.";
    case "requests":
      return "The ChatGPT page looks different from what this extension knows: it finds ChatGPT's reply "
        + "but not the request in it. Copy the request into Paste a request, and use Copy result.";
    case "chat-box":
      return "The ChatGPT page looks different from what this extension knows: it cannot find the chat box, "
        + "so instructions and results are copied instead. Paste them into the chat box yourself.";
    default:
      return null;
  }
}

function renderRequests(): void {
  keepingFocus(() => requestList.replaceChildren(...cards().map(renderCard)));
  const note = pageNoteText();
  pageNote.hidden = note === null;
  pageNote.textContent = note ?? "";
  const requestsUnseen = !pageReachable || pageProblem === "replies" || pageProblem === "requests";
  // With no requests and a note that they cannot be found, the note says it all.
  requestsHint.hidden = requestsUnseen && cards().length === 0;
  requestsHint.textContent = cards().length > 0
    ? "Check each request before you run it. Nothing runs before you click Run."
    : tabId !== null && instructedTabs.has(tabId)
      ? "Now ask ChatGPT something. Its requests appear here."
      : "When ChatGPT writes a request, it appears here with a Run button. Nothing runs before you click it.";
  // Working by hand is always possible; it is opened when the page cannot be read.
  if (requestsUnseen) pasteDetails.open = true;
}

function render(): void {
  statusPill(status, pill);
  const tab = currentTab();
  renderTabBar(tab);
  const reason = unavailable();
  for (const [empty, body] of [[toolsEmpty, toolsBody], [requestsEmpty, requestsBody]] as const) {
    empty.hidden = reason === null;
    empty.textContent = reason ?? "";
    body.hidden = reason !== null;
  }
  if (reason === null) {
    renderTools();
    renderRequests();
  }
}

// ---------------------------------------------------------------- connection

async function applyStatus(next: ConnectionStatus): Promise<void> {
  const wasConnected = connected();
  status = next;
  if (connected() !== wasConnected) shownTab = null;
  if (connected() && tabId !== null) {
    ticked = await ask<string[]>({ type: "get-ticks", tabId, chatId }).catch(() => []);
  }
  render();
}

const pairing = createPairingForm((next) => void applyStatus(next));
byId("pairing").replaceWith(pairing.root);

// ---------------------------------------------------------------- events

tabBar.addEventListener("click", (event) => {
  const target = event.target instanceof Element ? event.target.closest<HTMLElement>("[role=tab]") : null;
  const id = target?.id.replace(/^tab-/u, "");
  const tab = PANEL_TABS.find((candidate) => candidate.id === id);
  if (tab !== undefined) openTab(tab.id);
});

tabBar.addEventListener("keydown", (event) => {
  const next = tabAfterKey(currentTab(), event.key);
  if (next === null) return;
  event.preventDefault();
  openTab(next);
  byId(`tab-${next}`).focus();
});

insertButton.addEventListener("click", () => {
  const chosen = tools().filter((tool) => ticked.includes(tool.name));
  if (chosen.length === 0 || tabId === null) return;
  const forTab = tabId;
  void giveToChat(buildInstructions(chosen), "instructions").then((delivery) => {
    if (delivery === "notCopied" || tabId !== forTab) return;
    // Next, the chat writes requests: show where they appear.
    instructedTabs.add(forTab);
    openTab("requests");
  });
});

byId("paste-add").addEventListener("click", () => {
  const text = unfence(pasteText.value).trim();
  if (text.length === 0 || tabId === null) return;
  pastedCount += 1;
  cardsByTab.set(tabId, [{ id: `pasted:${pastedCount}`, text, origin: "pasted", state: null, tool: "", handedOver: false }, ...cards()]);
  pasteText.value = "";
  render();
});

chrome.runtime.onMessage.addListener((message: unknown, sender) => {
  // Reports from the content script of the tab this panel shows, read as untrusted text.
  if (tabId === null || !isContentScriptOf(sender, chrome.runtime.id, tabId)) return;
  const state = readPageState(message);
  if (state !== null) void applyPageState(state);
});

chrome.tabs.onActivated.addListener(() => void bindToActiveTab());
chrome.tabs.onRemoved.addListener((closed) => {
  cardsByTab.delete(closed);
  chatByTab.delete(closed);
  instructedTabs.delete(closed);
});
chrome.tabs.onUpdated.addListener((updated, change) => {
  if (updated === tabId || change.status === "complete") void bindToActiveTab();
});
window.addEventListener("focus", () => void pairing.check());

void bindToActiveTab().then(() => pairing.check());
