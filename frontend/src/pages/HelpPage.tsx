import { MessagesSquare, FolderPlus, Send, ShieldCheck } from "lucide-react";
export const HelpPage = () => (
  <>
    <div className="heading">
      <div>
        <h1>Help center</h1>
        <p>Start with a group and a test message.</p>
      </div>
    </div>
    <div className="grid md:grid-cols-2 gap-5">
      {(
        [
          [
            FolderPlus,
            "Organize contacts",
            "Create a group in Contacts. Use Add Contact to create a member, or Add existing contacts to select people already saved. For Excel or CSV, import the list with the same group name. A campaign needs documented opt-in.",
            "contacts",
          ],
          [
            MessagesSquare,
            "Link a device",
            "Open WhatsApp, request a QR code and scan it with your phone using Linked devices. Each account controls its own connection. Opening a chat marks it read. Disconnect before moving devices.",
            "whatsapp",
          ],
          [
            Send,
            "Review daily batches",
            "Choose a group, a ready template and a daily limit in Campaigns. Open the scheduled batch and review each message. Check uncertain sends in WhatsApp before resolving them in batch details. A server acknowledgement does not establish delivery.",
            "batches",
          ],
          [
            ShieldCheck,
            "Respect opt-outs",
            "Record any unsubscribe request in Contacts immediately. A STOP reply needs manual processing.",
            "contacts",
          ],
        ] as const
      ).map(([Icon, title, body, page]) => (
        <div key={title} className="hk-card p-6 space-y-4">
          <span className="symbol">
            <Icon />
          </span>
          <h2 className="font-semibold text-lg">{title}</h2>
          <p className="muted">{body}</p>
          <button
            className="hk-btn-secondary capitalize"
            onClick={() => (location.hash = page)}
          >
            Open {page}
          </button>
        </div>
      ))}
    </div>
  </>
);
