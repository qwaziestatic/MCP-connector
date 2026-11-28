// Everything this extension knows about the ChatGPT page is in this file.
// When ChatGPT changes its page, this is the only file to fix. Each rule
// lists the newest markup first and older markup after it, so pages of both
// kinds keep working. If none of them match, scanPage says which part of the
// page was not recognised, and the panel still works by hand: "Paste a
// request" and "Copy result" need nothing from the page.
//
// The fixtures in src/fixtures show the markup each rule was written for.
import type { PageProblem } from "./lib/messages.ts";
import { CALL_LANGUAGE } from "./lib/request.ts";

export const SELECTORS = {
  /** One reply from the assistant. Each rule finds the reply element itself. */
  reply: {
    /** Since November 2026: a hidden heading, "ChatGPT said:", whose parent is the reply. */
    marker: '[data-conversation-role="assistant"]',
    /** Since November 2026: the reply carries a key that ends in ":assistant". */
    unit: '[data-chatgpt-search-unit-key$=":assistant"]',
    /** Before: the reply named its author. */
    authored: '[data-message-author-role="assistant"]'
  },
  /** Attributes holding a reply's message id, on the reply or inside it. */
  messageId: ["data-chatgpt-selection-message-id", "data-dil-message-id", "data-message-id"],
  /** A code block in a reply. */
  codeBlock: ['div[data-code-block="true"]', "pre"],
  /** The header above a code block's code, which holds its language label. */
  codeHeader: '[data-markdown-copy="exclude"]',
  /** The code inside a code block, in the page's old and new code viewers. */
  code: ["code", ".cm-content"],
  /**
   * Shown while a reply is still being written. Not seen on the November 2026
   * page, so the content script also waits until a block stops changing.
   */
  generating: [
    'button[data-testid="stop-button"]',
    'button[aria-label="Stop streaming"]',
    'button[aria-label="Stop generating"]'
  ],
  /** The chat box, most specific first. */
  composer: [
    "#prompt-textarea",
    'form [contenteditable="true"]',
    "form textarea"
  ],
  /**
   * Signs that a conversation is shown, whoever wrote it. When one matches
   * but no reply rule does, the page has changed. Turns written by the user
   * and the assistant share one [data-turn-key], so it is used only here.
   */
  conversation: [
    "[data-turn-key]",
    '[data-testid^="conversation-turn-"]',
    "[data-conversation-role]",
    "[data-message-author-role]"
  ]
} as const;

function first(root: ParentNode, selectors: readonly string[]): HTMLElement | null {
  for (const selector of selectors) {
    const found = root.querySelector<HTMLElement>(selector);
    if (found !== null) return found;
  }
  return null;
}

/** The reply rules, newest markup first. The first rule that finds any reply is used. */
const REPLY_RULES: ReadonlyArray<(root: ParentNode) => Element[]> = [
  (root) => {
    const replies: Element[] = [];
    for (const marker of root.querySelectorAll(SELECTORS.reply.marker)) {
      const reply = marker.parentElement;
      if (reply !== null && !replies.includes(reply)) replies.push(reply);
    }
    return replies;
  },
  (root) => [...root.querySelectorAll(SELECTORS.reply.unit)],
  (root) => [...root.querySelectorAll(SELECTORS.reply.authored)]
];

/** Every reply from the assistant, in page order. */
export function assistantReplies(root: ParentNode): Element[] {
  for (const rule of REPLY_RULES) {
    const replies = rule(root);
    if (replies.length > 0) return replies;
  }
  return [];
}

/** The newest reply, or null when the chat has none. */
export function newestAssistantMessage(root: ParentNode): Element | null {
  return assistantReplies(root).at(-1) ?? null;
}

/** The reply's message id, from the reply itself or the first element inside it that has one. */
export function messageIdOf(message: Element): string | null {
  for (const attribute of SELECTORS.messageId) {
    const value = message.getAttribute(attribute) ?? message.querySelector(`[${attribute}]`)?.getAttribute(attribute);
    if (typeof value === "string" && value.length > 0) return value;
  }
  return null;
}

/** Whether a reply is still being written, as far as the page shows it. */
export function isGenerating(root: ParentNode): boolean {
  return first(root, SELECTORS.generating) !== null;
}

export function findComposer(root: ParentNode): HTMLElement | null {
  return first(root, SELECTORS.composer);
}

function isCallLabel(element: Element): boolean {
  return element.childElementCount === 0 && element.textContent?.trim().toLowerCase() === CALL_LANGUAGE;
}

