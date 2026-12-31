import { cleanQuery, matches } from "../services/search";
import React, { useCallback, useEffect, useState } from "react";
import { Activity, Filter, RefreshCw, Search } from "lucide-react";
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

export const LogsPage: React.FC<{ refreshTick: number }> = ({
  refreshTick,
}) => {
  const [q, query] = useState("");
  const seq = React.useRef(0);
  const [logs, setLogs] = useState<LogItem[]>([]);
  const [category, setCategory] = useState("all");
  const [severity, setSeverity] = useState("all");

  const load = useCallback(async () => {
    const n = ++seq.current;
    const qs = new URLSearchParams({
      search: q,

      category,
      severity,
      limit: "200",
    });
    const res = await api.get<LogItem[]>(`/activity-logs?${qs}`);
    if (n === seq.current) setLogs(res);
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
        <button type="button" onClick={load} className="hk-btn-secondary">
          <RefreshCw className="w-4 h-4" />
          Refresh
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
          <div className="overflow-auto max-h-[calc(100vh-340px)]">
            <table className="w-full text-sm text-left">
              <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-900 text-xs uppercase text-slate-500">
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
                          l.severity === "success"
                            ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                            : l.severity === "warning"
                              ? "bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300"
                              : l.severity === "error"
                                ? "bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300"
                                : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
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
