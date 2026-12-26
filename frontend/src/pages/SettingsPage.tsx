import React, { useCallback, useEffect, useState } from 'react';
import { Database, RotateCcw, Save, Trash2 } from 'lucide-react';
import { api, formatDateTime } from '../services/api';
import { AppSettings } from '../types';
import { ConfirmDialog } from '../components/ui/Modal';
import { useToast } from '../components/ui/Toast';

interface SettingsPageProps {
  onSettingsChanged: () => Promise<void>;
}

const TIMEZONES = ['Asia/Kolkata', 'UTC', 'Asia/Dubai', 'Asia/Singapore', 'Europe/London', 'America/New_York'];

export const SettingsPage: React.FC<SettingsPageProps> = ({ onSettingsChanged }) => {
  const { notify } = useToast();
  const [form, setForm] = useState<AppSettings | null>(null);
  const [backups, setBackups] = useState<any[]>([]);
  const [saving, setSaving] = useState(false);
  const [restoreId, setRestoreId] = useState<number | null>(null);
  const [resetOpen, setResetOpen] = useState(false);

  const load = useCallback(async () => {
    const [s, b] = await Promise.all([
      api.get<AppSettings>('/settings'),
      api.get<any[]>('/backups'),
    ]);
    setForm(s);
    setBackups(b);
  }, []);

  useEffect(() => {
    load().catch(() => {});
  }, [load]);

  if (!form) return null;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.put('/settings', { values: form });
      await onSettingsChanged();
      notify('Settings saved.', 'success');
    } catch (err: any) {
      notify(err.message || 'Failed to save settings', 'error');
    } finally {
      setSaving(false);
    }
  };

  const createBackup = async () => {
    try {
      const b = await api.post<any>('/backups');
      notify(`Created backup '${b.filename}'.`, 'success');
      load();
    } catch (err: any) {
      notify(err.message || 'Backup failed', 'error');
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <form onSubmit={save} className="hk-card p-6 space-y-5">
        <div>
          <h2 className="text-base font-semibold">Workspace & Workload Settings</h2>
          <p className="text-xs text-slate-500">All settings are stored locally inside SQLite.</p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="hk-label">Application Name</label>
            <input className="hk-input" value={form.app_name} onChange={(e) => setForm({ ...form, app_name: e.target.value })} />
          </div>
          <div>
            <label className="hk-label">Company Name</label>
            <input className="hk-input" value={form.company_name} onChange={(e) => setForm({ ...form, company_name: e.target.value })} />
          </div>
          <div>
            <label className="hk-label">Default Country Code</label>
            <input
              className="hk-input"
              value={form.default_country_code}
              onChange={(e) => setForm({ ...form, default_country_code: e.target.value })}
            />
          </div>
          <div>
            <label className="hk-label">Timezone</label>
            <select className="hk-input" value={form.timezone} onChange={(e) => setForm({ ...form, timezone: e.target.value })}>
              {TIMEZONES.map((tz) => (
                <option key={tz} value={tz}>
                  {tz}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="hk-label">Default Per-Campaign Daily Limit</label>
            <input
              type="number"
              min={1}
              className="hk-input"
              value={form.default_daily_limit}
              onChange={(e) => setForm({ ...form, default_daily_limit: Number(e.target.value) || 70 })}
            />
          </div>
          <div>
            <label className="hk-label">Overall Daily Workload Limit (All Campaigns)</label>
            <input
              type="number"
              min={1}
              className="hk-input"
              value={form.overall_daily_limit}
              onChange={(e) => setForm({ ...form, overall_daily_limit: Number(e.target.value) || 100 })}
            />
          </div>
          <div>
            <label className="hk-label">Theme</label>
            <select
              className="hk-input"
              value={form.theme}
              onChange={(e) => setForm({ ...form, theme: e.target.value as 'light' | 'dark' })}
            >
              <option value="light">Light Mode</option>
              <option value="dark">Dark Mode</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
          <div>
            <label className="hk-label">Browser Profile Location</label>
            <input
              className="hk-input font-mono text-xs"
              value={form.browser_profile_location}
              onChange={(e) => setForm({ ...form, browser_profile_location: e.target.value })}
            />
          </div>
          <div>
            <label className="hk-label">Database Location (read-only)</label>
            <input readOnly className="hk-input font-mono text-xs opacity-75" value={form.database_location} />
          </div>
          <div>
            <label className="hk-label">Export Folder</label>
            <input
              className="hk-input font-mono text-xs"
              value={form.export_folder}
              onChange={(e) => setForm({ ...form, export_folder: e.target.value })}
            />
          </div>
          <div>
            <label className="hk-label">Backup Location</label>
            <input
              className="hk-input font-mono text-xs"
              value={form.backup_location}
              onChange={(e) => setForm({ ...form, backup_location: e.target.value })}
            />
          </div>
        </div>

        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={Boolean(form.auto_local_backup)}
            onChange={(e) => setForm({ ...form, auto_local_backup: e.target.checked })}
          />
          Automatic local SQLite backup on application startup
        </label>

        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-1"
            checked={Boolean(form.auto_send_enabled)}
            onChange={(e) => setForm({ ...form, auto_send_enabled: e.target.checked })}
          />
          <span>
            <span className="font-medium">Auto-Send WhatsApp Messages (Skip Manual Enter)</span>
            <span className="block text-xs text-amber-600 dark:text-amber-400">
              When ON, automatically clicks Send in WhatsApp Web. When OFF, opens chat so you can press Enter manually. (Use with caution — WhatsApp may restrict accounts for automated sending.)
            </span>
          </span>
        </label>

        <div className="flex justify-end">
          <button type="submit" disabled={saving} className="hk-btn-primary">
            <Save className="w-4 h-4" />
            {saving ? 'Saving...' : 'Save Settings'}
          </button>
        </div>
      </form>

      {/* Backups */}
      <div className="hk-card p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold">Local Database Backups</h3>
            <p className="text-xs text-slate-500">Safe SQLite online backups stored privately on your PC.</p>
          </div>
          <button type="button" onClick={createBackup} className="hk-btn-primary">
            <Database className="w-4 h-4" />
            Create Backup Now
          </button>
        </div>

        <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 dark:bg-slate-900">
              <tr>
                <th className="px-3 py-2">Filename</th>
                <th className="px-3 py-2">Type</th>
                <th className="px-3 py-2">Size</th>
                <th className="px-3 py-2">Created</th>
                <th className="px-3 py-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {backups.map((b) => (
                <tr key={b.id}>
                  <td className="px-3 py-2 font-mono">{b.filename}</td>
                  <td className="px-3 py-2 capitalize">{b.backup_type}</td>
                  <td className="px-3 py-2">{Math.round(b.file_size_bytes / 1024)} KB</td>
                  <td className="px-3 py-2 text-slate-400">{formatDateTime(b.created_at)}</td>
                  <td className="px-3 py-2 text-right">
                    <button
                      type="button"
                      onClick={() => setRestoreId(b.id)}
                      className="text-[#128C7E] font-medium hover:underline inline-flex items-center gap-1"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Restore
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Danger Zone */}
      <div className="hk-card p-6 border-red-200 dark:border-red-900/60 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h3 className="text-sm font-semibold text-red-600 dark:text-red-400">Reset Application</h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Automatically saves a safety backup before clearing contacts, campaigns, batches, and logs.
          </p>
        </div>
        <button type="button" onClick={() => setResetOpen(true)} className="hk-btn-danger">
          <Trash2 className="w-4 h-4" />
          Reset All Data
        </button>
      </div>

      <ConfirmDialog
        open={restoreId !== null}
        onClose={() => setRestoreId(null)}
        onConfirm={async () => {
          if (restoreId === null) return;
          try {
            await api.post(`/backups/${restoreId}/restore`);
            notify('Database restored successfully.', 'success');
            setRestoreId(null);
            await onSettingsChanged();
            load();
          } catch (err: any) {
            notify(err.message || 'Restore failed', 'error');
          }
        }}
        title="Restore Database Backup"
        description="Restoring replaces the current active database with the selected backup snapshot. Continue?"
        confirmLabel="Restore Backup"
      />

      <ConfirmDialog
        open={resetOpen}
        onClose={() => setResetOpen(false)}
        onConfirm={async () => {
          try {
            await api.post('/settings/reset');
            notify('Application reset complete. A safety backup was preserved.', 'success');
            setResetOpen(false);
            await onSettingsChanged();
            load();
          } catch (err: any) {
            notify(err.message || 'Reset failed', 'error');
          }
        }}
        title="Reset HK Connect Data"
        description="This deletes all contacts, campaigns, batches, and logs after saving a safety backup. Are you sure?"
        confirmLabel="Yes, Reset Data"
        danger
      />
    </div>
  );
};
