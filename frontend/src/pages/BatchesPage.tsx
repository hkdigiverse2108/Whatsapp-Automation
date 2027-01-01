import React, { useCallback, useEffect, useState } from "react";
import { Select } from "../components/ui/Select";
import {
  AlertTriangle,
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  Download,
  ExternalLink,
  Eye,
  Lock,
  Pause,
  Play,
  ShieldBan,
  SkipForward,
  Square,
  XCircle,
} from "lucide-react";
import { api, downloadUrl } from "../services/api";
import {
  BatchContactItem,
  BatchSummary,
  Campaign,
  DailyAllowance,
} from "../types";
import { StatusBadge } from "../components/ui/StatusBadge";
import { ConfirmDialog, Modal } from "../components/ui/Modal";
import { EmptyState } from "../components/ui/EmptyState";
import { useToast } from "../components/ui/Toast";

interface BatchesPageProps {
  initialCampaignId?: number;
  initialBatchId?: number;
  refreshTick: number;
}

export const BatchesPage: React.FC<BatchesPageProps> = ({
  initialCampaignId,
  initialBatchId,
  refreshTick,
}) => {
  const { notify } = useToast();
  const [batches, setBatches] = useState<BatchSummary[]>([]);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [allowance, setAllowance] = useState<DailyAllowance | null>(null);
  const [campaignFilter, setCampaignFilter] = useState<string>(
    initialCampaignId ? String(initialCampaignId) : "all",
  );
  const [statusFilter, setStatusFilter] = useState("all");

  // View contacts modal
  const [viewBatch, setViewBatch] = useState<BatchSummary | null>(null);
  const [batchContacts, setBatchContacts] = useState<BatchContactItem[]>([]);
  const [contactStatusFilter, setContactStatusFilter] = useState("all");

  // Active execution workflow modal
  const [execBatch, setExecBatch] = useState<BatchSummary | null>(null);
  const [currentContact, setCurrentContact] = useState<any | null>(null);
  const [errorReason, setErrorReason] = useState("");
  const [execBusy, setExecBusy] = useState(false);
  const [autoMode, setAutoMode] = useState(false);
  const [outcomeConfirm, setOutcomeConfirm] = useState<{
    bc: BatchContactItem;
    outcome: string;
  } | null>(null);

  useEffect(() => {
    setAutoMode(execBatch?.send_mode === "auto");
  }, [execBatch?.id]);

  const loadBatches = useCallback(async () => {
    try {
      const qs = new URLSearchParams({
        status: statusFilter,
      });
      if (campaignFilter !== "all") qs.set("campaign_id", campaignFilter);
      const [bRes, cRes] = await Promise.all([
        api.get<{ allowance: DailyAllowance; items: BatchSummary[] }>(
          `/batches?${qs}`,
        ),
        api.get<Campaign[]>(`/campaigns`).catch(() => []),
      ]);
      setBatches(bRes.items);
      setAllowance(bRes.allowance);
      setCampaigns(cRes);
    } catch (err: any) {
      notify(err.message || "Failed to load batches", "error");
    }
  }, [campaignFilter, statusFilter, notify]);

  useEffect(() => {
    loadBatches();
  }, [loadBatches, refreshTick]);

  const loadBatchContacts = async (batch: BatchSummary, st = "all") => {
    setViewBatch(batch);
    setContactStatusFilter(st);
    setBatchContacts([]);
  };

  const fetchNextContact = async (batchId: number) => {
    setExecBusy(true);
    try {
      const res = await api.post<any>(`/batches/${batchId}/next-contact`);
      if (res.done) {
        setCurrentContact(null);
        setExecBatch(res.batch);
        notify("All contacts in this batch have been processed!", "success");
      } else {
        setCurrentContact(res);
        setExecBatch(res.batch);
        setAllowance(res.allowance);
      }
      loadBatches();
    } catch (err: any) {
      notify(err.message || "Stopped batch workflow", "warning");
      loadBatches();
    } finally {
      setExecBusy(false);
    }
  };

  const handleStartOrResume = async (batch: BatchSummary, manual = false) => {
    try {
      const updated = await api.post<BatchSummary>(
        `/batches/${batch.id}/start${manual ? "?manual=true" : ""}`,
      );
      setCurrentContact(null);
      setExecBatch(updated);
      await fetchNextContact(batch.id);
    } catch (err: any) {
      notify(err.message || "Cannot start batch", "error");
    }
  };

  const opened = React.useRef<number>();
  useEffect(() => {
    const visible = viewBatch;
    if (!visible) return;
    let alive = true;
    api
      .get<{ batch: BatchSummary; items: BatchContactItem[] }>(
        "/batches/" + visible.id + "/contacts?status=" + contactStatusFilter,
      )
      .then((r) => {
        if (alive) {
          setViewBatch(r.batch);
          setBatchContacts(r.items);
        }
      })
      .catch((e) => {
        if (alive) {
          if (e.status === 404) setViewBatch(null);
          notify(e.message, "error");
        }
      });
    return () => {
      alive = false;
    };
  }, [refreshTick, viewBatch?.id, contactStatusFilter]);
  // Auto-open initial batch from Dashboard CTA
  useEffect(() => {
    if (
      initialBatchId &&
      opened.current !== initialBatchId &&
      batches.length > 0
    ) {
      const found = batches.find((b) => b.id === initialBatchId);
      if (found) {
        opened.current = initialBatchId;
        setExecBatch(found);
      }
    }
  }, [initialBatchId, batches]);

  const sendCurrentContact = useCallback(async () => {
    if (!currentContact || execBusy) return;
    setExecBusy(true);
    try {
      const r = await api.post<any>(
        "/batches/contacts/" + currentContact.batch_contact_id + "/send",
      );
      notify(
        r.status === "confirmed_sent"
          ? "Accepted by WhatsApp."
          : "Delivery uncertain. Check your inbox before resolving in the batch details.",
        r.status === "confirmed_sent" ? "success" : "warning",
      );
      setExecBatch(r.batch);
      setCurrentContact(null);
      loadBatches();
      if (r.batch.status === "in_progress") await fetchNextContact(r.batch.id);
    } catch (e: any) {
      notify(e.message, "error");
      setAutoMode(false);
      setCurrentContact(null);
      loadBatches();
    } finally {
      setExecBusy(false);
    }
  }, [currentContact, execBusy, loadBatches, notify]);

  useEffect(() => {
    if (
      !autoMode ||
      !execBatch ||
      execBatch.status !== "in_progress" ||
      !currentContact ||
      execBusy
    ) {
      return;
    }
    const timer = setTimeout(() => {
      void sendCurrentContact();
    }, 800);
    return () => clearTimeout(timer);
  }, [autoMode, execBatch?.id, execBatch?.status, currentContact?.batch_contact_id, execBusy, sendCurrentContact]);

  const handleOutcome = async (outcome: string) => {
    if (!currentContact || !execBatch) return;
    setExecBusy(true);
    try {
      const updated = await api.post<any>(
        `/batches/contacts/${currentContact.batch_contact_id}/outcome`,
        {
          outcome,
          error_reason:
            outcome === "failed" || outcome === "needs_review"
              ? errorReason
              : "",
        },
      );
      setCurrentContact(null);
      setErrorReason("");
      setExecBatch(updated.batch);
      loadBatches();
      if (updated.batch.status === "in_progress")
        await fetchNextContact(execBatch.id);
    } catch (err: any) {
      notify(err.message || "Could not record outcome", "error");
    } finally {
      setExecBusy(false);
    }
  };

  const handleBatchControl = async (
    batch: BatchSummary,
    action: "pause" | "stop",
  ) => {
    try {
      const updated = await api.post<BatchSummary>(
        `/batches/${batch.id}/${action}`,
      );
      if (execBatch?.id === batch.id) setExecBatch(updated);
      notify(
        `Batch Day ${batch.day_number} ${action === "pause" ? "paused" : "stopped"}.`,
        "info",
      );
      loadBatches();
    } catch (err: any) {
      notify(err.message || "Action failed", "error");
    }
  };

  return (
    <div className="space-y-6">
      <div className="heading">
        <div>
          <h1>Daily batches</h1>
          <p>
            Review recipients, process today’s messages and resolve uncertain
            sends.
          </p>
          <button
            type="button"
            onClick={() => (location.hash = "campaigns")}
            className="hk-btn-secondary mt-3 px-3 py-1.5 text-xs"
            title="Back to Campaigns"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Campaigns</span>
          </button>
        </div>
      </div>
      {/* Allowance summary strip */}
      {allowance && (
        <div className="hk-card p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#075E54]/10 text-[#075E54] dark:text-[#25D366] flex items-center justify-center">
              <CalendarClock className="w-5 h-5" />
            </div>
            <div>
              <div className="text-sm font-semibold">
                Overall Daily Allowance ({allowance.date} • {allowance.timezone}
                )
              </div>
              <div className="text-xs text-slate-500 flex flex-wrap gap-x-3 gap-y-0.5">
                <span>
                  Daily: {allowance.total_processed} /{" "}
                  {allowance.overall_daily_limit} (
                  <strong className="text-[#128C7E]">
                    {allowance.remaining} left
                  </strong>
                  )
                </span>
                {allowance.overall_weekly_limit !== undefined && (
                  <span>
                    Weekly: {allowance.weekly_processed ?? 0} /{" "}
                    {allowance.overall_weekly_limit} (
                    <strong className="text-[#128C7E]">
                      {allowance.weekly_remaining ?? 0} left
                    </strong>
                    )
                  </span>
                )}
                {allowance.overall_monthly_limit !== undefined && (
                  <span>
                    Monthly: {allowance.monthly_processed ?? 0} /{" "}
                    {allowance.overall_monthly_limit} (
                    <strong className="text-[#128C7E]">
                      {allowance.monthly_remaining ?? 0} left
                    </strong>
                    )
                  </span>
                )}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Select
              className="w-auto min-w-[200px]"
              value={campaignFilter}
              onChange={setCampaignFilter}
              options={[
                { value: "all", label: "All Campaigns" },
                ...campaigns.map((c) => ({
                  value: String(c.id),
                  label: c.name,
                })),
              ]}
            />
            <Select
              className="w-auto min-w-[150px]"
              value={statusFilter}
              onChange={setStatusFilter}
              options={[
                { value: "all", label: "All Statuses" },
                { value: "ready", label: "Ready" },
                { value: "upcoming", label: "Upcoming" },
                { value: "in_progress", label: "In Progress" },
                { value: "paused", label: "Paused" },
                { value: "completed", label: "Completed" },
                {
                  value: "partially_completed",
                  label: "Partially Completed",
                },
                { value: "cancelled", label: "Cancelled" },
              ]}
            />
          </div>
        </div>
      )}

      {/* Batch Table */}
      <div className="hk-card overflow-hidden">
        {batches.length === 0 ? (
          <EmptyState
            icon={CalendarClock}
            title="No batches scheduled"
            description="Create a campaign to automatically divide opted-in contacts into locked day-wise batches."
          />
        ) : (
          <div className="overflow-auto max-h-[calc(100vh-320px)]">
            <table className="w-full text-sm text-left">
              <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-900 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Day / Campaign</th>
                  <th className="px-4 py-3">Planned Date</th>
                  <th className="px-4 py-3">Range</th>
                  <th className="px-4 py-3">Sent / Fail / Pend</th>
                  <th className="px-4 py-3">Progress</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {batches.map((b) => (
                  <tr
                    key={b.id}
                    className="hover:bg-slate-50/70 dark:hover:bg-slate-900/40 transition-colors"
                  >
                    <td className="px-5 py-4">
                      <div className="font-semibold flex items-center gap-1.5">
                        <span>Day {b.day_number}</span>
                        {b.is_locked_future && (
                          <Lock
                            className="w-3.5 h-3.5 text-slate-400"
                            aria-label="Locked until planned date"
                          />
                        )}
                      </div>
                      <div className="text-xs text-slate-500 truncate max-w-[200px] mt-0.5">
                        {b.campaign_name}
                      </div>
                    </td>
                    <td className="px-4 py-4 text-xs font-mono">
                      {b.planned_date}
                    </td>
                    <td className="px-4 py-4 text-xs">
                      {b.contact_range_start}–{b.contact_range_end} (
                      {b.total_contacts})
                    </td>
                    <td className="px-4 py-4 text-xs">
                      <span className="text-[#25D366] font-semibold">
                        {b.confirmed_sent}
                      </span>{" "}
                      /{" "}
                      <span className="text-red-500 font-semibold">
                        {b.failed + b.needs_review}
                      </span>{" "}
                      /{" "}
                      <span className="text-slate-500">
                        {b.pending_contacts}
                      </span>
                    </td>
                    <td className="px-4 py-4 w-36">
                      <div className="flex items-center gap-2">
                        <div className="h-2 flex-1 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                          <div
                            className="h-full bg-[#128C7E] rounded-full"
                            style={{ width: `${b.progress_pct}%` }}
                          />
                        </div>
                        <span className="text-xs w-10 text-right">
                          {b.progress_pct}%
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-4">
                      <StatusBadge status={b.status} />
                    </td>
                    <td className="px-5 py-4">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => loadBatchContacts(b, "all")}
                          className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
                          title="View Contacts"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        {b.is_locked_future &&
                          b.status !== "completed" &&
                          b.status !== "cancelled" && (
                            <button
                              type="button"
                              onClick={() => handleStartOrResume(b, true)}
                              className="hk-btn-secondary"
                              title="Run this upcoming batch manually today"
                            >
                              <Play className="w-4 h-4" />
                              Run Now
                            </button>
                          )}
                        {!b.is_locked_future &&
                          b.status !== "completed" &&
                          b.status !== "cancelled" && (
                            <button
                              type="button"
                              onClick={() => handleStartOrResume(b)}
                              className="hk-btn-primary"
                              title={
                                b.processed_contacts > 0
                                  ? "Resume Batch"
                                  : "Start Batch"
                              }
                            >
                              <Play className="w-4 h-4" />
                              {b.processed_contacts > 0 ? "Resume" : "Start"}
                            </button>
                          )}
                        {b.status === "in_progress" && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleBatchControl(b, "pause")}
                              className="p-1.5 rounded-lg hover:bg-amber-50 dark:hover:bg-amber-950/40 text-amber-600"
                              title="Pause"
                            >
                              <Pause className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleBatchControl(b, "stop")}
                              className="p-1.5 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/40 text-red-500"
                              title="Stop"
                            >
                              <Square className="w-4 h-4" />
                            </button>
                          </>
                        )}
                        {b.failed + b.needs_review > 0 && (
                          <button
                            type="button"
                            onClick={() => loadBatchContacts(b, "failed")}
                            className="p-1.5 rounded-lg hover:bg-amber-50 dark:hover:bg-amber-950/40 text-amber-600"
                            title="Review Failed"
                          >
                            <AlertTriangle className="w-4 h-4" />
                          </button>
                        )}
                        <a
                          href={downloadUrl(`/batches/${b.id}/export`)}
                          className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
                          title="Export Excel Report"
                        >
                          <Download className="w-4 h-4" />
                        </a>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* View Contacts Modal */}
      <Modal
        open={Boolean(viewBatch)}
        onClose={() => setViewBatch(null)}
        title={`Day ${viewBatch?.day_number} Contacts — ${viewBatch?.campaign_name}`}
        subtitle={`Batch ID: ${viewBatch?.batch_uid} • Range ${viewBatch?.contact_range_start}–${viewBatch?.contact_range_end}`}
        maxWidth="max-w-4xl"
      >
        <div className="flex justify-between items-center gap-3 mb-4">
          <Select
            className="w-auto min-w-[180px]"
            value={contactStatusFilter}
            onChange={(val) => viewBatch && loadBatchContacts(viewBatch, val)}
            options={[
              { value: "all", label: "All Statuses" },
              { value: "pending", label: "Pending" },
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
          {viewBatch && (
            <a
              href={downloadUrl(`/batches/${viewBatch.id}/export`)}
              className="hk-btn-secondary text-xs py-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              Export Batch Excel
            </a>
          )}
        </div>
        <div className="overflow-auto max-h-80 border border-slate-200 dark:border-slate-800 rounded-xl">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 dark:bg-slate-900">
              <tr>
                <th className="px-3 py-2">#</th>
                <th className="px-3 py-2">Contact</th>
                <th className="px-3 py-2">Phone</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2">Reason / Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {batchContacts.map((bc) => (
                <tr key={bc.batch_contact_id}>
                  <td className="px-3 py-2 text-slate-400">
                    {bc.sequence_order}
                  </td>
                  <td className="px-3 py-2 font-medium">{bc.name || "—"}</td>
                  <td className="px-3 py-2 font-mono">{bc.phone}</td>
                  <td className="px-3 py-2">
                    <StatusBadge status={bc.status} />
                    {bc.status === "needs_review" && (
                      <div className="row">
                        {["confirmed_sent", "failed"].map((outcome) => (
                          <button
                            key={outcome}
                            className="hk-btn-secondary"
                            onClick={() => setOutcomeConfirm({ bc, outcome })}
                          >
                            {outcome === "failed" ? "Failed" : "Sent"}
                          </button>
                        ))}
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-2 text-slate-500">
                    {bc.error_reason || bc.notes || "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Modal>

      {/* Contact-by-Contact Execution Workflow Modal */}
      <Modal
        open={Boolean(execBatch)}
        onClose={() => setExecBatch(null)}
        title={`Batch Runner — Day ${execBatch?.day_number}`}
        subtitle={`${execBatch?.campaign_name} • ${execBatch?.processed_contacts ?? 0}/${execBatch?.total_contacts ?? 0} processed`}
        maxWidth="max-w-2xl"
      >
        {execBatch && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 dark:bg-slate-900 p-3 text-xs">
              <div className="flex items-center gap-2">
                <StatusBadge status={execBatch.status} />
                <span>Progress: {execBatch.progress_pct}%</span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <div
                  className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-0.5"
                  title="Switch between manual and automatic sending"
                >
                  {(
                    [
                      [false, "Manual"],
                      [true, "Auto"],
                    ] as const
                  ).map(([isAuto, label]) => (
                    <button
                      key={label}
                      type="button"
                      onClick={() => setAutoMode(isAuto)}
                      className={`px-2.5 py-1 rounded-md text-xs font-semibold transition ${
                        autoMode === isAuto
                          ? "bg-[#075E54] text-white shadow-sm"
                          : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => handleBatchControl(execBatch, "pause")}
                  className="hk-btn-secondary py-1 px-2.5 text-xs"
                >
                  <Pause className="w-3.5 h-3.5" />
                  Pause
                </button>
                <button
                  type="button"
                  onClick={() => handleBatchControl(execBatch, "stop")}
                  className="hk-btn-secondary py-1 px-2.5 text-xs"
                >
                  <Square className="w-3.5 h-3.5" />
                  Stop
                </button>
              </div>
            </div>

            {currentContact ? (
              <div className="space-y-4">
                <div className="rounded-xl border border-slate-200 dark:border-slate-700 p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="font-semibold text-base">
                        {currentContact.name || "Contact"}
                      </div>
                      <div className="text-xs font-mono text-slate-500">
                        {currentContact.phone}
                      </div>
                    </div>
                    <StatusBadge status={currentContact.status} />
                  </div>
                  <div className="text-xs text-slate-500">
                    Consent:{" "}
                    <strong className="text-[#128C7E]">
                      {currentContact.consent_status}
                    </strong>{" "}
                    ({currentContact.consent_source})
                  </div>
                  <div className="rounded-xl bg-[#e7f8ee] dark:bg-[#0f2c27] p-3 text-sm whitespace-pre-wrap mt-2">
                    {currentContact.rendered_message}
                  </div>
                </div>

                <button
                  className="hk-btn-primary w-full"
                  disabled={execBusy || autoMode}
                  onClick={() => void sendCurrentContact()}
                >
                  {autoMode
                    ? "Auto-sending active…"
                    : execBusy
                      ? "Sending…"
                      : "Send this message"}
                </button>

                <div>
                  <label className="hk-label">
                    Optional Error / Review Reason
                  </label>
                  <input
                    className="hk-input"
                    value={errorReason}
                    onChange={(e) => setErrorReason(e.target.value)}
                    placeholder="e.g. Number not on WhatsApp, or uncertain state"
                  />
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  <button
                    type="button"
                    disabled={execBusy}
                    onClick={() => handleOutcome("confirmed_sent")}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-slate-950 font-semibold text-xs py-2.5 px-3"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    Already sent manually
                  </button>
                  <button
                    type="button"
                    disabled={execBusy}
                    onClick={() => handleOutcome("failed")}
                    className="hk-btn-danger py-2.5 text-xs"
                  >
                    <XCircle className="w-4 h-4" />
                    Mark Failed
                  </button>
                  <button
                    type="button"
                    disabled={execBusy}
                    onClick={() => handleOutcome("needs_review")}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-semibold text-xs py-2.5 px-3"
                  >
                    <AlertTriangle className="w-4 h-4" />
                    Needs Review
                  </button>
                  <button
                    type="button"
                    disabled={execBusy}
                    onClick={() => handleOutcome("skipped")}
                    className="hk-btn-secondary py-2.5 text-xs"
                  >
                    <SkipForward className="w-4 h-4" />
                    Skip
                  </button>
                  <button
                    type="button"
                    disabled={execBusy}
                    onClick={() => handleOutcome("opted_out")}
                    className="hk-btn-secondary py-2.5 text-xs text-red-500"
                  >
                    <ShieldBan className="w-4 h-4" />
                    Mark Opted Out
                  </button>
                </div>
              </div>
            ) : (
              <div className="text-center py-6 space-y-3">
                <p className="text-sm text-slate-500">
                  {execBatch.status === "completed"
                    ? "This batch is completed!"
                    : "Click below to prepare the next eligible contact."}
                </p>
                {execBatch.status !== "completed" &&
                  !execBatch.is_locked_future && (
                    <button
                      type="button"
                      disabled={execBusy}
                      onClick={() => handleStartOrResume(execBatch)}
                      className="hk-btn-primary"
                    >
                      <Play className="w-4 h-4" />
                      Load Next Contact
                    </button>
                  )}
              </div>
            )}
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(outcomeConfirm)}
        onClose={() => setOutcomeConfirm(null)}
        onConfirm={async () => {
          if (!outcomeConfirm) return;
          const { bc, outcome } = outcomeConfirm;
          try {
            await api.post(
              "/batches/contacts/" + bc.batch_contact_id + "/outcome",
              { outcome },
            );
            setBatchContacts((rows) =>
              rows.map((x) => (x === bc ? { ...x, status: outcome } : x)),
            );
            loadBatches();
            setOutcomeConfirm(null);
          } catch (e: any) {
            notify(e.message, "error");
          }
        }}
        title="Confirm Message Outcome"
        description="Have you verified this message outcome directly in WhatsApp?"
        confirmLabel={
          outcomeConfirm?.outcome === "failed" ? "Mark Failed" : "Mark Sent"
        }
        danger={outcomeConfirm?.outcome === "failed"}
      />
    </div>
  );
};
