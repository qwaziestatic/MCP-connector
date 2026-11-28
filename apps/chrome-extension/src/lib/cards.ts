// The side panel's list of requests for one tab, kept in step with what the
// content script reports.
import type { PageBlock } from "./messages.ts";

export interface CardLike {
  readonly id: string;
  readonly origin: "chat" | "pasted";
  /** Null until the user clicks Run. */
  readonly state: unknown;
}

/**
 * The cards after a report from the page, newest first. A request found in
 * the chat that the user has not run disappears when the page no longer
 * shows it, for example once a block that was still being written is
 * finished and so has a new id. Requests that were run or pasted stay.
 */
export function mergeChatCards<C extends CardLike>(
  cards: readonly C[],
  blocks: readonly PageBlock[],
  create: (block: PageBlock) => C
): C[] {
  const shown = new Set(blocks.map((block) => block.id));
  const kept = cards.filter((card) => card.origin !== "chat" || card.state !== null || shown.has(card.id));
  const added = blocks.filter((block) => !kept.some((card) => card.id === block.id)).map(create);
  return [...added.reverse(), ...kept];
}
