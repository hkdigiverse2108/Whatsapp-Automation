import { cleanQuery } from "../services/search";
import React, { useCallback, useEffect, useState } from "react";
import {
  Activity,
  CalendarClock,
  FileText,
  Filter,
  Megaphone,
  MessageSquare,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  Smartphone,
  Upload,
} from "lucide-react";
import { api, formatDateTime } from "../services/api";
import { EmptyState } from "../components/ui/EmptyState";
import { Select } from "../components/ui/Select";

interface LogItem {
  id: number;
  category: string;
  action: string;
  severity: string;
  summary: string;
  details: Record<string, unknown> | null;
  created_at: string;
}

const CATEGORY_META: Record<
  string,
  { icon: typeof Activity; cls: string }
> = {
  message: {
    icon: MessageSquare,
    cls: "bg-emerald-50 text-emerald-700 border-emerald-200/80 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/60",
  },
  batch: {
    icon: CalendarClock,
    cls: "bg-teal-50 text-teal-700 border-teal-200/80 dark:bg-teal-950/50 dark:text-teal-300 dark:border-teal-800/60",
  },
  campaign: {
    icon: Megaphone,
    cls: "bg-indigo-50 text-indigo-700 border-indigo-200/80 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-800/60",
  },
  template: {
    icon: FileText,
    cls: "bg-purple-50 text-purple-700 border-purple-200/80 dark:bg-purple-950/50 dark:text-purple-300 dark:border-purple-800/60",
  },
  import: {
    icon: Upload,
    cls: "bg-sky-50 text-sky-700 border-sky-200/80 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800/60",
  },
  consent: {
    icon: ShieldCheck,
    cls: "bg-amber-50 text-amber-700 border-amber-200/80 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/60",
  },
  whatsapp: {
    icon: Smartphone,
    cls: "bg-green-50 text-green-700 border-green-200/80 dark:bg-green-950/50 dark:text-green-300 dark:border-green-800/60",
  },
  settings: {
    icon: Settings,
    cls: "bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700",
  },
};

export const LogsPage: React.FC<{ refreshTick: number }> = ({
  refreshTick,
}) => {
  const [q, query] = useState("");
  const seq = React.useRef(0);
  const [logs, setLogs] = useState<LogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [category, setCategory] = useState("all");
  const [severity, setSeverity] = useState("all");

  const load = useCallback(async () => {
    const n = ++seq.current;
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        search: q,
        category,
        severity,
        limit: "200",
      });
      const res = await api.get<LogItem[]>(`/activity-logs?${qs}`);
      if (n === seq.current) setLogs(res);
    } finally {
      if (n === seq.current) setLoading(false);
    }
  }, [category, severity, q]);

  useEffect(() => {
    const t = setTimeout(() => load().catch(() => setLogs([])), 180);
    return () => {
      clearTimeout(t);
      seq.current++;
    };
  }, [load, refreshTick]);

  return (
    <div className="space-y-6">
      <div className="heading">
        <div>
          <h1>Activity log</h1>
          <p>Review workspace changes, imports and message outcomes.</p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="hk-btn-secondary"
        >
          <RefreshCw
            className={`w-4 h-4 ${loading ? "animate-spin text-[#128C7E]" : ""}`}
          />
          {loading ? "Refreshing…" : "Refresh"}
        </button>
      </div>
      <div className="hk-card p-4">
        <div className="row flex-wrap">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="absolute top-3 left-3 muted" size={15} />
            <input
              type="search"
              className="hk-input pl-9"
              placeholder="Search activity…"
              value={q}
              onChange={(e) => query(cleanQuery(e.target.value))}
            />
          </div>
          <Select
            className="w-auto min-w-[160px]"
            value={category}
            onChange={setCategory}
            options={[
              { value: "all", label: "All Categories" },
              { value: "import", label: "Imports" },
              { value: "campaign", label: "Campaigns" },
              { value: "batch", label: "Batches" },
              { value: "template", label: "Templates" },
              { value: "message", label: "Messages" },
              { value: "consent", label: "Consent / Opt-out" },
              { value: "whatsapp", label: "WhatsApp Session" },
              { value: "system", label: "System / Backups" },
              { value: "settings", label: "Settings" },
            ]}
          />
          <div className="row muted">
            <Filter size={16} />
            <Select
              className="w-auto min-w-[140px]"
              value={severity}
              onChange={setSeverity}
              options={[
                { value: "all", label: "All Severities" },
                { value: "info", label: "Info" },
                { value: "success", label: "Success" },
                { value: "warning", label: "Warning" },
                { value: "error", label: "Error" },
              ]}
            />
          </div>
        </div>
        <div className="row quick flex-wrap">
          <button
            type="button"
            className={"pill " + (severity === "all" && category === "all" ? "active" : "")}
            onClick={() => {
              setSeverity("all");
              setCategory("all");
              query("");
            }}
          >
            All
          </button>
          {["info", "success", "warning", "error"].map((s) => (
            <button
              type="button"
              key={s}
              className={"pill " + (severity === s ? "active" : "")}
              onClick={() => setSeverity(severity === s ? "all" : s)}
            >
              {s.charAt(0).toUpperCase() + s.slice(1)}
            </button>
          ))}
          <small className="muted ml-auto">
            {logs.length} {logs.length === 1 ? "entry" : "entries"}
          </small>
        </div>
      </div>

      <div className="hk-card overflow-hidden">
        {logs.length === 0 ? (
          <EmptyState
            icon={Activity}
            title="No activity logs"
            description="System events, imports, batch runs, and masked message audit logs appear here."
          />
        ) : (
          <div className="overflow-auto max-h-[calc(100vh-330px)]">
            <table className="w-full text-sm text-left">
              <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-5 py-3.5 w-44">Category</th>
                  <th className="px-4 py-3.5 w-36">Action</th>
                  <th className="px-4 py-3.5 w-28">Severity</th>
                  <th className="px-4 py-3.5">Summary (Phone numbers masked)</th>
                  <th className="px-5 py-3.5 w-48 text-right">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 pageEnter">
                {logs.map((l) => {
                  const meta = CATEGORY_META[l.category] || {
                    icon: Activity,
                    cls: "bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700",
                  };
                  const CatIcon = meta.icon;
                  const sevDot =
                    l.severity === "success"
                      ? "bg-emerald-500"
                      : l.severity === "warning"
                        ? "bg-amber-500"
                        : l.severity === "error"
                          ? "bg-red-500"
                          : "bg-sky-500";
                  return (
                    <tr
                      key={l.id}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="px-5 py-3.5 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-semibold uppercase tracking-wide ${meta.cls}`}
                        >
                          <CatIcon size={12} />
                          {l.category}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <span className="text-xs font-mono text-slate-600 dark:text-slate-300 capitalize">
                          {l.action.replace(/_/g, " ")}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium capitalize ${
                            l.severity === "success"
                              ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                              : l.severity === "warning"
                                ? "bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300"
                                : l.severity === "error"
                                  ? "bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300"
                                  : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                          }`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${sevDot}`} />
                          {l.severity}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-slate-800 dark:text-slate-200 font-medium">
                        {l.summary}
                      </td>
                      <td className="px-5 py-3.5 text-xs text-slate-400 whitespace-nowrap text-right font-mono">
                        {formatDateTime(l.created_at)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
