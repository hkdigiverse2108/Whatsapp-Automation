import { useLive } from "../services/live";
import { PasswordField } from "../components/PasswordField";
import React, { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  Database,
  Eye,
  EyeOff,
  RotateCcw,
  Save,
  Trash2,
  Upload,
} from "lucide-react";
import defaultLogoMark from "../assets/logo-mark.png";
import { api, formatDateTime } from "../services/api";
import { AppSettings } from "../types";
import { ConfirmDialog } from "../components/ui/Modal";
import { useToast } from "../components/ui/Toast";
import { Select } from "../components/ui/Select";

interface SettingsPageProps {
  onSettingsChanged: () => Promise<void>;
  isSuperAdmin?: boolean;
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
  isSuperAdmin = false,
}) => {
  const { notify } = useToast();
  const [form, setForm] = useState<AppSettings | null>(null);
  const [backups, setBackups] = useState<any[]>([]);
  const dirty = React.useRef(false);
  const [saving, setSaving] = useState(false);
  const [savedAnim, setSavedAnim] = useState(false);
  const [restoreId, setRestoreId] = useState<number | null>(null);
  const [resetOpen, setResetOpen] = useState(false);
  const [pwdChallenge, setPwdChallenge] = useState("");
  const [pwdEmail, setPwdEmail] = useState("");
  const [pwdCode, setPwdCode] = useState("");
  const [pwdBusy, setPwdBusy] = useState(false);
  const [showCurrentPwd, setShowCurrentPwd] = useState(false);
  const [showConfirmPwd, setShowConfirmPwd] = useState(false);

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
      await api.put("/settings", form);
      dirty.current = false;
      await onSettingsChanged();
      setSavedAnim(true);
      setTimeout(() => setSavedAnim(false), 1800);
      notify("Settings saved and branding updated.", "success");
    } catch (err: any) {
      notify(err.message || "Failed to save settings", "error");
    } finally {
      setSaving(false);
    }
  };

  const handleLogoFile = (file?: File) => {
    if (!file || !form) return;
    if (
      file.size > 2097152 ||
      !["image/jpeg", "image/png", "image/webp"].includes(file.type)
    ) {
      notify("Choose a PNG, JPEG or WebP logo up to 2 MB.", "error");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      dirty.current = true;
      setForm({ ...form, app_logo: String(reader.result || "") });
    };
    reader.readAsDataURL(file);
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
          {isSuperAdmin && (
            <div className="sm:col-span-2">
              <label className="hk-label">Application Logo (Sidebar &amp; Favicon)</label>
              <div className="flex flex-wrap items-center gap-4">
                <div
                  className={`uploadBox flex-1 min-w-[240px] cursor-pointer transition-all duration-300 ${
                    savedAnim ? "ring-2 ring-emerald-500 scale-[1.01]" : ""
                  }`}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    handleLogoFile(e.dataTransfer.files[0]);
                  }}
                >
                  <img
                    src={form.app_logo || defaultLogoMark}
                    alt="Application logo preview"
                    className={`w-11 h-11 rounded-xl object-contain transition-transform duration-500 ${
                      savedAnim ? "scale-110" : ""
                    }`}
                  />
                  <label className="flex-1 cursor-pointer">
                    <span className="inline-flex items-center gap-1.5 text-sm font-medium">
                      <Upload size={15} />
                      {form.app_logo ? "Change application logo" : "Upload application logo"}
                    </span>
                    <small className="block muted">
                      PNG, JPG, WebP · up to 2 MB · updates sidebar, loader &amp; browser favicon
                    </small>
                    <input
                      type="file"
                      className="sr-only"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={(e) => {
                        handleLogoFile(e.target.files?.[0]);
                        e.target.value = "";
                      }}
                    />
                  </label>
                </div>
                {form.app_logo && (
                  <button
                    type="button"
                    className="hk-btn-secondary"
                    onClick={() => {
                      dirty.current = true;
                      setForm({ ...form, app_logo: "" });
                    }}
                  >
                    <RotateCcw className="w-4 h-4" />
                    Reset default
                  </button>
                )}
              </div>
            </div>
          )}
          {isSuperAdmin && (
            <div>
              <label className="hk-label">
                Max Media Upload Limit (MB) — Default 20 MB
              </label>
              <input
                type="number"
                min={1}
                max={100}
                className="hk-input"
                value={form.max_media_mb ?? 20}
                onChange={(e) =>
                  setForm({
                    ...form,
                    max_media_mb: Math.max(
                      1,
                      Math.min(100, Number(e.target.value) || 20),
                    ),
                  })
                }
              />
              <p className="text-xs muted mt-1">
                Applies to images, videos, PDFs, and documents across campaigns,
                bot flows, and inbox (1–100 MB).
              </p>
            </div>
          )}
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
            <label className="hk-label">
              Overall Weekly Workload Limit (All Campaigns)
            </label>
            <input
              type="number"
              min={1}
              className="hk-input"
              value={form.overall_weekly_limit ?? 3000}
              onChange={(e) =>
                setForm({
                  ...form,
                  overall_weekly_limit: Number(e.target.value) || 3000,
                })
              }
            />
          </div>
          <div>
            <label className="hk-label">
              Overall Monthly Workload Limit (All Campaigns)
            </label>
            <input
              type="number"
              min={1}
              className="hk-input"
              value={form.overall_monthly_limit ?? 10000}
              onChange={(e) =>
                setForm({
                  ...form,
                  overall_monthly_limit: Number(e.target.value) || 10000,
                })
              }
            />
          </div>
          <div>
            <label className="hk-label">Theme</label>
            <Select
              value={form.theme}
              onChange={(val) => {
                const next = val as "light" | "dark";
                setForm({ ...form, theme: next });
                document.documentElement.classList.toggle(
                  "dark",
                  next === "dark",
                );
                void api
                  .put("/theme", { theme: next })
                  .then(() => onSettingsChanged())
                  .catch(() => {});
              }}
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
          <button
            type="submit"
            disabled={saving}
            className={`hk-btn-primary transition-all duration-300 ${
              savedAnim ? "bg-emerald-600 scale-105 shadow-md" : ""
            }`}
          >
            {savedAnim ? (
              <CheckCircle2 className="w-4 h-4 animate-bounce" />
            ) : (
              <Save className="w-4 h-4" />
            )}
            {saving ? "Saving..." : savedAnim ? "Saved!" : "Save Settings"}
          </button>
        </div>
      </form>

      {!isSuperAdmin ? (
        <div className="hk-card p-6 space-y-1.5">
          <h2 className="text-base font-semibold">Change your password</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Contact admin to change password.
          </p>
        </div>
      ) : (
        <form
          className="hk-card p-6 space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            if (pwdBusy) return;
            const payload = Object.fromEntries(new FormData(e.currentTarget));
            setPwdBusy(true);
            try {
              if (!pwdChallenge) {
                const r = await api.post<{ challenge: string; email: string }>(
                  "/auth/change-password/request",
                  payload,
                );
                setPwdChallenge(r.challenge);
                setPwdEmail(r.email);
                setPwdCode("");
                notify(`Verification code sent to ${r.email}.`, "success");
              } else {
                await api.post("/auth/change-password", {
                  ...payload,
                  challenge: pwdChallenge,
                  code: pwdCode.trim(),
                });
                notify("Password changed. Please sign in again.", "success");
                window.dispatchEvent(new Event("expired"));
              }
            } catch (err: any) {
              notify(err.message, "error");
            } finally {
              setPwdBusy(false);
            }
          }}
        >
          <h2 className="text-base font-semibold">Change your password</h2>
          <div className="grid sm:grid-cols-3 gap-3">
            <PasswordField name="new_password" label="New password" />
            <label className="capitalize">
              Current password
              <div className="relative mt-1">
                <input
                  className="hk-input pr-10"
                  type={showCurrentPwd ? "text" : "password"}
                  required
                  minLength={1}
                  maxLength={72}
                  name="current_password"
                />
                <button
                  type="button"
                  className="icon absolute right-1 top-1"
                  aria-label="Show or hide current password"
                  onClick={() => setShowCurrentPwd((v) => !v)}
                >
                  {showCurrentPwd ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </label>
            <label className="capitalize">
              Confirm password
              <div className="relative mt-1">
                <input
                  className="hk-input pr-10"
                  type={showConfirmPwd ? "text" : "password"}
                  required
                  minLength={12}
                  maxLength={72}
                  name="confirm_password"
                />
                <button
                  type="button"
                  className="icon absolute right-1 top-1"
                  aria-label="Show or hide confirm password"
                  onClick={() => setShowConfirmPwd((v) => !v)}
                >
                  {showConfirmPwd ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </label>
          </div>
          {pwdChallenge && (
            <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30 p-4 space-y-2.5">
              <p className="text-xs text-slate-600 dark:text-slate-300">
                Enter the 6-digit verification code sent to <b>{pwdEmail}</b> to
                confirm your password change.
              </p>
              <div className="flex flex-wrap items-center gap-2.5">
                <input
                  className="hk-input w-44 font-mono tracking-widest text-center"
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  pattern="\d{6}"
                  placeholder="6-digit OTP"
                  value={pwdCode}
                  onChange={(e) =>
                    setPwdCode(e.target.value.replace(/\D/g, "").slice(0, 6))
                  }
                  required
                />
                <button
                  type="button"
                  className="hk-btn-secondary"
                  onClick={() => {
                    setPwdChallenge("");
                    setPwdCode("");
                  }}
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
          <div className="flex items-center gap-2.5">
            <button disabled={pwdBusy} className="hk-btn-primary">
              {pwdBusy
                ? "Please wait..."
                : pwdChallenge
                  ? "Verify OTP & Change Password"
                  : "Send Verification Code"}
            </button>
          </div>
        </form>
      )}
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
