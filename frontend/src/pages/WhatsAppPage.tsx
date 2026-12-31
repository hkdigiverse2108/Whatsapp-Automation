import { useState } from "react";
import {
  QrCode,
  MessagesSquare,
  Smartphone,
  RefreshCw,
  Loader2,
  CheckCircle2,
} from "lucide-react";
import { WhatsAppStatus } from "../types";
import { api } from "../services/api";
import { useToast } from "../components/ui/Toast";
import { ConfirmDialog } from "../components/ui/Modal";
export function WhatsAppPage({
  canInbox,
  status: s,
  onRefresh,
}: {
  canInbox: boolean;
  status: WhatsAppStatus | null;
  onRefresh: () => Promise<void>;
}) {
  const [busy, set] = useState(false);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const { notify } = useToast();
  const ready = s?.is_connected,
    authenticated = s?.state === "authenticated",
    starting = s?.state === "starting" || (busy && !ready),
    linking = ["starting", "qr", "authenticated"].includes(s?.state || "");
  async function run(action: string) {
    set(true);
    try {
      await api.post("/whatsapp/" + action);
      await onRefresh();
    } catch (e: any) {
      notify(e.message, "error");
    } finally {
      set(false);
    }
  }
  return (
    <div className="space-y-6">
      <div className="heading">
        <div>
          <h1>WhatsApp connection</h1>
          <p>Manage the linked device for your account.</p>
        </div>
        <button className="hk-btn-secondary" onClick={onRefresh}>
          <RefreshCw size={16} />
          Refresh status
        </button>
      </div>
      <div className="hk-card grid md:grid-cols-2 overflow-hidden min-h-[380px]">
        <div className="p-8 md:p-12 flex flex-col justify-center">
          <div className="symbol mb-6">
            <Smartphone />
          </div>
          <h1>{ready ? s?.name || "Device connected" : "Link your phone"}</h1>
          {ready ? (
            <p className="mt-3 text-sm muted">Connected · +{s?.number}</p>
          ) : (
            <ol className="steps">
              {[
                "Open WhatsApp on your phone.",
                "Go to Linked devices in Settings or the menu.",
                "Tap Link a device and scan the QR code.",
              ].map((v, i) => (
                <li key={v}>
                  <b>{i + 1}</b>
                  {v}
                </li>
              ))}
            </ol>
          )}
          <div className="flex flex-wrap items-center gap-2.5 mt-6">
            {ready && canInbox && (
              <>
                <button
                  className="hk-btn-primary"
                  onClick={() => (location.hash = "inbox")}
                >
                  Open inbox
                </button>
                <button
                  className="hk-btn-secondary"
                  onClick={() => {
                    sessionStorage.setItem("phone-directory", "1");
                    location.hash = "inbox";
                  }}
                >
                  Phone contacts
                </button>
              </>
            )}
            {!ready && !linking && (
              <button
                disabled={busy}
                className="hk-btn-primary"
                onClick={() => run("connect")}
              >
                <QrCode size={16} />
                Get QR code
              </button>
            )}
            {(linking || ready || s?.state === "error") && (
              <button
                disabled={busy}
                className="hk-btn-secondary"
                onClick={() => setConfirmDisconnect(true)}
              >
                {ready ? "Disconnect" : "Reset"}
              </button>
            )}
          </div>
        </div>
        <div className="wall flex flex-col items-center justify-center p-7 text-center min-h-72">
          {s?.qr ? (
            <div className="flex flex-col items-center gap-3">
              <div className="relative p-2 bg-white rounded-2xl shadow-lg">
                <img
                  src={s.qr}
                  alt="WhatsApp pairing QR code"
                  className="rounded-xl w-64 h-64"
                />
              </div>
              <span className="inline-flex items-center gap-2 text-xs font-medium text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 px-3 py-1 rounded-full">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-ping" />
                Ready to scan — waiting for phone
              </span>
            </div>
          ) : authenticated ? (
            <div className="flex flex-col items-center max-w-xs w-full">
              <div className="relative bg-white dark:bg-slate-800 shadow-lg text-emerald-600 rounded-2xl p-6 mb-4">
                <CheckCircle2 size={64} className="animate-pulse" />
                <Loader2
                  size={24}
                  className="animate-spin text-teal-600 absolute -bottom-2 -right-2 bg-white dark:bg-slate-900 rounded-full p-0.5 shadow"
                />
              </div>
              <p className="font-semibold text-slate-900 dark:text-slate-100">
                QR scanned! Syncing WhatsApp…
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Loading your chats and verifying your linked device.
              </p>
              <div className="w-full h-1.5 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden mt-4">
                <div className="h-full w-2/3 bg-emerald-500 rounded-full animate-pulse" />
              </div>
            </div>
          ) : starting ? (
            <div className="flex flex-col items-center max-w-xs w-full">
              <div className="relative bg-white dark:bg-slate-800 shadow-lg text-teal-700 rounded-2xl p-6 mb-4">
                <QrCode size={64} className="opacity-40 animate-pulse" />
                <Loader2
                  size={32}
                  className="animate-spin text-teal-600 absolute inset-0 m-auto"
                />
              </div>
              <p className="font-semibold text-slate-900 dark:text-slate-100">
                Starting WhatsApp Web…
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Launching browser and generating your QR code.
              </p>
              <div className="w-full h-1.5 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden mt-4">
                <div className="h-full w-1/2 bg-teal-600 rounded-full animate-pulse" />
              </div>
            </div>
          ) : (
            <>
              <div className="bg-white shadow-lg text-teal-700 rounded-2xl p-6 mb-4">
                {ready ? <MessagesSquare size={75} /> : <QrCode size={75} />}
              </div>
              <p>
                {ready
                  ? "Your inbox is ready."
                  : s?.state === "error"
                    ? s.error || "Pairing ended. Request a new code."
                    : "Your QR code will appear here."}
              </p>
            </>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={confirmDisconnect}
        onClose={() => setConfirmDisconnect(false)}
        onConfirm={async () => {
          setConfirmDisconnect(false);
          await run("disconnect");
        }}
        title={ready ? "Disconnect WhatsApp" : "Reset Pairing Session"}
        description="Clear the linked WhatsApp session for your account?"
        confirmLabel={ready ? "Disconnect" : "Reset"}
        danger
        loading={busy}
      />
    </div>
  );
}
