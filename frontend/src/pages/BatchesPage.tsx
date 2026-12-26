import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Download,
  ExternalLink,
  Eye,
  FlaskConical,
  Lock,
  Pause,
  Play,
  ShieldBan,
  SkipForward,
  Square,
  XCircle,
} from 'lucide-react';
import { api, downloadUrl } from '../services/api';
import { BatchContactItem, BatchSummary, Campaign, DailyAllowance } from '../types';
import { StatusBadge } from '../components/ui/StatusBadge';
import { Modal } from '../components/ui/Modal';
import { EmptyState } from '../components/ui/EmptyState';
import { useToast } from '../components/ui/Toast';

interface BatchesPageProps {
  demoMode: boolean;
  initialCampaignId?: number;
  initialBatchId?: number;
  refreshTick: number;
}

export const BatchesPage: React.FC<BatchesPageProps> = ({
  demoMode,
  initialCampaignId,
  initialBatchId,
  refreshTick,
}) => {
  const { notify } = useToast();
  const [batches, setBatches] = useState<BatchSummary[]>([]);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [allowance, setAllowance] = useState<DailyAllowance | null>(null);
  const [campaignFilter, setCampaignFilter] = useState<string>(initialCampaignId ? String(initialCampaignId) : 'all');
  const [statusFilter, setStatusFilter] = useState('all');

  // View contacts modal
  const [viewBatch, setViewBatch] = useState<BatchSummary | null>(null);
  const [batchContacts, setBatchContacts] = useState<BatchContactItem[]>([]);
  const [contactStatusFilter, setContactStatusFilter] = useState('all');

  // Active execution workflow modal
  const [execBatch, setExecBatch] = useState<BatchSummary | null>(null);
  const [currentContact, setCurrentContact] = useState<any | null>(null);
  const [errorReason, setErrorReason] = useState('');
  const [execBusy, setExecBusy] = useState(false);

  const loadBatches = useCallback(async () => {
    try {
      const qs = new URLSearchParams({ demo: String(demoMode), status: statusFilter });
      if (campaignFilter !== 'all') qs.set('campaign_id', campaignFilter);
      const [bRes, cRes] = await Promise.all([
        api.get<{ allowance: DailyAllowance; items: BatchSummary[] }>(`/batches?${qs}`),
        api.get<Campaign[]>(`/campaigns?demo=${demoMode}`),
      ]);
      setBatches(bRes.items);
      setAllowance(bRes.allowance);
      setCampaigns(cRes);
    } catch (err: any) {
      notify(err.message || 'Failed to load batches', 'error');
    }
  }, [demoMode, campaignFilter, statusFilter, notify]);

  useEffect(() => {
    loadBatches();
  }, [loadBatches, refreshTick]);

  const loadBatchContacts = async (batch: BatchSummary, st = 'all') => {
    setViewBatch(batch);
    setContactStatusFilter(st);
    try {
      const res = await api.get<{ batch: BatchSummary; items: BatchContactItem[] }>(
        `/batches/${batch.id}/contacts?status=${st}`
      );
      setBatchContacts(res.items);
    } catch (err: any) {
      notify(err.message || 'Failed to load batch contacts', 'error');
    }
  };

  const fetchNextContact = async (batchId: number) => {
    setExecBusy(true);
    try {
      const res = await api.post<any>(`/batches/${batchId}/next-contact`);
      if (res.done) {
        setCurrentContact(null);
        setExecBatch(res.batch);
        notify('All contacts in this batch have been processed!', 'success');
      } else {
        setCurrentContact(res);
        setExecBatch(res.batch);
        setAllowance(res.allowance);
      }
      loadBatches();
    } catch (err: any) {
      notify(err.message || 'Stopped batch workflow', 'warning');
      loadBatches();
    } finally {
      setExecBusy(false);
    }
  };

  const handleStartOrResume = async (batch: BatchSummary) => {
    try {
      const updated = await api.post<BatchSummary>(`/batches/${batch.id}/start`);
      setExecBatch(updated);
      await fetchNextContact(batch.id);
    } catch (err: any) {
      notify(err.message || 'Cannot start batch', 'error');
    }
  };

  // Auto-open initial batch from Dashboard CTA
  useEffect(() => {
    if (initialBatchId && batches.length > 0) {
      const found = batches.find((b) => b.id === initialBatchId);
      if (found) setExecBatch(found);
    }
  }, [initialBatchId, batches]);

  const handleOutcome = async (outcome: string) => {
    if (!currentContact || !execBatch) return;
    setExecBusy(true);
    try {
      await api.post(`/batches/contacts/${currentContact.batch_contact_id}/outcome`, {
        outcome,
        error_reason: outcome === 'failed' || outcome === 'needs_review' ? errorReason : '',
      });
      setErrorReason('');
      await fetchNextContact(execBatch.id);
    } catch (err: any) {
      notify(err.message || 'Could not record outcome', 'error');
    } finally {
      setExecBusy(false);
    }
  };

  const handleSimulate = async (batch: BatchSummary, count: number) => {
    setExecBusy(true);
    try {
      const res = await api.post<any>(`/batches/${batch.id}/simulate`, { count, failure_rate: 0.05 });
      setExecBatch(res.batch);
      setAllowance(res.allowance);
      notify(
        `Simulated ${res.processed_now} demo contacts (${res.outcomes.confirmed_sent} confirmed, ${res.outcomes.failed} failed, ${res.outcomes.needs_review} review).`,
        'success'
      );
      if (res.stopped_reason) notify(res.stopped_reason, 'info');
      loadBatches();
    } catch (err: any) {
      notify(err.message || 'Simulation error', 'error');
    } finally {
      setExecBusy(false);
    }
  };

  const handleBatchControl = async (batch: BatchSummary, action: 'pause' | 'stop') => {
    try {
      const updated = await api.post<BatchSummary>(`/batches/${batch.id}/${action}`);
      if (execBatch?.id === batch.id) setExecBatch(updated);
      notify(`Batch Day ${batch.day_number} ${action === 'pause' ? 'paused' : 'stopped'}.`, 'info');
      loadBatches();
    } catch (err: any) {
      notify(err.message || 'Action failed', 'error');
    }
  };

  return (
    <div className="space-y-6">
      {/* Allowance summary strip */}
      {allowance && (
        <div className="hk-card p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#075E54]/10 text-[#075E54] dark:text-[#25D366] flex items-center justify-center">
              <CalendarClock className="w-5 h-5" />
            </div>
            <div>
              <div className="text-sm font-semibold">
                Overall Daily Allowance ({allowance.date} • {allowance.timezone})
              </div>
              <div className="text-xs text-slate-500">
                Processed {allowance.total_processed} / {allowance.overall_daily_limit} •{' '}
                <strong className="text-[#128C7E]">{allowance.remaining} remaining</strong> across all campaigns
              </div>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <select
              className="hk-input w-auto min-w-[200px]"
              value={campaignFilter}
              onChange={(e) => setCampaignFilter(e.target.value)}
            >
              <option value="all">All Campaigns</option>
              {campaigns.map((c) => (
                <option key={c.id} value={String(c.id)}>
                  {c.name}
                </option>
              ))}
            </select>
            <select
              className="hk-input w-auto min-w-[150px]"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="all">All Statuses</option>
              <option value="ready">Ready</option>
              <option value="upcoming">Upcoming</option>
              <option value="in_progress">In Progress</option>
              <option value="paused">Paused</option>
              <option value="completed">Completed</option>
              <option value="partially_completed">Partially Completed</option>
              <option value="cancelled">Cancelled</option>
            </select>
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
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 dark:bg-slate-900/60 text-xs uppercase text-slate-500">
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
                  <tr key={b.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-900/40">
                    <td className="px-4 py-3">
                      <div className="font-semibold flex items-center gap-1.5">
                        <span>Day {b.day_number}</span>
                        {b.is_locked_future && (
                          <Lock className="w-3.5 h-3.5 text-slate-400" aria-label="Locked until planned date" />
                        )}
                      </div>
                      <div className="text-xs text-slate-500 truncate max-w-[200px]">{b.campaign_name}</div>
                    </td>
                    <td className="px-4 py-3 text-xs font-mono">{b.planned_date}</td>
                    <td className="px-4 py-3 text-xs">
                      {b.contact_range_start}–{b.contact_range_end} ({b.total_contacts})
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <span className="text-[#25D366] font-semibold">{b.confirmed_sent}</span> /{' '}
                      <span className="text-red-500 font-semibold">{b.failed + b.needs_review}</span> /{' '}
                      <span className="text-slate-500">{b.pending_contacts}</span>
                    </td>
                    <td className="px-4 py-3 w-36">
                      <div className="flex items-center gap-2">
                        <div className="h-2 flex-1 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                          <div className="h-full bg-[#128C7E] rounded-full" style={{ width: `${b.progress_pct}%` }} />
                        </div>
                        <span className="text-xs w-10 text-right">{b.progress_pct}%</span>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={b.status} />
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => loadBatchContacts(b, 'all')}
                          className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
                          title="View Contacts"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        {!b.is_locked_future && b.status !== 'completed' && b.status !== 'cancelled' && (
                          <button
                            type="button"
                            onClick={() => handleStartOrResume(b)}
                            className="p-1.5 rounded-lg hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-[#075E54] dark:text-[#25D366]"
                            title={b.processed_contacts > 0 ? 'Resume Batch' : 'Start Batch'}
                          >
                            <Play className="w-4 h-4" />
                          </button>
                        )}
                        {b.status === 'in_progress' && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleBatchControl(b, 'pause')}
                              className="p-1.5 rounded-lg hover:bg-amber-50 dark:hover:bg-amber-950/40 text-amber-600"
                              title="Pause"
                            >
                              <Pause className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleBatchControl(b, 'stop')}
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
                            onClick={() => loadBatchContacts(b, 'failed')}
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
          <select
            className="hk-input w-auto min-w-[180px]"
            value={contactStatusFilter}
            onChange={(e) => viewBatch && loadBatchContacts(viewBatch, e.target.value)}
          >
            <option value="all">All Statuses</option>
            <option value="pending">Pending</option>
            <option value="awaiting_confirmation">Awaiting Confirmation</option>
            <option value="confirmed_sent">Confirmed Sent</option>
            <option value="failed">Failed</option>
            <option value="needs_review">Needs Review</option>
            <option value="skipped">Skipped</option>
            <option value="opted_out">Opted Out</option>
          </select>
          {viewBatch && (
            <a href={downloadUrl(`/batches/${viewBatch.id}/export`)} className="hk-btn-secondary text-xs py-1.5">
              <Download className="w-3.5 h-3.5" />
              Export Batch Excel
            </a>
          )}
        </div>
        <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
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
                  <td className="px-3 py-2 text-slate-400">{bc.sequence_order}</td>
                  <td className="px-3 py-2 font-medium">{bc.name || '—'}</td>
                  <td className="px-3 py-2 font-mono">{bc.phone}</td>
                  <td className="px-3 py-2">
                    <StatusBadge status={bc.status} />
                  </td>
                  <td className="px-3 py-2 text-slate-500">{bc.error_reason || bc.notes || '—'}</td>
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
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => handleBatchControl(execBatch, 'pause')}
                  className="hk-btn-secondary py-1 px-2.5 text-xs"
                >
                  <Pause className="w-3.5 h-3.5" />
                  Pause
                </button>
                <button
                  type="button"
                  onClick={() => handleBatchControl(execBatch, 'stop')}
                  className="hk-btn-secondary py-1 px-2.5 text-xs"
                >
                  <Square className="w-3.5 h-3.5" />
                  Stop
                </button>
              </div>
            </div>

            {execBatch.is_demo && (
              <div className="rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/30 p-4 space-y-3">
                <div className="flex items-center gap-2 text-xs font-semibold text-amber-800 dark:text-amber-300">
                  <FlaskConical className="w-4 h-4" />
                  Demo Mode Simulator — Never touches WhatsApp Web
                </div>
                <div className="flex flex-wrap gap-2">
                  {[1, 10, 25].map((cnt) => (
                    <button
                      key={cnt}
                      type="button"
                      disabled={execBusy}
                      onClick={() => handleSimulate(execBatch, cnt)}
                      className="hk-btn-primary py-1.5 px-3 text-xs"
                    >
                      Simulate +{cnt} Contact{cnt > 1 ? 's' : ''}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {currentContact ? (
              <div className="space-y-4">
                <div className="rounded-xl border border-slate-200 dark:border-slate-700 p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="font-semibold text-base">{currentContact.name || 'Contact'}</div>
                      <div className="text-xs font-mono text-slate-500">{currentContact.phone}</div>
                    </div>
                    <StatusBadge status={currentContact.status} />
                  </div>
                  <div className="text-xs text-slate-500">
                    Consent: <strong className="text-[#128C7E]">{currentContact.consent_status}</strong> ({currentContact.consent_source})
                  </div>
                  <div className="rounded-xl bg-[#e7f8ee] dark:bg-[#0f2c27] p-3 text-sm whitespace-pre-wrap mt-2">
                    {currentContact.rendered_message}
                  </div>
                </div>

                {!execBatch.is_demo && currentContact.whatsapp_web_url && (
                  <button
                    type="button"
                    onClick={async () => {
                      await api.post('/whatsapp/open-chat', {
                        phone: currentContact.phone,
                        message: currentContact.rendered_message,
                      });
                      notify('Opened contact chat in dedicated Chrome window. Press Send there, then confirm below.', 'info');
                    }}
                    className="w-full hk-btn-secondary py-2.5"
                  >
                    <ExternalLink className="w-4 h-4" />
                    Open Message in WhatsApp Web for Human Review
                  </button>
                )}

                <div>
                  <label className="hk-label">Optional Error / Review Reason</label>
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
                    onClick={() => handleOutcome('confirmed_sent')}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-slate-950 font-semibold text-xs py-2.5 px-3"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    Confirmed Sent
                  </button>
                  <button
                    type="button"
                    disabled={execBusy}
                    onClick={() => handleOutcome('failed')}
                    className="hk-btn-danger py-2.5 text-xs"
                  >
                    <XCircle className="w-4 h-4" />
                    Mark Failed
                  </button>
                  <button
                    type="button"
                    disabled={execBusy}
                    onClick={() => handleOutcome('needs_review')}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-semibold text-xs py-2.5 px-3"
                  >
                    <AlertTriangle className="w-4 h-4" />
                    Needs Review
                  </button>
                  <button
                    type="button"
                    disabled={execBusy}
                    onClick={() => handleOutcome('skipped')}
                    className="hk-btn-secondary py-2.5 text-xs"
                  >
                    <SkipForward className="w-4 h-4" />
                    Skip
                  </button>
                  <button
                    type="button"
                    disabled={execBusy}
                    onClick={() => handleOutcome('opted_out')}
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
                  {execBatch.status === 'completed'
                    ? 'This batch is completed!'
                    : 'Click below to prepare the next eligible contact.'}
                </p>
                {execBatch.status !== 'completed' && !execBatch.is_locked_future && (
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
    </div>
  );
};
