import React, { useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  Laptop,
  LogOut,
  QrCode,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { api, formatDateTime } from '../services/api';
import { WhatsAppStatus } from '../types';
import { StatusBadge } from '../components/ui/StatusBadge';
import { useToast } from '../components/ui/Toast';

interface WhatsAppPageProps {
  status: WhatsAppStatus | null;
  onRefresh: () => Promise<void>;
}

export const WhatsAppPage: React.FC<WhatsAppPageProps> = ({ status, onRefresh }) => {
  const { notify } = useToast();
  const [busy, setBusy] = useState(false);

  const runAction = async (path: string, body?: unknown, successMsg?: string) => {
    setBusy(true);
    try {
      await api.post(path, body);
      await onRefresh();
      if (successMsg) notify(successMsg, 'success');
    } catch (err: any) {
      notify(err.message || 'Action failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      {/* Status Banner */}
      <div className="hk-card p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-4">
            <div
              className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 ${
                status?.is_connected
                  ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                  : 'bg-[#075E54]/10 text-[#075E54] dark:bg-slate-800 dark:text-slate-200'
              }`}
            >
              <QrCode className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2.5 flex-wrap">
                <h2 className="text-lg font-semibold">WhatsApp Web Connection</h2>
                <StatusBadge status={status?.status || 'disconnected'} />
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Last connected: {formatDateTime(status?.last_connected_at)} • Last checked:{' '}
                {formatDateTime(status?.last_checked_at)}
              </p>
              {status?.verification_mode === 'user_confirmed' && status.is_connected && (
                <p className="text-xs text-emerald-600 dark:text-emerald-400 mt-1">
                  Connection state confirmed manually by user inside the dedicated local Chrome profile.
                </p>
              )}
              {status?.last_error && (
                <p className="text-xs text-red-500 mt-1">{status.last_error}</p>
              )}
            </div>
          </div>
        </div>

        {/* Controls */}
        <div className="flex flex-wrap gap-2.5 mt-6 pt-5 border-t border-slate-100 dark:border-slate-800">
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              runAction(
                '/whatsapp/connect',
                undefined,
                'Opened WhatsApp Web in dedicated Chrome profile. Scan QR code, then confirm.'
              )
            }
            className="hk-btn-primary"
          >
            <QrCode className="w-4 h-4" />
            Connect WhatsApp
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() => runAction('/whatsapp/open', undefined, 'Opened WhatsApp Web window.')}
            className="hk-btn-secondary"
          >
            <ExternalLink className="w-4 h-4" />
            Open WhatsApp Web
          </button>

          {!status?.is_connected && (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                runAction(
                  '/whatsapp/confirm-connected',
                  { notes: 'QR code scanned and chats visible' },
                  'WhatsApp Web session confirmed.'
                )
              }
              className="inline-flex items-center gap-2 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-slate-950 font-semibold text-sm px-4 py-2 transition disabled:opacity-50"
            >
              <CheckCircle2 className="w-4 h-4" />
              Confirm Connected
            </button>
          )}

          <button
            type="button"
            disabled={busy}
            onClick={() =>
              runAction('/whatsapp/connect', undefined, 'Reconnecting WhatsApp Web in Chrome profile...')
            }
            className="hk-btn-secondary"
          >
            <RefreshCw className="w-4 h-4" />
            Reconnect
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() => runAction('/whatsapp/disconnect', { expired: false }, 'WhatsApp disconnected.')}
            className="hk-btn-danger"
          >
            <LogOut className="w-4 h-4" />
            Disconnect
          </button>
        </div>
      </div>

      {/* Step-by-Step QR Instructions */}
      <div className="hk-card p-6">
        <h3 className="text-sm font-semibold mb-4">Standard QR Login Workflow</h3>
        <ol className="space-y-3 text-sm text-slate-600 dark:text-slate-300">
          {[
            'Click "Connect WhatsApp" above. HK Connect launches the official https://web.whatsapp.com site inside an isolated local Google Chrome profile.',
            'On your phone, open WhatsApp → Settings / Menu → Linked Devices → Link a Device.',
            'Scan the QR code displayed inside the dedicated Chrome window. Your session stays preserved locally in that Chrome profile.',
            'Once your WhatsApp chats finish loading, click "Confirm Connected" above so HK Connect unlocks live batch workflows.',
            'During batch execution, HK Connect prepares each contact message in WhatsApp Web for your explicit review and manual Send confirmation.',
          ].map((step, i) => (
            <li key={i} className="flex items-start gap-3">
              <span className="w-6 h-6 rounded-full bg-[#075E54] text-white text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                {i + 1}
              </span>
              <span>{step}</span>
            </li>
          ))}
        </ol>
      </div>

      {/* Environment & Privacy Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="hk-card p-5 space-y-2.5">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Laptop className="w-4 h-4 text-[#128C7E]" />
            Local Browser Environment
          </div>
          <div className="text-xs space-y-1.5 text-slate-600 dark:text-slate-300">
            <div>
              <strong>Google Chrome:</strong>{' '}
              {status?.chrome_detected ? (
                <span className="text-emerald-600 dark:text-emerald-400">Detected</span>
              ) : (
                <span className="text-red-500">Not found</span>
              )}
            </div>
            <div className="break-all">
              <strong>Profile Directory:</strong>{' '}
              <code className="text-[11px] bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded">
                {status?.browser_profile_path || 'storage/browser-profile'}
              </code>
            </div>
            <div>
              <strong>Integration Mode:</strong> Dedicated Chrome Profile (System Browser)
            </div>
            <div>
              <strong>Active Batch ID:</strong> {status?.active_batch_id ?? 'None'}
            </div>
          </div>
        </div>

        <div className="hk-card p-5 space-y-2.5 border-l-4 border-l-[#075E54]">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <ShieldCheck className="w-4 h-4 text-[#075E54] dark:text-[#25D366]" />
            Security & Compliance Guarantee
          </div>
          <ul className="text-xs space-y-1.5 text-slate-600 dark:text-slate-300 list-disc pl-4">
            <li>No Meta Cloud API, paid messaging API, or third-party relays used.</li>
            <li>Never asks for WhatsApp passwords, OTPs, or private tokens.</li>
            <li>Never extracts, exports, or displays browser session cookies.</li>
            <li>Never implements ban-evasion or fake human automation tricks.</li>
          </ul>
          <div className="flex items-center gap-1.5 text-[11px] text-amber-700 dark:text-amber-300 pt-1">
            <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
            <span>Do not share or commit the local browser profile directory.</span>
          </div>
        </div>
      </div>
    </div>
  );
};
