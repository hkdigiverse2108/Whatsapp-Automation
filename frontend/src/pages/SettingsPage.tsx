import { useLive } from "../services/live";
import { PasswordField } from "../components/PasswordField";
import React, { useCallback, useEffect, useState } from "react";
import { Database, RotateCcw, Save, Trash2 } from "lucide-react";
import { api, formatDateTime } from "../services/api";
import { AppSettings } from "../types";
import { ConfirmDialog } from "../components/ui/Modal";
import { useToast } from "../components/ui/Toast";
import { Select } from "../components/ui/Select";

interface SettingsPageProps {
  onSettingsChanged: () => Promise<void>;
}

const TIMEZONES = [
  "Asia/Kolkata",
  "UTC",
  "Asia/Dubai",
  "Asia/Singapore",
  "Europe/London",
  "America/New_York",
];

export const SettingsPage: React.FC<SettingsPageProps> = ({
  onSettingsChanged,
}) => {
  const { notify } = useToast();
  const [form, setForm] = useState<AppSettings | null>(null);
  const [backups, setBackups] = useState<any[]>([]);
  const dirty = React.useRef(false);
  const [saving, setSaving] = useState(false);
  const [restoreId, setRestoreId] = useState<number | null>(null);
  const [resetOpen, setResetOpen] = useState(false);

  const load = useCallback(async () => {
    const [s, b] = await Promise.all([
      api.get<AppSettings>("/settings"),
      api.get<any[]>("/backups"),
    ]);
    setForm(s);
    setBackups(b);
  }, []);

  useEffect(() => {
    load().catch(() => {});
  }, [load]);

  useLive(() => {
    api
      .get<any[]>("/backups")
      .then(setBackups)
      .catch(() => {});
  });
  useLive(() => {
    if (!dirty.current) void load().catch(() => {});
  }, "preferences");
  if (!form) return null;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.put("/settings", { values: form });
      dirty.current = false;
      await onSettingsChanged();
      notify("Settings saved.", "success");
    } catch (err: any) {
      notify(err.message || "Failed to save settings", "error");
    } finally {
      setSaving(false);
    }
  };

  const createBackup = async () => {
    try {
      const b = await api.post<any>("/backups");
      notify(`Created backup '${b.filename}'.`, "success");
      load();
    } catch (err: any) {
      notify(err.message || "Backup failed", "error");
    }
  };

  return (
    <div className="space-y-6">
      <div className="heading">
        <div>
          <h1>Settings</h1>
          <p>Manage workspace preferences, password security and backups.</p>
        </div>
      </div>
      <form
        onChange={() => {
          dirty.current = true;
        }}
        onSubmit={save}
        className="hk-card p-6 space-y-5"
      >
        <div>
          <h2 className="text-base font-semibold">
            Workspace & Workload Settings
          </h2>
          <p className="text-xs text-slate-500">
            Preferences are saved to this workspace in MongoDB.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="hk-label">Application Name</label>
            <input
              className="hk-input"
              value={form.app_name}
              onChange={(e) => setForm({ ...form, app_name: e.target.value })}
            />
          </div>
          <div>
            <label className="hk-label">Company Name</label>
            <input
              className="hk-input"
              value={form.company_name}
              onChange={(e) =>
                setForm({ ...form, company_name: e.target.value })
              }
            />
          </div>
          <div>
            <label className="hk-label">Default Country Code</label>
            <input
              className="hk-input"
              value={form.default_country_code}
              onChange={(e) =>
                setForm({ ...form, default_country_code: e.target.value })
              }
            />
          </div>
          <div>
            <label className="hk-label">Timezone</label>
            <Select
              value={form.timezone}
              onChange={(val) => setForm({ ...form, timezone: val })}
              options={TIMEZONES.map((tz) => ({ value: tz, label: tz }))}
            />
          </div>
          <div>
            <label className="hk-label">Default Per-Campaign Daily Limit</label>
            <input
              type="number"
              min={1}
              className="hk-input"
              value={form.default_daily_limit}
              onChange={(e) =>
                setForm({
                  ...form,
                  default_daily_limit: Number(e.target.value) || 70,
                })
              }
            />
          </div>
          <div>
            <label className="hk-label">
              Overall Daily Workload Limit (All Campaigns)
            </label>
            <input
              type="number"
              min={1}
              className="hk-input"
              value={form.overall_daily_limit}
              onChange={(e) =>
                setForm({
                  ...form,
                  overall_daily_limit: Number(e.target.value) || 100,
                })
              }
            />
          </div>
          <div>
            <label className="hk-label">Theme</label>
            <Select
              value={form.theme}
              onChange={(val) =>
                setForm({ ...form, theme: val as "light" | "dark" })
              }
              options={[
                { value: "light", label: "Light Mode" },
                { value: "dark", label: "Dark Mode" },
              ]}
            />
          </div>
        </div>

        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={Boolean(form.auto_local_backup)}
            onChange={(e) =>
              setForm({ ...form, auto_local_backup: e.target.checked })
            }
          />
          Back up this workspace when it first opens after server startup
        </label>

        <div className="flex justify-end">
          <button type="submit" disabled={saving} className="hk-btn-primary">
            <Save className="w-4 h-4" />
            {saving ? "Saving..." : "Save Settings"}
          </button>
        </div>
      </form>

      <form
        className="hk-card p-6 space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          let form = e.currentTarget;
          try {
            await api.post(
              "/auth/change-password",
              Object.fromEntries(new FormData(form)),
            );
            notify("Password changed. Please sign in again.", "success");
            window.dispatchEvent(new Event("expired"));
          } catch (e: any) {
            notify(e.message, "error");
          }
        }}
      >
        <h2 className="text-base font-semibold">Change your password</h2>
        <div className="grid sm:grid-cols-3 gap-3">
          <PasswordField name="new_password" label="New password" />
          {["current_password", "confirm_password"].map((k) => (
            <label key={k} className="capitalize">
              {k.replace("_", " ")}
              <input
                className="hk-input mt-1"
                type="password"
                required
                minLength={10}
                maxLength={72}
                name={k}
              />
            </label>
          ))}
        </div>
        <button className="hk-btn-secondary">Change password</button>
      </form>
      {/* Backups */}
      <div className="hk-card p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold">MongoDB snapshots</h3>
            <p className="text-xs text-slate-500">
              Contact lists, groups, templates and campaign records for the
              current mode.
            </p>
          </div>
          <button
            type="button"
            onClick={createBackup}
            className="hk-btn-primary"
          >
            <Database className="w-4 h-4" />
            Create Backup Now
          </button>
        </div>

        <div className="overflow-auto max-h-72 border border-slate-200 dark:border-slate-800 rounded-xl">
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
                  <td className="px-3 py-2">
                    {Math.round(b.file_size_bytes / 1024)} KB
                  </td>
                  <td className="px-3 py-2 text-slate-400">
                    {formatDateTime(b.created_at)}
                  </td>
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
          <h3 className="text-sm font-semibold text-red-600 dark:text-red-400">
            Reset Application
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Automatically saves a safety backup before clearing contacts,
            templates, campaigns and batches. Activity and delivery history are
            retained.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setResetOpen(true)}
          className="hk-btn-danger"
        >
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
            notify("Database restored successfully.", "success");
            setRestoreId(null);
            await onSettingsChanged();
            load();
          } catch (err: any) {
            notify(err.message || "Restore failed", "error");
          }
        }}
        title="Restore Database Backup"
        description="Restore the current workspace and pause restored campaigns? Delivery history and opt-outs are preserved."
        confirmLabel="Restore Backup"
      />

      <ConfirmDialog
        open={resetOpen}
        onClose={() => setResetOpen(false)}
        onConfirm={async () => {
          try {
            await api.post("/settings/reset");
            notify(
              "Application reset complete. A safety backup was preserved.",
              "success",
            );
            setResetOpen(false);
            await onSettingsChanged();
            load();
          } catch (err: any) {
            notify(err.message || "Reset failed", "error");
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
