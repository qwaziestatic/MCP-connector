// What the content script remembers between scans of the page, so it reports
// only what has settled.
//
// A block counts as finished once its text has stayed the same for
// SETTLED_AFTER_MS. The page's "stop" button used to say when a reply was
// still being written, but it was not seen on the November 2026 page, so this
// does not rely on it. ChatGPT writes a reply a few characters at a time, so a
// block that is still being written changes well within that time.
//
// A part of the page that is not recognised is reported only once it has
// stayed so for a few seconds, so a reply that has not appeared yet does not
// make the panel warn for a moment.
import type { PageProblem } from "./messages.ts";

export const SETTLED_AFTER_MS = 1_000;
export const UNRECOGNISED_AFTER_MS = 5_000;

export interface PageWatch {
  /** The blocks whose text has not changed for SETTLED_AFTER_MS, and whether any others are still changing. */
  settled<T extends { readonly key: string; readonly text: string }>(blocks: readonly T[]): { readonly settled: T[]; readonly changing: boolean };
  /** The problem to report: the one seen now, once it has lasted UNRECOGNISED_AFTER_MS. */
  problem(seen: PageProblem | null): PageProblem | null;
}

export function createPageWatch(now: () => number = Date.now): PageWatch {
  /** Each block's text, and when the block was first seen with it. */
  let seen = new Map<string, { readonly text: string; readonly since: number }>();
  let problemSince: number | null = null;
  return {
    settled(blocks) {
      const time = now();
      const next = new Map<string, { text: string; since: number }>();
      for (const block of blocks) {
        const before = seen.get(block.key);
        next.set(block.key, before !== undefined && before.text === block.text ? before : { text: block.text, since: time });
      }
      seen = next;
      const settled = blocks.filter((block) => time - next.get(block.key)!.since >= SETTLED_AFTER_MS);
      return { settled, changing: settled.length < blocks.length };
    },
    problem(current) {
      if (current === null) {
        problemSince = null;
        return null;
      }
      problemSince ??= now();
      return now() - problemSince >= UNRECOGNISED_AFTER_MS ? current : null;
    }
  };
}
