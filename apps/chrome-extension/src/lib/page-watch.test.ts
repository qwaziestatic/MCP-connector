import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { mergeChatCards, type CardLike } from "./cards.ts";
import { createPageWatch, SETTLED_AFTER_MS, UNRECOGNISED_AFTER_MS } from "./page-watch.ts";

describe("settled blocks", () => {
  const keys = (result: { settled: ReadonlyArray<{ key: string }> }) => result.settled.map((block) => block.key);

  it("are reported once their text has not changed for a second, however often the page is read", () => {
    let time = 0;
    const watch = createPageWatch(() => time);
    const block = (text: string) => [{ key: "m1:0", text }];
    assert.deepEqual(watch.settled(block('{"tool": "files')), { settled: [], changing: true });
    // Two reads close together while it is written: still changing.
    time = 400;
    assert.deepEqual(watch.settled(block('{"tool": "filesystem_read_file"}')), { settled: [], changing: true });
    time = 500;
    assert.deepEqual(watch.settled(block('{"tool": "filesystem_read_file"}')), { settled: [], changing: true });
    time = 400 + SETTLED_AFTER_MS;
    assert.deepEqual(watch.settled(block('{"tool": "filesystem_read_file"}')), {
      settled: [{ key: "m1:0", text: '{"tool": "filesystem_read_file"}' }],
      changing: false
    });
  });

  it("are judged one by one, so a finished block shows while the next is still written", () => {
    let time = 0;
    const watch = createPageWatch(() => time);
    watch.settled([{ key: "m1:0", text: "first" }]);
    time = SETTLED_AFTER_MS;
    const result = watch.settled([{ key: "m1:0", text: "first" }, { key: "m1:1", text: "sec" }]);
    assert.deepEqual([keys(result), result.changing], [["m1:0"], true]);
    time += 300;
    assert.deepEqual(keys(watch.settled([{ key: "m1:0", text: "first" }, { key: "m1:1", text: "second" }])), ["m1:0"]);
  });

  it("start again for a new reply, and when a block disappears", () => {
    let time = 0;
    const watch = createPageWatch(() => time);
    watch.settled([{ key: "m1:0", text: "same" }]);
    time = SETTLED_AFTER_MS;
    assert.deepEqual(keys(watch.settled([{ key: "m2:0", text: "same" }])), []);
    watch.settled([]);
    time = 2 * SETTLED_AFTER_MS;
    assert.deepEqual(keys(watch.settled([{ key: "m2:0", text: "same" }])), []);
  });

  it("report nothing changing when there are no blocks", () => {
    assert.deepEqual(createPageWatch().settled([]), { settled: [], changing: false });
  });
});

describe("an unrecognised page", () => {
  it("is reported only once it has stayed so for a few seconds", () => {
    let time = 0;
    const watch = createPageWatch(() => time);
    assert.equal(watch.problem("replies"), null);
    time = UNRECOGNISED_AFTER_MS - 1;
    assert.equal(watch.problem("replies"), null);
    time = UNRECOGNISED_AFTER_MS;
    assert.equal(watch.problem("replies"), "replies");
    // The latest problem is the one reported.
    assert.equal(watch.problem("requests"), "requests");
  });

  it("is forgotten as soon as the page is recognised again", () => {
    let time = 0;
    const watch = createPageWatch(() => time);
    watch.problem("replies");
    time = 4_000;
    assert.equal(watch.problem(null), null);
    time = 6_000;
    // A reply that was slow to appear does not carry the earlier wait over.
    assert.equal(watch.problem("replies"), null);
    time = 6_000 + UNRECOGNISED_AFTER_MS;
    assert.equal(watch.problem("replies"), "replies");
  });
});

describe("mergeChatCards", () => {
  type Card = CardLike & { readonly text: string };
  const create = (block: { id: string; text: string }): Card => ({ id: block.id, text: block.text, origin: "chat", state: null });

  it("adds new requests from the chat first, in page order", () => {
    assert.deepEqual(
      mergeChatCards<Card>([], [{ id: "a", text: "1" }, { id: "b", text: "2" }], create).map((card) => card.id),
      ["b", "a"]
    );
  });

  it("drops requests from the chat that the page no longer shows and were not run", () => {
    const cards: Card[] = [
      { id: "partial", text: '{"tool": "fi', origin: "chat", state: null },
      { id: "ran", text: "{}", origin: "chat", state: { phase: "done" } },
      { id: "pasted:1", text: "{}", origin: "pasted", state: null }
    ];
    // A block seen half written is replaced by the finished one, which has a new id.
    assert.deepEqual(
      mergeChatCards(cards, [{ id: "finished", text: '{"tool": "filesystem_read_file"}' }], create).map((card) => card.id),
      ["finished", "ran", "pasted:1"]
    );
  });

  it("keeps a request the page still shows, with its state", () => {
    const cards: Card[] = [{ id: "a", text: "{}", origin: "chat", state: null }];
    const merged = mergeChatCards(cards, [{ id: "a", text: "{}" }], create);
    assert.equal(merged[0], cards[0]);
    assert.equal(merged.length, 1);
  });
});
