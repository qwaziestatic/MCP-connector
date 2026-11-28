// The content script's detection, run against ChatGPT's page as it is now and
// as it was before, so a change for one never breaks the other.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { parseHTML } from "linkedom";
import { assistantReplies, callBlocks, findComposer, messageIdOf, scanPage, SELECTORS } from "./selectors.ts";

const fixtures = join(dirname(fileURLToPath(import.meta.url)), "fixtures");

async function load(file: string): Promise<Document> {
  return parseHTML(await readFile(join(fixtures, file), "utf8")).document as unknown as Document;
}

/** Replaces an element with a plain div holding the same children, so no rule for it matches any more. */
function plainDiv(document: Document, element: Element): void {
  const div = document.createElement("div");
  div.append(...element.childNodes);
  element.replaceWith(div);
}

const texts = (blocks: ReadonlyArray<{ readonly text: string }>) => blocks.map((block) => block.text);

const PAGES = [
  {
    name: "the November 2026 page",
    file: "chatgpt-2026-11.html",
    newestId: "m-reply-2",
    firstId: "m-reply-1"
  },
  {
    name: "the earlier page",
    file: "chatgpt-earlier.html",
    newestId: "a-2",
    firstId: "a-1"
  }
] as const;

for (const page of PAGES) {
  describe(`detection on ${page.name}`, () => {
    it("finds the mcp-call blocks of the newest reply, and nothing else", async () => {
      const scan = scanPage(await load(page.file));

      assert.equal(scan.messageId, page.newestId);
      // Not the json block, not the inline `mcp-call` in prose, not the user's example, not the earlier reply's.
      assert.deepEqual(texts(scan.blocks), [
        '{"tool": "filesystem_inspect_workspace", "arguments": {}}',
        '{"tool": "filesystem_read_file", "arguments": {"path": "README.md", "startLine": 1, "maxLines": 40}}'
      ]);
      assert.equal(scan.problem, null);
      assert.equal(scan.generating, false);
    });

    it("finds every reply in page order, and only the assistant's", async () => {
      const replies = assistantReplies(await load(page.file));
      assert.deepEqual(replies.map(messageIdOf), [page.firstId, page.newestId]);
      assert.deepEqual(texts(callBlocks(replies[0]!)), ['{"tool": "workspace_get_selected", "arguments": {}}']);
    });

    it("finds the chat box", async () => {
      assert.notEqual(findComposer(await load(page.file)), null);
    });

    it("says the replies are not recognised when no reply rule matches", async () => {
      const document = await load(page.file);
      // What happened on 28 November 2026: the replies lost the markup the rules knew.
      for (const attribute of ["data-conversation-role", "data-chatgpt-search-unit-key", "data-message-author-role"]) {
        for (const element of document.querySelectorAll(`[${attribute}]`)) element.removeAttribute(attribute);
      }
      const scan = scanPage(document);
      assert.deepEqual([scan.problem, scan.blocks.length, scan.messageId], ["replies", 0, null]);
    });

    it("says the requests are not recognised when the reply is found but no code block rule matches", async () => {
      const document = await load(page.file);
      for (const selector of SELECTORS.codeBlock) {
        for (const block of document.querySelectorAll(selector)) plainDiv(document, block);
      }
      const scan = scanPage(document);
      assert.deepEqual([scan.problem, scan.blocks.length, scan.messageId], ["requests", 0, page.newestId]);
    });

    it("has no problem with a reply that holds no request, even when its prose mentions mcp-call", async () => {
      const document = await load(page.file);
      const newest = assistantReplies(document).at(-1)!;
      for (const selector of SELECTORS.codeBlock) {
        for (const block of newest.querySelectorAll(selector)) block.remove();
      }
      const scan = scanPage(document);
      assert.deepEqual([scan.problem, scan.blocks.length], [null, 0]);
    });

    it("says the chat box is not recognised when no chat box rule matches", async () => {
      const document = await load(page.file);
      for (const form of document.querySelectorAll("form")) form.remove();
      const scan = scanPage(document);
      assert.equal(scan.problem, "chat-box");
      // The requests are still found.
      assert.equal(scan.blocks.length, 2);
    });

    it("reports a reply as being written while a stop button shows", async () => {
      const document = await load(page.file);
      document.querySelector("form")!.insertAdjacentHTML("beforeend", '<button data-testid="stop-button" aria-label="Stop streaming"></button>');
      assert.equal(scanPage(document).generating, true);
    });
  });
}

describe("the November 2026 page's rules", () => {
  it("find the replies by either new rule alone", async () => {
    const withoutHeadings = await load("chatgpt-2026-11.html");
    for (const heading of withoutHeadings.querySelectorAll("[data-conversation-role]")) heading.remove();
    assert.deepEqual(assistantReplies(withoutHeadings).map(messageIdOf), ["m-reply-1", "m-reply-2"]);

    const withoutKeys = await load("chatgpt-2026-11.html");
    for (const element of withoutKeys.querySelectorAll("[data-chatgpt-search-unit-key]")) element.removeAttribute("data-chatgpt-search-unit-key");
    assert.deepEqual(assistantReplies(withoutKeys).map(messageIdOf), ["m-reply-1", "m-reply-2"]);
  });

  it("take the message id from the first attribute that has one", async () => {
    const document = await load("chatgpt-2026-11.html");
    for (const element of document.querySelectorAll("[data-chatgpt-selection-message-id]")) {
      element.removeAttribute("data-chatgpt-selection-message-id");
    }
    assert.equal(scanPage(document).messageId, "dil-reply-2");
    for (const element of document.querySelectorAll("[data-dil-message-id]")) element.removeAttribute("data-dil-message-id");
    assert.equal(scanPage(document).messageId, null);
  });

  it("find no requests and no problem on a new chat with no turns yet", async () => {
    const document = await load("chatgpt-2026-11.html");
    document.querySelector("main")!.replaceChildren();
    const scan = scanPage(document);
    assert.deepEqual([scan.problem, scan.blocks.length, scan.messageId], [null, 0, null]);
  });
});

describe("the earlier page's rules", () => {
  it("recognise a request by the code's language class alone, or by the header's label alone", async () => {
    const byClass = await load("chatgpt-earlier.html");
    for (const label of byClass.querySelectorAll("pre div")) {
      if (label.childElementCount === 0 && label.textContent === "mcp-call") label.remove();
    }
    assert.equal(scanPage(byClass).blocks.length, 2);

    const byLabel = await load("chatgpt-earlier.html");
    for (const code of byLabel.querySelectorAll("code")) code.classList.remove("language-mcp-call");
    assert.equal(scanPage(byLabel).blocks.length, 2);
  });
});