/** Labels outside any code: a block's header names its language this way, while `mcp-call` in prose is code. */
function labelsIn(root: Element): Element[] {
  return [...root.querySelectorAll("div, span")].filter((label) => label.closest("code, .cm-content") === null);
}

/**
 * Whether a code block's language tag is mcp-call: a label in the block's
 * header (newest), the code's class ("language-mcp-call"), or any label
 * beside the code.
 */
function isCallBlock(block: Element, code: Element): boolean {
  for (const header of block.querySelectorAll(SELECTORS.codeHeader)) {
    if ([...header.querySelectorAll("div, span")].some(isCallLabel)) return true;
  }
  if (code.classList.contains(`language-${CALL_LANGUAGE}`)) return true;
  return labelsIn(block).some((label) => !label.contains(code) && isCallLabel(label));
}

/** The code blocks in a reply, by the first block rule that finds any. */
function codeBlocks(message: Element): HTMLElement[] {
  for (const selector of SELECTORS.codeBlock) {
    const blocks = [...message.querySelectorAll<HTMLElement>(selector)];
    if (blocks.length > 0) return blocks;
  }
  return [];
}

/** The mcp-call blocks in one reply, with the element to highlight and the request's text. */
export function callBlocks(message: Element): Array<{ readonly element: HTMLElement; readonly text: string }> {
  const blocks: Array<{ element: HTMLElement; text: string }> = [];
  for (const block of codeBlocks(message)) {
    const code = first(block, SELECTORS.code);
    if (code !== null && isCallBlock(block, code)) {
      blocks.push({ element: block, text: code.textContent ?? "" });
    }
  }
  return blocks;
}

/** Whether a reply shows an mcp-call label or language class anywhere, whatever the code block rules find. */
function mentionsCallBlock(message: Element): boolean {
  return labelsIn(message).some(isCallLabel)
    || message.querySelector(`.language-${CALL_LANGUAGE}`) !== null;
}

export interface PageScan {
  /** The newest reply's message id, or null. */
  readonly messageId: string | null;
  /** The mcp-call blocks in the newest reply, finished or not. */
  readonly blocks: ReadonlyArray<{ readonly element: HTMLElement; readonly text: string }>;
  /** Whether the page shows that a reply is being written. */
  readonly generating: boolean;
  /** The part of the page no rule matched, or null when every part was found. */
  readonly problem: PageProblem | null;
}

/**
 * Reads the page. The problem is "replies" when a conversation is shown but
 * no reply rule matches, "requests" when the newest reply has an mcp-call
 * label but no code block rule finds it, and "chat-box" when no chat box is
 * found. A new chat with no turns yet has no problem.
 */
export function scanPage(root: ParentNode): PageScan {
  const reply = newestAssistantMessage(root);
  const blocks = reply === null ? [] : callBlocks(reply);
  let problem: PageProblem | null = null;
  if (reply === null) {
    if (first(root, SELECTORS.conversation) !== null) problem = "replies";
  } else if (blocks.length === 0 && mentionsCallBlock(reply)) {
    problem = "requests";
  }
  if (problem === null && findComposer(root) === null) problem = "chat-box";
  return {
    messageId: reply === null ? null : messageIdOf(reply),
    blocks,
    generating: isGenerating(root),
    problem
  };
}

/**
 * Puts text at the end of the chat box, as if it were pasted, and reports
 * whether it arrived. It never sends the message: the user presses Send.
 */
export function insertIntoComposer(composer: HTMLElement, text: string): boolean {
  composer.focus();
  if (composer instanceof HTMLTextAreaElement) {
    const value = composer.value.length === 0 ? text : `${composer.value}\n\n${text}`;
    // The page's framework watches the element's own setter, so use the prototype's.
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(composer, value);
    composer.dispatchEvent(new Event("input", { bubbles: true }));
    return composer.value.includes(text);
  }

  const selection = window.getSelection();
  selection?.selectAllChildren(composer);
  selection?.collapseToEnd();
  const arrived = (): boolean => {
    // Compared without whitespace: the editor splits the text into paragraphs.
    const probe = text.replace(/\s+/gu, "").slice(0, 40);
    return (composer.textContent ?? "").replace(/\s+/gu, "").includes(probe);
  };
  // The editor handles a paste itself and keeps the line breaks.
  const data = new DataTransfer();
  data.setData("text/plain", text);
  composer.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  if (arrived()) return true;
  // Otherwise type it in, which every editable element accepts.
  document.execCommand("insertText", false, text);
  return arrived();
}
