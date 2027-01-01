import React, { useEffect, useState } from "react";
import {
  Activity,
  BarChart3,
  LayoutGrid,
  Smartphone,
  Files,
  ArrowUpRight,
  MessagesSquare,
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Clock,
  Megaphone,
  Play,
  ShieldCheck,
  UserMinus,
  Users,
  XCircle,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { api, formatDateTime } from "../services/api";
import { DashboardData, PageId } from "../types";
import { CardSkeleton } from "../components/ui/Skeleton";
import { StatusBadge } from "../components/ui/StatusBadge";
import { EmptyState } from "../components/ui/EmptyState";

interface DashboardPageProps {
  features: string[];
  connected: boolean;

  onNavigate: (page: PageId, opts?: { batchId?: number }) => void;
  refreshTick: number;
}

export const DashboardPage: React.FC<DashboardPageProps> = ({
  features,
  connected,

  onNavigate,
  refreshTick,
}) => {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<"overview" | "analytics">("overview");

  useEffect(() => {
    let active = true;
    setLoading(true);
    api
      .get<DashboardData>(`/dashboard`)
      .then((res) => {
        if (active) setData(res);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [refreshTick]);

  if (loading && !data) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
          {Array.from({ length: 10 }).map((_, i) => (
            <CardSkeleton key={i} />
          ))}
        </div>
      </div>
    );
  }

  if (!data)
    return (
      <div className="hk-card p-6">
        Dashboard unavailable.{" "}
        <button className="hk-btn-secondary" onClick={() => location.reload()}>
          Retry
        </button>
      </div>
    );

  const { cards, charts, todays_batch, recent_activity } = data;
  const kpis = [
    {
      label: "Total Contacts",
      value: cards.total_contacts,
      icon: Users,
      color: "text-[#075E54] dark:text-[#25D366]",
    },
    {
      label: "Eligible Contacts",
      value: cards.eligible_contacts,
      icon: ShieldCheck,
      color: "text-[#128C7E]",
    },
    {
      label: "Total Campaigns",
      value: cards.total_campaigns,
      icon: Megaphone,
      color: "text-sky-600 dark:text-sky-400",
    },
    {
      label: "Active Campaigns",
      value: cards.active_campaigns,
      icon: Activity,
      color: "text-emerald-600 dark:text-emerald-400",
    },
    {
      label: "Today's Daily Limit",
      value: cards.today_daily_limit,
      icon: CalendarClock,
      color: "text-indigo-600 dark:text-indigo-400",
    },
    {
      label: "Today's Processed",
      value: cards.today_processed,
      icon: Clock,
      color: "text-slate-700 dark:text-slate-200",
    },
    {
      label: "Confirmed Sent",
      value: cards.confirmed_sent,
      icon: CheckCircle2,
      color: "text-[#25D366]",
    },
    {
      label: "Pending",
      value: cards.pending,
      icon: Clock,
      color: "text-amber-500",
    },
    {
      label: "Failed",
      value: cards.failed,
      icon: XCircle,
      color: "text-red-500",
    },
    {
      label: "Opted Out",
      value: cards.opted_out,
      icon: UserMinus,
      color: "text-red-600 dark:text-red-400",
    },
  ];

  const isFreshWorkspace =
    cards.total_contacts === 0 && cards.total_campaigns === 0;

  return (
    <div className="space-y-6">
      <div className="heading">
        <div>
          <h1>Dashboard</h1>
          <p>Contact activity and campaign progress for {data.today}.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-900 p-1">
            {(
              [
                ["overview", "Overview", LayoutGrid],
                ["analytics", "Analytics", BarChart3],
              ] as const
            ).map(([id, label, Icon]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                  tab === id
                    ? "bg-[#075E54] text-white shadow-sm"
                    : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                }`}
              >
                <Icon size={14} />
                {label}
              </button>
            ))}
          </div>
          <button
            className="hk-btn-primary"
            disabled={!features.includes("inbox")}
            onClick={() => onNavigate("inbox")}
          >
            <MessagesSquare size={17} /> Open inbox
          </button>
        </div>
      </div>
      {isFreshWorkspace && (
        <div className="grid md:grid-cols-3 gap-4">
          {(
            [
              [
                "contacts",
                Users,
                "Add contacts",
                "Import a spreadsheet, add from WhatsApp, or save contacts individually.",
              ],
              [
                "templates",
                Files,
                "Choose a template",
                "Personalize a ready-made message or write one for your audience.",
              ],
              [
                "campaigns",
                Megaphone,
                "Plan a campaign",
                "Select a group and a daily limit. Review each message before sending.",
              ],
            ] as const
          )
            .filter(([id]) => features.includes(id))
            .map(([id, Icon, title, copy], i) => (
              <button
                key={id}
                className="hk-card shortcut text-left"
                onClick={() => onNavigate(id)}
              >
                <div className="row justify-between">
                  <span className="symbol">
                    <Icon size={22} />
                  </span>
                  <ArrowUpRight className="muted" size={18} />
                </div>
                <h3>
                  {i + 1}. {title}
                </h3>
                <p className="muted">{copy}</p>
              </button>
            ))}
        </div>
      )}
      {tab === "overview" && (
        <>
          {/* 10 KPI Overview Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
        {kpis.map((k) => {
          const Icon = k.icon;
          return (
            <div key={k.label} className="hk-card p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  {k.label}
                </span>
                <Icon className={`w-4 h-4 ${k.color}`} />
              </div>
              <div className="text-2xl font-bold tracking-tight mt-2">
                {k.value.toLocaleString()}
              </div>
            </div>
          );
        })}
      </div>

      {/* Today's Batch + Quick Status */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="hk-card p-6 lg:col-span-2 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2 mb-4">
              <div>
                <h2 className="text-base font-semibold">Today's Batch</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Date: {data.today} ({data.timezone})
                </p>
              </div>
              {todays_batch && <StatusBadge status={todays_batch.status} />}
            </div>

            {todays_batch ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-lg font-bold text-[#075E54] dark:text-[#25D366]">
                      {todays_batch.campaign_name}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Day {todays_batch.day_number} • Contacts{" "}
                      {todays_batch.contact_range_start}–
                      {todays_batch.contact_range_end} • Batch ID:{" "}
                      {todays_batch.batch_uid}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onNavigate("batches", { batchId: todays_batch.id })
                    }
                    className="hk-btn-primary"
                  >
                    <Play className="w-4 h-4" />
                    {todays_batch.processed_contacts > 0
                      ? "Resume Batch"
                      : "Start Batch"}
                  </button>
                </div>

                <div>
                  <div className="flex justify-between text-xs font-medium mb-1.5">
                    <span>
                      Progress: {todays_batch.processed_contacts} /{" "}
                      {todays_batch.total_contacts} contacts
                    </span>
                    <span>{todays_batch.progress_pct}%</span>
                  </div>
                  <div className="h-2.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full bg-[#128C7E] rounded-full transition-all duration-300"
                      style={{ width: `${todays_batch.progress_pct}%` }}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
                  <div className="rounded-xl bg-slate-50 dark:bg-slate-900 p-3">
                    <div className="text-[11px] text-slate-500">
                      Confirmed Sent
                    </div>
                    <div className="text-base font-bold text-[#25D366]">
                      {todays_batch.confirmed_sent}
                    </div>
                  </div>
                  <div className="rounded-xl bg-slate-50 dark:bg-slate-900 p-3">
                    <div className="text-[11px] text-slate-500">Pending</div>
                    <div className="text-base font-bold text-amber-500">
                      {todays_batch.pending_contacts}
                    </div>
                  </div>
                  <div className="rounded-xl bg-slate-50 dark:bg-slate-900 p-3">
                    <div className="text-[11px] text-slate-500">
                      Failed / Review
                    </div>
                    <div className="text-base font-bold text-red-500">
                      {todays_batch.failed + todays_batch.needs_review}
                    </div>
                  </div>
                  <div className="rounded-xl bg-slate-50 dark:bg-slate-900 p-3">
                    <div className="text-[11px] text-slate-500">
                      Remaining Daily Limit
                    </div>
                    <div className="text-base font-bold text-[#075E54] dark:text-[#25D366]">
                      {cards.today_remaining}
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <EmptyState
                icon={CalendarClock}
                title="No batch scheduled yet"
                description="Create a campaign with opted-in contacts to automatically generate day-wise batches."
                action={
                  <button
                    type="button"
                    disabled={!features.includes("campaigns")}
                    onClick={() => onNavigate("campaigns")}
                    className="hk-btn-primary"
                  >
                    Create Campaign
                  </button>
                }
              />
            )}
          </div>
        </div>

        {/* Compliance & Quota Card */}
        <div className="hk-card p-6 flex flex-col justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold mb-1">
              Daily Workload Quota
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Combined limit across all campaigns for this WhatsApp session.
            </p>
            <div className="mt-5 flex items-end gap-2">
              <span className="text-3xl font-bold">
                {cards.today_processed}
              </span>
              <span className="text-sm text-slate-500 mb-1">
                / {cards.today_daily_limit} today
              </span>
            </div>
            <div className="h-2.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden mt-3">
              <div
                className={`h-full rounded-full transition-all ${
                  cards.today_processed >= cards.today_daily_limit
                    ? "bg-red-500"
                    : "bg-[#075E54] dark:bg-[#25D366]"
                }`}
                style={{
                  width: `${Math.min(
                    100,
                    cards.today_daily_limit > 0
                      ? (cards.today_processed / cards.today_daily_limit) * 100
                      : 0,
                  )}%`,
                }}
              />
            </div>
            <p className="text-xs text-slate-500 mt-2">
              {cards.today_remaining} contacts remaining in today's allowance.
            </p>
          </div>
          {cards.needs_review > 0 && (
            <button
              type="button"
              disabled={!features.includes("reports")}
              onClick={() => onNavigate("reports")}
              className="flex items-center gap-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 px-3.5 py-2.5 text-xs font-medium text-amber-800 dark:text-amber-300 text-left hover:bg-amber-100/70 transition"
            >
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>
                {cards.needs_review} message(s) require manual review.
              </span>
            </button>
          )}
        </div>
      </div>
        </>
      )}

      {/* Charts */}
      {tab === "analytics" && (
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="hk-card p-6">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-semibold">
              Daily / Weekly Activity (Last 7 Days)
            </h3>
            <span className="text-xs text-slate-400">7-day trend</span>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={charts.daily_activity}
                margin={{ top: 8, right: 8, left: -16, bottom: 0 }}
              >
                <CartesianGrid
                  vertical={false}
                  strokeDasharray="3 3"
                  stroke="#94a3b8"
                  strokeOpacity={0.2}
                />
                <XAxis
                  dataKey="label"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fontSize: 12, fill: "#64748b" }}
                />
                <YAxis
                  allowDecimals={false}
                  axisLine={false}
                  tickLine={false}
                  tick={{ fontSize: 12, fill: "#64748b" }}
                />
                <Tooltip
                  cursor={{ fill: "rgba(18, 140, 126, 0.08)" }}
                  contentStyle={{
                    borderRadius: 12,
                    backgroundColor: "var(--paper)",
                    borderColor: "var(--line)",
                    color: "var(--ink)",
                    fontSize: 12,
                  }}
                />
                <Legend
                  iconType="circle"
                  iconSize={8}
                  wrapperStyle={{ fontSize: 12, paddingTop: 8 }}
                />
                <Bar
                  dataKey="confirmed_sent"
                  name="Confirmed Sent"
                  fill="#128C7E"
                  barSize={24}
                  radius={[6, 6, 0, 0]}
                />
                <Bar
                  dataKey="failed"
                  name="Failed"
                  fill="#EF4444"
                  barSize={24}
                  radius={[6, 6, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="hk-card p-6">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-semibold">
              Campaign Completion Progress
            </h3>
            <span className="text-xs text-slate-400">
              Latest {Math.min(charts.campaign_progress.length, 6)}
            </span>
          </div>
          <div className="h-64">
            {charts.campaign_progress.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={charts.campaign_progress.slice(0, 6)}
                  layout="vertical"
                  margin={{ top: 4, right: 12, left: 4, bottom: 0 }}
                >
                  <CartesianGrid
                    horizontal={false}
                    strokeDasharray="3 3"
                    stroke="#94a3b8"
                    strokeOpacity={0.2}
                  />
                  <XAxis
                    type="number"
                    allowDecimals={false}
                    axisLine={false}
                    tickLine={false}
                    tick={{ fontSize: 11, fill: "#64748b" }}
                  />
                  <YAxis
                    dataKey="name"
                    type="category"
                    width={118}
                    axisLine={false}
                    tickLine={false}
                    tick={{ fontSize: 11, fill: "#475569" }}
                    tickFormatter={(v: string) =>
                      v.length > 15 ? `${v.slice(0, 14)}…` : v
                    }
                  />
                  <Tooltip
                    cursor={{ fill: "rgba(18, 140, 126, 0.08)" }}
                    contentStyle={{
                      borderRadius: 12,
                      backgroundColor: "var(--paper)",
                      borderColor: "var(--line)",
                      color: "var(--ink)",
                      fontSize: 12,
                    }}
                  />
                  <Legend
                    iconType="circle"
                    iconSize={8}
                    wrapperStyle={{ fontSize: 12, paddingTop: 8 }}
                  />
                  <Bar
                    dataKey="confirmed_sent"
                    stackId="a"
                    name="Confirmed Sent"
                    fill="#128C7E"
                    barSize={16}
                  />
                  <Bar
                    dataKey="failed"
                    stackId="a"
                    name="Failed"
                    fill="#EF4444"
                    barSize={16}
                  />
                  <Bar
                    dataKey="pending"
                    stackId="a"
                    name="Pending"
                    fill="#cbd5e1"
                    barSize={16}
                    radius={[0, 6, 6, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <EmptyState
                icon={Megaphone}
                title="No campaigns yet"
                description="Campaign completion metrics appear here after creating a campaign."
              />
            )}
          </div>
        </div>

        <div className="hk-card p-6">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-semibold">Confirmed Sent vs Failed</h3>
            <span className="text-xs text-slate-400">
              {charts.sent_vs_failed.reduce((s, d) => s + d.value, 0)} total
            </span>
          </div>
          {charts.sent_vs_failed.some((d) => d.value > 0) ? (
            (() => {
              const items = charts.sent_vs_failed.filter((d) => d.value > 0);
              const total = items.reduce((s, d) => s + d.value, 0);
              return (
                <div className="flex flex-col items-center">
                  <div className="h-52 w-full relative">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={items}
                          dataKey="value"
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          innerRadius={56}
                          outerRadius={82}
                          paddingAngle={items.length > 1 ? 4 : 0}
                          cornerRadius={6}
                        >
                          {items.map((entry, idx) => (
                            <Cell key={idx} fill={entry.color} />
                          ))}
                        </Pie>
                        <Tooltip
                          contentStyle={{
                            borderRadius: 12,
                            backgroundColor: "var(--paper)",
                            borderColor: "var(--line)",
                            color: "var(--ink)",
                            fontSize: 12,
                          }}
                        />
                      </PieChart>
                    </ResponsiveContainer>
                    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                      <span className="text-xl font-bold">{total}</span>
                      <span className="text-[11px] text-slate-400">
                        Processed
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-wrap justify-center gap-3 mt-2">
                    {charts.sent_vs_failed.map((d) => (
                      <div
                        key={d.name}
                        className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300"
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-full"
                          style={{ backgroundColor: d.color }}
                        />
                        <span>{d.name}:</span>
                        <b className="font-semibold">{d.value}</b>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })()
          ) : (
            <div className="h-64 flex items-center justify-center">
              <EmptyState
                icon={CheckCircle2}
                title="No processed outcomes yet"
                description="Start a batch to see message outcomes."
              />
            </div>
          )}
        </div>

        <div className="hk-card p-6">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-semibold">
              Contact Eligibility Distribution
            </h3>
            <span className="text-xs text-slate-400">
              {charts.eligibility_distribution.reduce((s, d) => s + d.value, 0)}{" "}
              contacts
            </span>
          </div>
          {charts.eligibility_distribution.some((d) => d.value > 0) ? (
            (() => {
              const items = charts.eligibility_distribution.filter(
                (d) => d.value > 0,
              );
              const total = items.reduce((s, d) => s + d.value, 0);
              return (
                <div className="flex flex-col items-center">
                  <div className="h-52 w-full relative">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={items}
                          dataKey="value"
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          innerRadius={56}
                          outerRadius={82}
                          paddingAngle={items.length > 1 ? 4 : 0}
                          cornerRadius={6}
                        >
                          {items.map((entry, idx) => (
                            <Cell key={idx} fill={entry.color} />
                          ))}
                        </Pie>
                        <Tooltip
                          contentStyle={{
                            borderRadius: 12,
                            backgroundColor: "var(--paper)",
                            borderColor: "var(--line)",
                            color: "var(--ink)",
                            fontSize: 12,
                          }}
                        />
                      </PieChart>
                    </ResponsiveContainer>
                    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                      <span className="text-xl font-bold">{total}</span>
                      <span className="text-[11px] text-slate-400">Total</span>
                    </div>
                  </div>
                  <div className="flex flex-wrap justify-center gap-3 mt-2">
                    {charts.eligibility_distribution.map((d) => (
                      <div
                        key={d.name}
                        className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300"
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-full"
                          style={{ backgroundColor: d.color }}
                        />
                        <span>{d.name}:</span>
                        <b className="font-semibold">{d.value}</b>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })()
          ) : (
            <div className="h-64 flex items-center justify-center">
              <EmptyState
                icon={Users}
                title="No contacts imported"
                description="Import your Excel contact list to analyze opt-in eligibility."
              />
            </div>
          )}
        </div>
      </div>
      )}

      {/* Recent Activity */}
      {tab === "overview" && (
      <div className="hk-card p-6">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-sm font-semibold">Recent Activity</h3>
          <button
            type="button"
            disabled={!features.includes("logs")}
            onClick={() => onNavigate("logs")}
            className="text-xs font-medium text-[#128C7E] hover:underline"
          >
            View all logs
          </button>
        </div>
        {recent_activity.length === 0 ? (
          <p className="text-sm text-slate-500 py-6 text-center">
            No activity logged yet.
          </p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-72 overflow-y-auto pr-1">
            {recent_activity.map((item) => (
              <div
                key={item.id}
                className="py-3 flex items-start justify-between gap-4 text-sm"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <span
                    className={`w-2 h-2 rounded-full mt-2 shrink-0 ${
                      item.severity === "success"
                        ? "bg-[#25D366]"
                        : item.severity === "warning"
                          ? "bg-amber-500"
                          : item.severity === "error"
                            ? "bg-red-500"
                            : "bg-[#128C7E]"
                    }`}
                  />
                  <div className="min-w-0">
                    <div className="font-medium text-slate-800 dark:text-slate-200 truncate">
                      {item.summary}
                    </div>
                    <div className="text-xs text-slate-500 capitalize">
                      {item.category} • {item.action.replace(/_/g, " ")}
                    </div>
                  </div>
                </div>
                <span className="text-xs text-slate-400 whitespace-nowrap shrink-0">
                  {formatDateTime(item.created_at)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
      )}
    </div>
  );
};
