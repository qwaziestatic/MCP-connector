// Pairing with MCP Connector: three numbered steps, the form, and the status
// line under them. The side panel's Connection tab and the options page both
// show this one form.
//
// The key is handled as the options page always did: it is read from the
// field when the form is sent, the field is cleared at once, and the key goes
// straight to the background worker, which alone keeps it. Nothing here holds
// on to it, and it is never shown again.
import { ask, button, element, messageOf } from "./ask.ts";
import { DEFAULT_PORT, RELEASES_URL } from "./lib/mcp-client.ts";
import { describeStatus, pillFor } from "./lib/status.ts";
import type { ConnectionStatus } from "./lib/worker.ts";

export interface PairingForm {
  /** The steps, the form and the status line, to put on the page. */
  readonly root: HTMLElement;
  /** Asks the worker for the status again. */
  check(): Promise<void>;
}

/** The status pill: a dot and a word or two. Shared with the panel's header. */
export function statusPill(status: ConnectionStatus | null, pill: HTMLElement = element("span")): HTMLElement {
  const { label, tone } = pillFor(status);
  pill.className = `pill ${tone}`;
  pill.replaceChildren(element("span", { className: "dot" }), document.createTextNode(label));
  return pill;
}

/** Text with some words in bold: ["Open the ", ["Web chats"], " tab"]. */
function sentence(parts: ReadonlyArray<string | readonly [string]>): HTMLElement {
  return element("p", {}, parts.map((part) => typeof part === "string" ? document.createTextNode(part) : element("strong", { text: part[0] })));
}

function step(number: number, body: readonly Node[]): HTMLElement {
  return element("li", {}, [
    element("span", { className: "step-number", text: String(number) }),
    element("div", { className: "step-body" }, body)
  ]);
}

/** Builds the form. `onStatus` hears every status the form gets from the worker. */
export function createPairingForm(onStatus: (status: ConnectionStatus) => void = () => undefined): PairingForm {
  const keyInput = element("input");
  keyInput.id = "browser-key";
  keyInput.type = "password";
  keyInput.autocomplete = "off";
  keyInput.spellcheck = false;
  keyInput.required = true;
  keyInput.placeholder = "Paste the key from MCP Connector";
  const keyLabel = element("label", { text: "Browser key" });
  keyLabel.htmlFor = keyInput.id;
  const saved = element("p", { className: "muted small" });

  const portInput = element("input");
  portInput.id = "port";
  portInput.type = "number";
  portInput.min = "1";
  portInput.max = "65535";
  portInput.step = "1";
  portInput.required = true;
  portInput.value = String(DEFAULT_PORT);
  const portLabel = element("label", { text: "Port" });
  portLabel.htmlFor = portInput.id;
  // A port the user typed is kept until the form is sent, even if the status is checked again meanwhile.
  let portEdited = false;
  portInput.addEventListener("input", () => { portEdited = true; });

  const connect = element("button", { className: "primary", text: "Connect" });
  connect.type = "submit";

  const form = element("form", { className: "pairing-form" }, [
    element("ol", { className: "steps" }, [
      step(1, [sentence(["In the MCP Connector app, open the ", ["Web chats"], " tab and click ", ["Create key"], "."])]),
      step(2, [
        sentence(["Paste the key here."]),
        element("div", { className: "field" }, [keyLabel, keyInput]),
        saved
      ]),
      step(3, [
        sentence([`Leave the port at ${DEFAULT_PORT} unless you changed it, then click `, ["Connect"], "."]),
        element("div", { className: "field" }, [portLabel, portInput]),
        element("div", { className: "actions" }, [connect])
      ])
    ])
  ]);
  form.autocomplete = "off";

  const pill = statusPill(null);
  const statusText = element("p", { className: "status-text", text: "Checking…" });
  statusText.setAttribute("role", "status");
  const actions = element("div", { className: "actions" });
  const statusBox = element("div", { className: "connection-status" }, [pill, statusText, actions]);

  const show = (status: ConnectionStatus): void => {
    const line = describeStatus(status);
    statusPill(status, pill);
    statusText.textContent = line.text;
    if (!portEdited) portInput.value = String(status.port);
    saved.textContent = status.state === "not-paired"
      ? "No key is saved."
      : "A key is saved. It is not shown here; paste a key only to replace it.";
    actions.replaceChildren();
    if (line.actions.includes("retry")) actions.append(button("Check again", () => void check()));
    if (line.actions.includes("releases")) {
      const link = element("a", { text: "Get MCP Connector" });
      link.href = RELEASES_URL;
      link.target = "_blank";
      link.rel = "noreferrer";
      actions.append(link);
    }
    if (status.state !== "not-paired") {
      actions.append(button("Forget the key", () => void run(() => ask<ConnectionStatus>({ type: "forget-pairing" })), "quiet"));
    }
  };

  const run = async (action: () => Promise<ConnectionStatus>): Promise<void> => {
    statusPill(null, pill);
    statusText.textContent = "Checking…";
    try {
      const status = await action();
      show(status);
      onStatus(status);
    } catch (error) {
      // The worker did not answer: say why, and count it as not connected.
      const failed: ConnectionStatus = { state: "error", port: Number(portInput.value) || DEFAULT_PORT, message: messageOf(error) };
      statusPill(failed, pill);
      statusText.textContent = failed.message;
      onStatus(failed);
    }
  };

  const check = (): Promise<void> => run(() => ask<ConnectionStatus>({ type: "get-status" }));

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const browserKey = keyInput.value;
    const port = Number(portInput.value);
    keyInput.value = "";
    portEdited = false;
    void run(() => ask<ConnectionStatus>({ type: "save-pairing", browserKey, port }));
  });

  return { root: element("section", { className: "section pairing" }, [form, statusBox]), check };
}
