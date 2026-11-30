// The options page: the same pairing steps and form as the side panel's
// Connection tab, and what the extension does.
import { createPairingForm } from "./pairing.ts";

const pairing = createPairingForm();
document.getElementById("pairing")!.replaceWith(pairing.root);
void pairing.check();
