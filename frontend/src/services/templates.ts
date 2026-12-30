import { MessageTemplate } from "../types";
export function templateText(t: MessageTemplate) {
  return [
    t.header ? "*" + t.header + "*" : "",
    t.body,
    t.footer,
    t.link ? [t.link_label, t.link].filter(Boolean).join(" — ") : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}
