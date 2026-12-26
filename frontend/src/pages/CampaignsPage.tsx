import React, { useCallback, useEffect, useState } from 'react';
import {
  Archive,
  CalendarClock,
  Copy,
  Megaphone,
  Pause,
  Play,
  Plus,
  Trash2,
} from 'lucide-react';
import { api } from '../services/api';
import { Campaign, Contact, ContactGroup, MessageTemplate, PageId } from '../types';
import { StatusBadge } from '../components/ui/StatusBadge';
import { ConfirmDialog, Modal } from '../components/ui/Modal';
import { EmptyState } from '../components/ui/EmptyState';
import { useToast } from '../components/ui/Toast';

interface CampaignsPageProps {
  demoMode: boolean;
  onNavigate: (page: PageId, opts?: { campaignId?: number }) => void;
}

const PRESET_LIMITS = [25, 50, 70, 100];
const VARIABLES = ['{{name}}', '{{phone}}', '{{company}}', '{{city}}'];
const EMOJIS = ['👋', '😊', '✅', '📅', '🎉', '🙏', '📌', '📞'];

export const CampaignsPage: React.FC<CampaignsPageProps> = ({ demoMode, onNavigate }) => {
  const { notify } = useToast();
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [groups, setGroups] = useState<ContactGroup[]>([]);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [templates, setTemplates] = useState<MessageTemplate[]>([]);
  const [audienceMode, setAudienceMode] = useState<'group' | 'contacts' | 'numbers'>('group');
  const [selectedContactIds, setSelectedContactIds] = useState<number[]>([]);
  const [contactSearch, setContactSearch] = useState('');
  const [manualNumbersText, setManualNumbersText] = useState('');
  const [addingNumbers, setAddingNumbers] = useState(false);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [step, setStep] = useState(1);
  const [deleteTarget, setDeleteTarget] = useState<Campaign | null>(null);
  const [batchPreview, setBatchPreview] = useState<{ total_batches: number; estimated_completion_date: string; batches: any[] } | null>(null);

  const [form, setForm] = useState({
    name: '',
    client_name: '',
    description: '',
    campaign_type: 'Customer Follow-up',
    start_date: new Date().toISOString().slice(0, 10),
    group_id: '',
    template_id: '',
    message_body: 'Hi {{name}}, thank you for opting in to updates from {{company}} in {{city}}. Reply anytime if you have questions!',
    include_opt_out: true,
    opt_out_text: 'Reply STOP to opt out of future messages.',
    media_filename: '',
    daily_limit: 70,
    skip_weekends: false,
  });

  const loadData = useCallback(async () => {
    try {
      const [c, g, t, ct] = await Promise.all([
        api.get<Campaign[]>(`/campaigns?demo=${demoMode}`),
        api.get<ContactGroup[]>(`/groups?demo=${demoMode}`),
        api.get<MessageTemplate[]>(`/templates?demo=${demoMode}`),
        api.get<{ items: Contact[] }>(`/contacts?consent_status=opted_in&limit=500&demo=${demoMode}`),
      ]);
      setCampaigns(c);
      setGroups(g);
      setTemplates(t);
      setContacts(ct.items || []);
    } catch (err: any) {
      notify(err.message || 'Failed to load campaigns', 'error');
    }
  }, [demoMode, notify]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const selectedGroup = groups.find((g) => String(g.id) === form.group_id);
  const eligibleCount =
    audienceMode === 'group' ? (selectedGroup?.eligible_members ?? 0) : selectedContactIds.length;

  useEffect(() => {
    if (!wizardOpen || eligibleCount < 1 || form.daily_limit < 1) {
      setBatchPreview(null);
      return;
    }
    api
      .post<any>('/campaigns/preview-batches', {
        eligible_count: eligibleCount,
        daily_limit: form.daily_limit,
        start_date: form.start_date,
        skip_weekends: form.skip_weekends,
      })
      .then(setBatchPreview)
      .catch(() => setBatchPreview(null));
  }, [wizardOpen, eligibleCount, form.daily_limit, form.start_date, form.skip_weekends]);

  const renderedPreview = form.message_body
    .replace(/\{\{name\}\}/gi, 'Aarav Sharma')
    .replace(/\{\{phone\}\}/gi, '+919876543210')
    .replace(/\{\{company\}\}/gi, 'Demo Retail Pvt Ltd')
    .replace(/\{\{city\}\}/gi, 'Mumbai')
    .concat(form.include_opt_out && form.opt_out_text ? `\n\n${form.opt_out_text}` : '');

  const handleLaunchCampaign = async (campaign: Campaign) => {
    try {
      const batchesRes = await api.get<any>(`/batches?demo=${demoMode}`);
      const batches: any[] = Array.isArray(batchesRes) ? batchesRes : (batchesRes?.items || []);
      const target = batches.find((b) => b.campaign_id === campaign.id && b.status !== 'completed');
      if (!target) {
        notify('No pending batch found for this campaign.', 'warning');
        return;
      }
      await api.post(`/batches/${target.id}/start`);
      notify(`Launching '${campaign.name}'...`, 'info');

      let sentCount = 0;
      while (true) {
        let next: any;
        try {
          next = await api.post<any>(`/batches/${target.id}/next-contact`);
        } catch {
          break;
        }
        const phone = next?.contact?.phone || next?.phone;
        const msg = next?.rendered_message || next?.message;
        const bcId = next?.batch_contact_id ?? next?.id;
        if (!phone || !msg || !bcId) {
          break;
        }
        await api.post('/whatsapp/open-chat', {
          phone,
          message: msg,
        });
        await new Promise((r) => setTimeout(r, 500));
        await api.post(`/batches/contacts/${bcId}/outcome`, { outcome: 'confirmed_sent' });
        sentCount += 1;
      }

      notify(`Completed '${campaign.name}' — processed ${sentCount} contact(s)!`, 'success');
      await loadData();
    } catch (err: any) {
      notify(err.message || 'Failed to launch campaign', 'error');
    }
  };

  const handleCreate = async (launchImmediately = false) => {
    try {
      const payload = {
        name: form.name,
        client_name: form.client_name,
        description: form.description,
        campaign_type: form.campaign_type,
        start_date: form.start_date,
        daily_limit: Number(form.daily_limit),
        skip_weekends: form.skip_weekends,
        message_body: form.message_body,
        template_id: form.template_id ? Number(form.template_id) : null,
        include_opt_out: form.include_opt_out,
        opt_out_text: form.opt_out_text,
        media_filename: form.media_filename || null,
        group_id: audienceMode === 'group' && form.group_id ? Number(form.group_id) : null,
        contact_ids: audienceMode !== 'group' ? selectedContactIds : null,
      };
      const created = await api.post<Campaign>(`/campaigns?demo=${demoMode}`, payload);
      notify(`Created '${created.name}' with ${created.total_batches} automatic day-wise batches!`, 'success');
      setWizardOpen(false);
      setStep(1);
      await loadData();
      if (launchImmediately) {
        void handleLaunchCampaign(created);
      }
      loadData();
    } catch (err: any) {
      notify(err.message || 'Failed to create campaign', 'error');
    }
  };

  const runAction = async (path: string, msg: string) => {
    try {
      await api.post(path);
      notify(msg, 'success');
      loadData();
    } catch (err: any) {
      notify(err.message || 'Action failed', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">Campaign Management</h2>
          <p className="text-xs text-slate-500">
            Create independent campaigns with immutable message versions and automatic day-wise batch scheduling.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setStep(1);
            setWizardOpen(true);
            setForm((prev) => ({
              ...prev,
              group_id: prev.group_id || (groups[0] ? String(groups[0].id) : ''),
            }));
          }}
          className="hk-btn-primary"
        >
          <Plus className="w-4 h-4" />
          New Campaign Wizard
        </button>
      </div>

      {campaigns.length === 0 ? (
        <div className="hk-card">
          <EmptyState
            icon={Megaphone}
            title="No campaigns created yet"
            description="Use the 5-step Campaign Wizard to select opted-in contacts, pick a message template, and auto-generate day-wise batches."
            action={
              <button type="button" onClick={() => setWizardOpen(true)} className="hk-btn-primary">
                Create First Campaign
              </button>
            }
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {campaigns.map((c) => (
            <div key={c.id} className="hk-card p-5 flex flex-col justify-between gap-4">
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="font-semibold text-base truncate">{c.name}</h3>
                      <StatusBadge status={c.status} />
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {c.client_name ? `${c.client_name} • ` : ''}
                      {c.campaign_type} • Starts {c.start_date} • Est. End {c.estimated_completion_date}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-4 gap-2 mt-4">
                  <div className="rounded-xl bg-slate-50 dark:bg-slate-900 p-2.5">
                    <div className="text-[11px] text-slate-500">Eligible</div>
                    <div className="font-bold text-sm">{c.eligible_contacts}</div>
                  </div>
                  <div className="rounded-xl bg-slate-50 dark:bg-slate-900 p-2.5">
                    <div className="text-[11px] text-slate-500">Daily Limit</div>
                    <div className="font-bold text-sm">{c.daily_limit}</div>
                  </div>
                  <div className="rounded-xl bg-slate-50 dark:bg-slate-900 p-2.5">
                    <div className="text-[11px] text-slate-500">Batches</div>
                    <div className="font-bold text-sm">
                      {c.completed_batches}/{c.total_batches}
                    </div>
                  </div>
                  <div className="rounded-xl bg-slate-50 dark:bg-slate-900 p-2.5">
                    <div className="text-[11px] text-slate-500">Sent</div>
                    <div className="font-bold text-sm text-[#25D366]">{c.confirmed_sent}</div>
                  </div>
                </div>

                <div className="mt-4">
                  <div className="flex justify-between text-xs mb-1">
                    <span className="text-slate-500">Progress</span>
                    <span className="font-medium">{c.progress_pct}%</span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full bg-[#128C7E] rounded-full"
                      style={{ width: `${c.progress_pct}%` }}
                    />
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => onNavigate('batches', { campaignId: c.id })}
                  className="hk-btn-primary py-1.5 px-3 text-xs"
                >
                  <CalendarClock className="w-3.5 h-3.5" />
                  View Batches ({c.total_batches})
                </button>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => handleLaunchCampaign(c)}
                    className="px-2.5 py-1.5 rounded-lg bg-[#075E54] text-white text-xs font-medium hover:bg-[#064e46] flex items-center gap-1"
                    title="Launch Campaign"
                  >
                    <Play className="w-3.5 h-3.5" />
                    Launch
                  </button>
                  {c.status === 'active' ? (
                    <button
                      type="button"
                      onClick={() => runAction(`/campaigns/${c.id}/pause`, 'Campaign paused.')}
                      className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
                      title="Pause"
                    >
                      <Pause className="w-4 h-4" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => runAction(`/campaigns/${c.id}/resume`, 'Campaign resumed.')}
                      className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-emerald-600"
                      title="Resume"
                    >
                      <Play className="w-4 h-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => runAction(`/campaigns/${c.id}/duplicate`, 'Campaign duplicated.')}
                    className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
                    title="Duplicate"
                  >
                    <Copy className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => runAction(`/campaigns/${c.id}/archive`, 'Campaign archived.')}
                    className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
                    title="Archive"
                  >
                    <Archive className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(c)}
                    className="p-2 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/40 text-red-500"
                    title="Delete"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* 5-Step Campaign Creation Wizard */}
      <Modal
        open={wizardOpen}
        onClose={() => setWizardOpen(false)}
        title={`Create Campaign — Step ${step} of 5`}
        subtitle={['Campaign Details', 'Select Contacts', 'Create Message', 'Configure Daily Limit', 'Review & Confirm'][step - 1]}
        maxWidth="max-w-3xl"
      >
        {/* Stepper */}
        <div className="grid grid-cols-5 gap-1.5 mb-6">
          {['Details', 'Contacts', 'Message', 'Daily Limit', 'Review'].map((label, idx) => (
            <button
              key={label}
              type="button"
              onClick={() => setStep(idx + 1)}
              className={`h-2 rounded-full transition ${
                idx + 1 <= step ? 'bg-[#075E54] dark:bg-[#25D366]' : 'bg-slate-200 dark:bg-slate-700'
              }`}
              title={label}
            />
          ))}
        </div>

        {step === 1 && (
          <div className="space-y-4">
            <div>
              <label className="hk-label">Campaign Name *</label>
              <input
                className="hk-input"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="e.g. Existing Customer Updates"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="hk-label">Client Name</label>
                <input
                  className="hk-input"
                  value={form.client_name}
                  onChange={(e) => setForm({ ...form, client_name: e.target.value })}
                  placeholder="Optional client name"
                />
              </div>
              <div>
                <label className="hk-label">Campaign Type</label>
                <select
                  className="hk-input"
                  value={form.campaign_type}
                  onChange={(e) => setForm({ ...form, campaign_type: e.target.value })}
                >
                  <option>Customer Follow-up</option>
                  <option>Service Update</option>
                  <option>Appointment Reminder</option>
                  <option>Order Update</option>
                  <option>Product Launch</option>
                  <option>Welcome</option>
                  <option>Promotional</option>
                </select>
              </div>
            </div>
            <div>
              <label className="hk-label">Start Date</label>
              <input
                type="date"
                className="hk-input"
                value={form.start_date}
                onChange={(e) => setForm({ ...form, start_date: e.target.value })}
              />
            </div>
            <div>
              <label className="hk-label">Description</label>
              <textarea
                rows={2}
                className="hk-input"
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
              />
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              {(
                [
                  { id: 'group', label: 'Contact Group' },
                  { id: 'contacts', label: `Select Contacts (${selectedContactIds.length})` },
                  { id: 'numbers', label: 'Enter Numbers' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setAudienceMode(m.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition ${
                    audienceMode === m.id
                      ? 'bg-[#075E54] text-white border-[#075E54]'
                      : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            {audienceMode === 'group' && (
              <>
                <div>
                  <label className="hk-label">Select Contact Group *</label>
                  <select
                    className="hk-input"
                    value={form.group_id}
                    onChange={(e) => setForm({ ...form, group_id: e.target.value })}
                  >
                    <option value="">— Choose a contact group —</option>
                    {groups.map((g) => (
                      <option key={g.id} value={String(g.id)}>
                        {g.name} ({g.eligible_members} eligible / {g.total_members} total)
                      </option>
                    ))}
                  </select>
                </div>
                {selectedGroup ? (
                  <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 p-4 text-sm">
                    <div className="font-semibold text-emerald-800 dark:text-emerald-300">
                      {selectedGroup.eligible_members.toLocaleString()} Eligible Opted-In Contacts Selected
                    </div>
                    <div className="text-xs text-emerald-700/80 dark:text-emerald-400 mt-1">
                      {selectedGroup.total_members - selectedGroup.eligible_members} contact(s) without documented opt-in consent will be excluded automatically.
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">
                    Tip: You can also switch to "Select Contacts" or "Enter Numbers" above.
                  </p>
                )}
              </>
            )}

            {audienceMode === 'contacts' && (
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <input
                    className="hk-input flex-1"
                    placeholder="Search opted-in contacts by name or phone..."
                    value={contactSearch}
                    onChange={(e) => setContactSearch(e.target.value)}
                  />
                  <button
                    type="button"
                    className="hk-btn-secondary text-xs"
                    onClick={() => setSelectedContactIds(contacts.map((c) => c.id))}
                  >
                    Select All
                  </button>
                  <button
                    type="button"
                    className="hk-btn-secondary text-xs"
                    onClick={() => setSelectedContactIds([])}
                  >
                    Clear
                  </button>
                </div>
                <div className="max-h-52 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-700 divide-y divide-slate-100 dark:divide-slate-800">
                  {contacts
                    .filter(
                      (c) =>
                        !contactSearch.trim() ||
                        (c.name || '').toLowerCase().includes(contactSearch.toLowerCase()) ||
                        c.phone.includes(contactSearch),
                    )
                    .map((c) => {
                      const checked = selectedContactIds.includes(c.id);
                      return (
                        <label
                          key={c.id}
                          className="flex items-center gap-3 px-3 py-2 text-sm cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-900"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setSelectedContactIds((prev) =>
                                checked ? prev.filter((id) => id !== c.id) : [...prev, c.id],
                              )
                            }
                          />
                          <span className="font-medium">{c.name || 'Unnamed'}</span>
                          <span className="text-xs text-slate-500">{c.phone}</span>
                        </label>
                      );
                    })}
                  {contacts.length === 0 && (
                    <div className="p-4 text-xs text-slate-500 text-center">No opted-in contacts found.</div>
                  )}
                </div>
              </div>
            )}

            {audienceMode === 'numbers' && (
              <div className="space-y-2">
                <label className="hk-label">Enter Multiple Phone Numbers (one per line or comma-separated)</label>
                <textarea
                  className="hk-input min-h-[110px]"
                  placeholder={"9876543210\n+916355809873, 9988776655"}
                  value={manualNumbersText}
                  onChange={(e) => setManualNumbersText(e.target.value)}
                />
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-slate-500">
                    Selected for campaign: <strong>{selectedContactIds.length}</strong> contact(s)
                  </span>
                  <button
                    type="button"
                    disabled={addingNumbers || !manualNumbersText.trim()}
                    className="hk-btn-primary text-xs"
                    onClick={async () => {
                      const rawList = manualNumbersText
                        .split(/[\n,;]+/)
                        .map((s) => s.trim())
                        .filter(Boolean);
                      if (!rawList.length) return;
                      setAddingNumbers(true);
                      const addedIds: number[] = [];
                      for (const num of rawList) {
                        try {
                          const res = await api.post<Contact>(`/contacts?demo=${demoMode}`, {
                            phone: num,
                            country_code: '+91',
                            consent_status: 'opted_in',
                            consent_source: 'manual_campaign_entry',
                          });
                          addedIds.push(res.id);
                        } catch {
                          // ignore duplicate/invalid individual entry
                        }
                      }
                      await loadData();
                      setSelectedContactIds((prev) => Array.from(new Set([...prev, ...addedIds])));
                      setManualNumbersText('');
                      setAddingNumbers(false);
                      notify(`Added ${addedIds.length} number(s) to campaign.`, 'success');
                    }}
                  >
                    {addingNumbers ? 'Adding...' : 'Add Numbers to Campaign'}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {step === 3 && (
          <div className="space-y-4">
            <div>
              <label className="hk-label">Load Saved Template (optional)</label>
              <select
                className="hk-input"
                value={form.template_id}
                onChange={(e) => {
                  const id = e.target.value;
                  const tpl = templates.find((t) => String(t.id) === id);
                  if (tpl) {
                    setForm({
                      ...form,
                      template_id: id,
                      message_body: tpl.body,
                      include_opt_out: tpl.include_opt_out,
                      opt_out_text: tpl.opt_out_text,
                    });
                  } else {
                    setForm({ ...form, template_id: '' });
                  }
                }}
              >
                <option value="">Custom message</option>
                {templates.map((t) => (
                  <option key={t.id} value={String(t.id)}>
                    {t.name} ({t.category})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                <label className="hk-label mb-0">Message Editor *</label>
                <div className="flex flex-wrap gap-1">
                  {VARIABLES.map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => setForm({ ...form, message_body: `${form.message_body} ${v}` })}
                      className="text-[11px] px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 hover:bg-[#128C7E]/15 font-mono"
                    >
                      {v}
                    </button>
                  ))}
                  {EMOJIS.map((em) => (
                    <button
                      key={em}
                      type="button"
                      onClick={() => setForm({ ...form, message_body: `${form.message_body}${em}` })}
                      className="text-xs px-1.5 py-0.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      {em}
                    </button>
                  ))}
                </div>
              </div>
              <textarea
                rows={4}
                className="hk-input"
                value={form.message_body}
                onChange={(e) => setForm({ ...form, message_body: e.target.value })}
              />
              <div className="text-[11px] text-slate-400 mt-1 text-right">
                {form.message_body.length} characters
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
              <input
                type="checkbox"
                checked={form.include_opt_out}
                onChange={(e) => setForm({ ...form, include_opt_out: e.target.checked })}
              />
              Include opt-out instruction (recommended for promotional updates)
            </label>

            <div>
              <label className="hk-label">Optional Media Note (Prepared for manual attachment)</label>
              <input
                className="hk-input"
                placeholder="e.g. brochure_2026.pdf (attached manually in WhatsApp Web — never auto-marked sent)"
                value={form.media_filename}
                onChange={(e) => setForm({ ...form, media_filename: e.target.value })}
              />
            </div>

            <div className="rounded-xl bg-[#e7f8ee] dark:bg-[#0f2c27] p-3.5 border border-[#25D366]/30">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-[#075E54] dark:text-[#25D366] mb-1">
                Live Personalized Preview (Aarav Sharma)
              </div>
              <p className="text-sm whitespace-pre-wrap">{renderedPreview}</p>
            </div>
          </div>
        )}

        {step === 4 && (
          <div className="space-y-4">
            <div>
              <label className="hk-label">Daily Contact Limit</label>
              <div className="flex flex-wrap gap-2 mb-3">
                {PRESET_LIMITS.map((lim) => (
                  <button
                    key={lim}
                    type="button"
                    onClick={() => setForm({ ...form, daily_limit: lim })}
                    className={`px-4 py-2 rounded-xl text-sm font-medium border transition ${
                      form.daily_limit === lim
                        ? 'bg-[#075E54] text-white border-[#075E54]'
                        : 'border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    {lim} / day
                  </button>
                ))}
              </div>
              <input
                type="number"
                min={1}
                max={5000}
                className="hk-input max-w-[200px]"
                value={form.daily_limit}
                onChange={(e) => setForm({ ...form, daily_limit: Math.max(1, Number(e.target.value) || 1) })}
              />
              <p className="text-xs text-slate-500 mt-1.5">
                Internal workload control only — not a guarantee against WhatsApp restrictions.
              </p>
            </div>

            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={form.skip_weekends}
                onChange={(e) => setForm({ ...form, skip_weekends: e.target.checked })}
              />
              Skip weekends (Saturday & Sunday) when assigning planned execution dates
            </label>

            {batchPreview && batchPreview.total_batches > 0 && (
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden">
                <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-900 text-xs font-semibold flex justify-between">
                  <span>Auto-Generated Schedule: {batchPreview.total_batches} Batches</span>
                  <span>Est. Completion: {batchPreview.estimated_completion_date}</span>
                </div>
                <div className="max-h-48 overflow-y-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50/50 dark:bg-slate-900/40 text-slate-500">
                      <tr>
                        <th className="px-3 py-1.5">Batch</th>
                        <th className="px-3 py-1.5">Planned Date</th>
                        <th className="px-3 py-1.5">Contact Range</th>
                        <th className="px-3 py-1.5 text-right">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {batchPreview.batches.map((b) => (
                        <tr key={b.day_number}>
                          <td className="px-3 py-1.5 font-medium">Day {b.day_number}</td>
                          <td className="px-3 py-1.5">{b.planned_date}</td>
                          <td className="px-3 py-1.5">
                            {b.contact_range_start}–{b.contact_range_end}
                          </td>
                          <td className="px-3 py-1.5 text-right font-semibold">{b.total}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}

        {step === 5 && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-sm">
              <div className="rounded-xl bg-slate-50 dark:bg-slate-900 p-3">
                <div className="text-[11px] text-slate-500">Campaign Name</div>
                <div className="font-semibold truncate">{form.name || '—'}</div>
              </div>
              <div className="rounded-xl bg-slate-50 dark:bg-slate-900 p-3">
                <div className="text-[11px] text-slate-500">Eligible Contacts</div>
                <div className="font-semibold">{eligibleCount}</div>
              </div>
              <div className="rounded-xl bg-slate-50 dark:bg-slate-900 p-3">
                <div className="text-[11px] text-slate-500">Excluded Contacts</div>
                <div className="font-semibold text-amber-600">
                  {audienceMode === 'group' && selectedGroup
                    ? selectedGroup.total_members - selectedGroup.eligible_members
                    : 0}
                </div>
              </div>
              <div className="rounded-xl bg-slate-50 dark:bg-slate-900 p-3">
                <div className="text-[11px] text-slate-500">Daily Limit</div>
                <div className="font-semibold">{form.daily_limit} / day</div>
              </div>
              <div className="rounded-xl bg-slate-50 dark:bg-slate-900 p-3">
                <div className="text-[11px] text-slate-500">Total Batches</div>
                <div className="font-semibold text-[#075E54] dark:text-[#25D366]">
                  {batchPreview?.total_batches ?? 0}
                </div>
              </div>
              <div className="rounded-xl bg-slate-50 dark:bg-slate-900 p-3">
                <div className="text-[11px] text-slate-500">Est. Completion</div>
                <div className="font-semibold">{batchPreview?.estimated_completion_date ?? form.start_date}</div>
              </div>
            </div>
            <div className="rounded-xl bg-slate-50 dark:bg-slate-900 p-4 border border-slate-200 dark:border-slate-700">
              <div className="text-[11px] font-semibold uppercase text-slate-500 mb-1">
                Locked Message Snapshot Preview
              </div>
              <p className="text-sm whitespace-pre-wrap">{renderedPreview}</p>
            </div>
          </div>
        )}

        <div className="flex justify-between mt-6 pt-4 border-t border-slate-100 dark:border-slate-800">
          <button
            type="button"
            disabled={step === 1}
            onClick={() => setStep((s) => s - 1)}
            className="hk-btn-secondary"
          >
            Back
          </button>
          {step < 5 ? (
            <button
              type="button"
              onClick={() => {
                if (step === 1 && !form.name.trim()) {
                  notify('Campaign name is required.', 'warning');
                  return;
                }
                if (step === 2 && audienceMode === 'group' && !form.group_id) {
                  notify('Please select a contact group.', 'warning');
                  return;
                }
                if (step === 2 && audienceMode !== 'group' && selectedContactIds.length === 0) {
                  notify('Please select or add at least one contact.', 'warning');
                  return;
                }
                setStep((s) => s + 1);
              }}
              className="hk-btn-primary"
            >
              Next Step
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => handleCreate(false)} className="hk-btn-secondary">
                Create Only
              </button>
              <button type="button" onClick={() => handleCreate(true)} className="hk-btn-primary">
                <Play className="w-4 h-4" />
                Create & Launch Now
              </button>
            </div>
          )}
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={async () => {
          if (!deleteTarget) return;
          try {
            await api.del(`/campaigns/${deleteTarget.id}`);
            notify('Campaign deleted.', 'success');
            setDeleteTarget(null);
            loadData();
          } catch (err: any) {
            notify(err.message || 'Delete failed', 'error');
          }
        }}
        title="Delete Campaign"
        description={`Delete '${deleteTarget?.name}' and all its generated batches and reports?`}
        confirmLabel="Delete"
        danger
      />
    </div>
  );
};
