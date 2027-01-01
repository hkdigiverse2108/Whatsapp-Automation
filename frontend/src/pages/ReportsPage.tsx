import { useLive } from "../services/live";
import { cleanQuery, matches } from "../services/search";
import React, { useCallback, useEffect, useState } from "react";
import { BarChart3, Download, Search } from "lucide-react";
import { api, downloadUrl, formatDateTime } from "../services/api";
import { Campaign } from "../types";
import { StatusBadge } from "../components/ui/StatusBadge";
import { EmptyState } from "../components/ui/EmptyState";
import { Select } from "../components/ui/Select";
import { DatePicker } from "../components/ui/DatePicker";

export const ReportsPage: React.FC = () => {
  const [rows, setRows] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [campaignId, setCampaignId] = useState("");
  const [status, setStatus] = useState("all");
  const [search, setSearch] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");

  const buildQs = useCallback(() => {
    const qs = new URLSearchParams({ status, search });
    if (campaignId) qs.set("campaign_id", campaignId);
    if (dateFrom) qs.set("date_from", dateFrom);
    if (dateTo) qs.set("date_to", dateTo);
    return qs;
  }, [status, search, campaignId, dateFrom, dateTo]);

  const [err, notice] = useState("");
  const seq = React.useRef(0);
  const load = useCallback(async () => {
    const n = ++seq.current;
    notice("");
    const qs = buildQs();
    qs.set("page", String(page));
    qs.set("page_size", "50");
    const [r, c] = await Promise.all([
      api.get<{ total: number; items: any[] }>(`/reports?${qs}`),
      api.get<Campaign[]>(`/campaigns`).catch(() => []),
    ]);
    if (n !== seq.current) return;
    setRows(r.items);
    setTotal(r.total);
    setCampaigns(c);
  }, [buildQs, page]);

  useEffect(() => {
    const timer = setTimeout(
      () =>
        load().catch((e) => {
          notice(e.message);
          setRows([]);
          setTotal(0);
        }),
      200,
    );
    return () => {
      seq.current++;
      clearTimeout(timer);
    };
  }, [load]);

  useLive(() => {
    void load().catch((e) => notice(e.message));
  });
  const exportUrl = (fmt: "xlsx" | "csv") => {
    const qs = buildQs();
    qs.set("fmt", fmt);
    return downloadUrl(`/reports/export?${qs}`);
  };

  return (
    <div className="space-y-6">
      <div className="heading">
        <div>
          <h1>Reports &amp; Export Center</h1>
          <p>
            Prepared or opened messages are never represented as sent.
            Delivered/read status is never fabricated.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a href={exportUrl("xlsx")} className="hk-btn-primary">
            <Download className="w-4 h-4" />
            Export Excel
          </a>
          <a href={exportUrl("csv")} className="hk-btn-secondary">
            <Download className="w-4 h-4" />
            Export CSV
          </a>
        </div>
      </div>
      {err && <p role="alert">{err}</p>}

      {campaigns.length > 0 && (
        <div className="hk-card overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold">
                Campaign-wise Performance Report
              </h2>
              <p className="text-xs text-slate-500">
                Delivery, failure, and completion breakdown across all
                campaigns.
              </p>
            </div>
            <span className="text-xs text-slate-500">
              {campaigns.length} campaigns
            </span>
          </div>
          <div className="overflow-x-auto max-h-64 overflow-y-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-900 text-xs uppercase text-slate-500">
                <tr>
                  <th className="text-left px-4 py-2.5">Campaign</th>
                  <th className="text-left px-4 py-2.5">Status</th>
                  <th className="text-right px-4 py-2.5">Eligible</th>
                  <th className="text-right px-4 py-2.5">Sent</th>
                  <th className="text-right px-4 py-2.5">Failed</th>
                  <th className="text-right px-4 py-2.5">Pending</th>
                  <th className="text-right px-4 py-2.5">Opt-out</th>
                  <th className="text-right px-4 py-2.5">Success %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {campaigns.map((c) => {
                  const rate = c.eligible_contacts
                    ? Math.round((c.confirmed_sent / c.eligible_contacts) * 100)
                    : 0;
                  return (
                    <tr
                      key={c.id}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                    >
                      <td className="px-4 py-2.5 font-medium">{c.name}</td>
                      <td className="px-4 py-2.5">
                        <StatusBadge status={c.status} />
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono">
                        {c.eligible_contacts}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-emerald-600">
                        {c.confirmed_sent}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-red-500">
                        {c.failed}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-slate-500">
                        {c.pending_contacts}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-amber-600">
                        {c.opted_out}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono font-semibold">
                        {rate}%
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
      <div className="hk-card p-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          <div className="relative">
            <Search className="absolute top-3 left-3 muted" size={15} />
            <input
              type="search"
              className="hk-input pl-9"
              placeholder="Search contact / phone…"
              value={search}
              onChange={(e) => {
                setSearch(cleanQuery(e.target.value));
                setPage(1);
              }}
            />
          </div>
          <Select
            value={campaignId}
            onChange={(val) => {
              setCampaignId(val);
              setPage(1);
            }}
            options={[
              { value: "", label: "All Campaigns" },
              ...campaigns.map((c) => ({
                value: String(c.id),
                label: c.name,
              })),
            ]}
          />
          <Select
            value={status}
            onChange={(val) => {
              setStatus(val);
              setPage(1);
            }}
            options={[
              { value: "all", label: "All Statuses" },
              { value: "pending", label: "Pending" },
              { value: "prepared", label: "Prepared" },
              {
                value: "awaiting_confirmation",
                label: "Awaiting Confirmation",
              },
              { value: "confirmed_sent", label: "Confirmed Sent" },
              { value: "failed", label: "Failed" },
              { value: "needs_review", label: "Needs Review" },
              { value: "skipped", label: "Skipped" },
              { value: "opted_out", label: "Opted Out" },
            ]}
          />
          <DatePicker
            aria-label="Planned from"
            placeholder="From date"
            max={dateTo || undefined}
            value={dateFrom}
            allowClear
            onChange={(val) => {
              setDateFrom(val);
              setPage(1);
            }}
          />
          <DatePicker
            aria-label="Planned through"
            placeholder="To date"
            min={dateFrom || undefined}
            value={dateTo}
            allowClear
            onChange={(val) => {
              setDateTo(val);
              setPage(1);
            }}
          />
        </div>
      </div>

      <div className="hk-card overflow-hidden">
        {rows.length === 0 ? (
          <EmptyState
            icon={BarChart3}
            title="No report rows match filters"
            description="Adjust filters or create and run a campaign to populate report records."
          />
        ) : (
          <div className="overflow-auto max-h-[420px] min-h-[240px]">
            <table className="w-full text-xs text-left">
              <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-900 uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Contact</th>
                  <th className="px-4 py-3">Phone</th>
                  <th className="px-4 py-3">Campaign / Batch</th>
                  <th className="px-4 py-3">Message Preview</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Confirmed At</th>
                  <th className="px-4 py-3">Error / Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {rows.map((r) => (
                  <tr key={r.batch_contact_id}>
                    <td className="px-4 py-3 font-medium whitespace-nowrap">
                      {r.contact_name || "—"}
                    </td>
                    <td className="px-4 py-3 font-mono whitespace-nowrap">
                      {r.phone}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <div className="font-medium">{r.campaign_name}</div>
                      <div className="text-slate-400">
                        Day {r.batch_number} • {r.planned_date}
                      </div>
                    </td>
                    <td className="px-4 py-3 max-w-xs truncate text-slate-600 dark:text-slate-300">
                      {r.message_preview}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={r.status} />
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-slate-400">
                      {formatDateTime(r.confirmed_at)}
                    </td>
                    <td className="px-4 py-3 max-w-xs text-slate-500">
                      {r.error_reason || r.notes || "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {total > 50 && (
          <div className="px-4 py-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500">
            <span>
              Page {page} • {total.toLocaleString()} total rows
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
                className="hk-btn-secondary py-1 px-3 text-xs"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={page * 50 >= total}
                onClick={() => setPage((p) => p + 1)}
                className="hk-btn-secondary py-1 px-3 text-xs"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
