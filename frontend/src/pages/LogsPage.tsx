import React, { useCallback, useEffect, useState } from 'react';
import { Activity, RefreshCw } from 'lucide-react';
import { api, formatDateTime } from '../services/api';
import { EmptyState } from '../components/ui/EmptyState';

interface LogItem {
  id: number;
  category: string;
  action: string;
  severity: string;
  summary: string;
  details: Record<string, unknown> | null;
  created_at: string;
}

export const LogsPage: React.FC<{ demoMode: boolean; refreshTick: number }> = ({ demoMode, refreshTick }) => {
  const [logs, setLogs] = useState<LogItem[]>([]);
  const [category, setCategory] = useState('all');
  const [severity, setSeverity] = useState('all');

  const load = useCallback(async () => {
    const qs = new URLSearchParams({ demo: String(demoMode), category, severity, limit: '200' });
    const res = await api.get<LogItem[]>(`/activity-logs?${qs}`);
    setLogs(res);
  }, [demoMode, category, severity]);

  useEffect(() => {
    load().catch(() => {});
  }, [load, refreshTick]);

  return (
    <div className="space-y-6">
      <div className="hk-card p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          <select className="hk-input w-auto min-w-[160px]" value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="all">All Categories</option>
            <option value="import">Imports</option>
            <option value="campaign">Campaigns</option>
            <option value="batch">Batches</option>
            <option value="message">Messages</option>
            <option value="consent">Consent / Opt-out</option>
            <option value="whatsapp">WhatsApp Session</option>
            <option value="system">System / Backups</option>
            <option value="settings">Settings</option>
          </select>
          <select className="hk-input w-auto min-w-[140px]" value={severity} onChange={(e) => setSeverity(e.target.value)}>
            <option value="all">All Severities</option>
            <option value="info">Info</option>
            <option value="success">Success</option>
            <option value="warning">Warning</option>
            <option value="error">Error</option>
          </select>
        </div>
        <button type="button" onClick={load} className="hk-btn-secondary">
          <RefreshCw className="w-4 h-4" />
          Refresh
        </button>
      </div>

      <div className="hk-card overflow-hidden">
        {logs.length === 0 ? (
          <EmptyState
            icon={Activity}
            title="No activity logs"
            description="System events, imports, batch runs, and masked message audit logs appear here."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 dark:bg-slate-900/60 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Timestamp</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">Severity</th>
                  <th className="px-4 py-3">Summary (Phone numbers masked)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {logs.map((l) => (
                  <tr key={l.id}>
                    <td className="px-4 py-3 text-xs text-slate-400 whitespace-nowrap">
                      {formatDateTime(l.created_at)}
                    </td>
                    <td className="px-4 py-3 text-xs uppercase tracking-wide font-medium text-slate-600 dark:text-slate-300">
                      {l.category}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-medium ${
                          l.severity === 'success'
                            ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                            : l.severity === 'warning'
                            ? 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                            : l.severity === 'error'
                            ? 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                            : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                        }`}
                      >
                        {l.severity}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs">{l.summary}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
