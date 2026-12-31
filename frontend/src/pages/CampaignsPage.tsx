import { useLive } from "../services/live";
import { cleanQuery, matches } from "../services/search";
import { templateText } from "../services/templates";
import React, { useCallback, useEffect, useState } from "react";
import { Select } from "../components/ui/Select";
import { DatePicker } from "../components/ui/DatePicker";
import {
  Archive,
  CalendarClock,
  Copy,
  Filter,
  Megaphone,
  Pause,
  Play,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import { api } from "../services/api";
import {
  Campaign,
  Contact,
  ContactGroup,
  MessageTemplate,
  PageId,
} from "../types";
import { StatusBadge } from "../components/ui/StatusBadge";
import { ConfirmDialog, Modal } from "../components/ui/Modal";
import { EmptyState } from "../components/ui/EmptyState";
import { useToast } from "../components/ui/Toast";

interface CampaignsPageProps {
  features: string[];

  onNavigate: (page: PageId, opts?: { campaignId?: number }) => void;
}

const PRESET_LIMITS = [20, 40, 50, 100];
const VARIABLES = ["{{name}}", "{{phone}}", "{{company}}", "{{city}}"];
const EMOJIS = ["👋", "😊", "✅", "📅", "🎉", "🙏", "📌", "📞"];

export const CampaignsPage: React.FC<CampaignsPageProps> = ({
  onNavigate,
  features,
}) => {
  const { notify } = useToast();
  const [q, query] = useState(""),
    [statusFilter, setStatusFilter] = useState(""),
    [issues, setIssues] = useState<{ phone: string; reason: string }[]>([]),
    [planError, planNotice] = useState(""),
    [limit, setLimit] = useState(5000),
    [today, setToday] = useState("");
  useEffect(() => {
    function find() {
      const value = sessionStorage.getItem("find-campaigns");
      if (value) {
        query(value);
        sessionStorage.removeItem("find-campaigns");
      }
    }
    find();
    window.addEventListener("find-campaigns", find);
    return () => window.removeEventListener("find-campaigns", find);
  }, []);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [groups, setGroups] = useState<ContactGroup[]>([]);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [templates, setTemplates] = useState<MessageTemplate[]>([]);
  const [audienceMode, setAudienceMode] = useState<
    "group" | "contacts" | "numbers"
  >("group");
  const [selectedContactIds, setSelectedContactIds] = useState<number[]>([]);
  const [contactSearch, setContactSearch] = useState("");
  const [manualNumbersText, setManualNumbersText] = useState("");
  const [source, setSource] = useState("");
  const [addingNumbers, setAddingNumbers] = useState(false);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [step, setStep] = useState(1);
  const [deleteTarget, setDeleteTarget] = useState<Campaign | null>(null);
  const [batchPreview, setBatchPreview] = useState<{
    total_batches: number;
    calendar_days: number;
    estimated_completion_date: string;
    batches: any[];
  } | null>(null);

  const [form, setForm] = useState({
    name: "",
    client_name: "",
    description: "",
    campaign_type: "Customer Follow-up",
    start_date: new Date().toISOString().slice(0, 10),
    group_id: "",
    template_id: "",
    message_body: "",
    include_opt_out: true,
    opt_out_text: "Reply STOP to opt out of future messages.",

    daily_limit: 70,
    skip_weekends: false,
  });

  const loadData = useCallback(async () => {
    try {
      const [c, g, t, ct] = await Promise.all([
        api.get<Campaign[]>(`/campaigns`),
        features.includes("contacts") ? api.get<ContactGroup[]>(`/groups`) : [],
        features.includes("templates")
          ? api.get<MessageTemplate[]>(`/templates`)
          : [],
        features.includes("contacts")
          ? api.get<Contact[]>("/contacts/audience")
          : [],
      ]);
      setCampaigns(c);
      setGroups(g);
      setTemplates(t.filter((item) => item.status === "Ready"));
      setContacts(ct);
    } catch (err: any) {
      notify(err.message || "Failed to load campaigns", "error");
    }
  }, [notify]);

  useEffect(() => {
    loadData();
    api
      .get<{
        default_daily_limit: number;
        timezone: string;
        overall_daily_limit: number;
      }>("/settings")
      .then((x) => {
        setLimit(Math.min(x.overall_daily_limit, 5000));
        setToday(
          new Intl.DateTimeFormat("sv-SE", { timeZone: x.timezone }).format(
            new Date(),
          ),
        );
        setForm((prev) => ({
          ...prev,
          daily_limit: x.default_daily_limit,
          start_date: new Intl.DateTimeFormat("sv-SE", {
            timeZone: x.timezone,
          }).format(new Date()),
        }));
      })
      .catch(() => {});
  }, [loadData]);

  useLive(() => {
    void loadData();
  });
  const selectedGroup = groups.find((g) => String(g.id) === form.group_id);
  const eligibleCount =
    audienceMode === "group"
      ? (selectedGroup?.eligible_members ?? 0)
      : selectedContactIds.length;

  useEffect(() => {
    setBatchPreview(null);
    planNotice("");
    if (!wizardOpen || !eligibleCount) return;
    if (!form.start_date || form.start_date < today) {
      planNotice("Choose today or a future date.");
      return;
    }
    if (
      !Number.isInteger(form.daily_limit) ||
      form.daily_limit < 1 ||
      form.daily_limit > limit
    ) {
      planNotice("Use a whole number between 1 and " + limit + ".");
      return;
    }
    let active = true;
    const timer = setTimeout(
      () =>
        api
          .post<any>("/campaigns/preview-batches", {
            eligible_count: eligibleCount,
            daily_limit: form.daily_limit,
            start_date: form.start_date,
            skip_weekends: form.skip_weekends,
          })
          .then((x) => {
            if (active) setBatchPreview(x);
          })
          .catch((e) => {
            if (active) planNotice(e.message);
          }),
      125,
    );
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [
    wizardOpen,
    limit,
    today,
    eligibleCount,
    form.daily_limit,
    form.start_date,
    form.skip_weekends,
  ]);

  const chosenIds = new Set(selectedContactIds);
  const visibleContacts = contacts.filter((c) =>
    matches(contactSearch, c.name, c.phone, c.company, c.email),
  );
  const campaignStatuses = ["active", "draft", "paused", "completed"];
  const visibleCampaigns = campaigns.filter(
    (c) =>
      (!statusFilter || c.status === statusFilter) &&
      matches(q, c.name, c.client_name, c.campaign_type, c.status),
  );
  const recipient = contacts.find((c) =>
    audienceMode === "group"
      ? c.group_ids?.includes(Number(form.group_id))
      : chosenIds.has(c.id),
  );
  const renderedPreview = form.message_body
    .replace(
      /\{\{\s*(name|phone|company|city)\s*\}\}/gi,
      (token, key: string) =>
        recipient
          ? String(
              recipient[key.toLowerCase() as keyof Contact] ||
                (key.toLowerCase() === "name" ? "Customer" : ""),
            )
          : token,
    )
    .concat(
      form.include_opt_out && form.opt_out_text
        ? `\n\n${form.opt_out_text}`
        : "",
    );

  const handleLaunchCampaign = (campaign: Campaign) =>
    onNavigate("batches", { campaignId: campaign.id });
  const [creating, setCreating] = useState(false);
  const handleCreate = async (launchImmediately = false) => {
    if (creating) return;
    setCreating(true);
    try {
      const payload = {
        expected_count: eligibleCount,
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

        group_id:
          audienceMode === "group" && form.group_id
            ? Number(form.group_id)
            : null,
        contact_ids: audienceMode !== "group" ? selectedContactIds : null,
      };
      const created = await api.post<Campaign>(`/campaigns`, payload);
      notify(
        `Created '${created.name}' with ${created.total_batches} automatic day-wise batches!`,
        "success",
      );
      setWizardOpen(false);
      setSelectedContactIds([]);
      setManualNumbersText("");
      setSource("");
      setIssues([]);
      setContactSearch("");
      query("");
      setForm((f) => ({
        ...f,
        name: "",
        description: "",
        client_name: "",
        group_id: "",
        template_id: "",
        message_body: "",
      }));
      setStep(1);
      if (launchImmediately) {
        void handleLaunchCampaign(created);
      }
      loadData();
    } catch (err: any) {
      notify(err.message || "Failed to create campaign", "error");
    } finally {
      setCreating(false);
    }
  };

  const runAction = async (path: string, msg: string) => {
    try {
      await api.post(path);
      notify(msg, "success");
      loadData();
    } catch (err: any) {
      notify(err.message || "Action failed", "error");
    }
  };

  return (
    <div className="space-y-6">
      <div className="heading">
        <div>
          <h1>Campaigns</h1>
          <p>
            Choose an audience, personalize a message and plan daily batches.
          </p>
        </div>
        <button
          type="button"
          disabled={!features.includes("contacts")}
          onClick={() => {
            setStep(1);
            setWizardOpen(true);
            setForm((prev) => ({
              ...prev,
              group_id:
                prev.group_id || (groups[0] ? String(groups[0].id) : ""),
            }));
          }}
          className="hk-btn-primary"
        >
          <Plus className="w-4 h-4" />
          New Campaign Wizard
        </button>
      </div>

      <div className="hk-card p-4">
        <div className="row flex-wrap">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="absolute top-3 left-3 muted" size={15} />
            <input
              type="search"
              placeholder="Search campaigns by name, client, type or status…"
              value={q}
              onChange={(e) => query(cleanQuery(e.target.value))}
              className="hk-input pl-9"
            />
          </div>
          <div className="row muted">
            <Filter size={16} />
            <Select
              className="w-auto min-w-[150px]"
              value={statusFilter}
              onChange={setStatusFilter}
              options={[
                { value: "", label: "All statuses" },
                ...campaignStatuses.map((s) => ({
                  value: s,
                  label: s.charAt(0).toUpperCase() + s.slice(1),
                })),
              ]}
            />
          </div>
        </div>
        <div className="row quick flex-wrap">
          <button
            type="button"
            className={"pill " + (!statusFilter ? "active" : "")}
            onClick={() => {
              setStatusFilter("");
              query("");
            }}
          >
            All ({campaigns.length})
          </button>
          {campaignStatuses.map((s) => (
            <button
              type="button"
              key={s}
              className={"pill " + (statusFilter === s ? "active" : "")}
              onClick={() => setStatusFilter(statusFilter === s ? "" : s)}
            >
              {s.charAt(0).toUpperCase() + s.slice(1)}{" "}
              <b>{campaigns.filter((c) => c.status === s).length}</b>
            </button>
          ))}
          <small className="muted ml-auto">
            {visibleCampaigns.length} of {campaigns.length} campaigns
          </small>
        </div>
      </div>
      {!features.includes("contacts") && (
        <p className="muted">Contact access is required to create campaigns.</p>
      )}
      {campaigns.length > 0 && !visibleCampaigns.length && (
        <p>No matching campaigns.</p>
      )}
      {campaigns.length === 0 ? (
        <div className="hk-card">
          <EmptyState
            icon={Megaphone}
            title="No campaigns created yet"
            description="Use the 5-step Campaign Wizard to select opted-in contacts, pick a message template, and auto-generate day-wise batches."
            action={
              <button
                type="button"
                disabled={!features.includes("contacts")}
                onClick={() => setWizardOpen(true)}
                className="hk-btn-primary"
              >
                Create First Campaign
              </button>
            }
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 max-h-[calc(100vh-340px)] overflow-y-auto pr-1">
          {visibleCampaigns.map((c) => (
            <div
              key={c.id}
              className="hk-card p-5 flex flex-col justify-between gap-4"
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="font-semibold text-base truncate">
                        {c.name}
                      </h3>
                      <StatusBadge status={c.status} />
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {c.client_name ? `${c.client_name} • ` : ""}
                      {c.campaign_type} • Starts {c.start_date} • Est. End{" "}
                      {c.estimated_completion_date}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-4 gap-2 mt-4">
                  <div className="rounded-xl bg-slate-50 dark:bg-slate-900 p-2.5">
                    <div className="text-[11px] text-slate-500">Eligible</div>
                    <div className="font-bold text-sm">
                      {c.eligible_contacts}
                    </div>
                  </div>
                  <div className="rounded-xl bg-slate-50 dark:bg-slate-900 p-2.5">
                    <div className="text-[11px] text-slate-500">
                      Daily Limit
                    </div>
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
                    <div className="font-bold text-sm text-[#25D366]">
                      {c.confirmed_sent}
                    </div>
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
                  disabled={!features.includes("batches")}
                  onClick={() => onNavigate("batches", { campaignId: c.id })}
                  className="hk-btn-primary py-1.5 px-3 text-xs"
                >
                  <CalendarClock className="w-3.5 h-3.5" />
                  View Batches ({c.total_batches})
                </button>
                <div className="flex items-center gap-1">
                  {c.status === "active" ? (
                    <button
                      type="button"
                      onClick={() =>
                        runAction(
                          `/campaigns/${c.id}/pause`,
                          "Campaign paused.",
                        )
                      }
                      className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
                      title="Pause"
                    >
                      <Pause className="w-4 h-4" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() =>
                        runAction(
                          `/campaigns/${c.id}/resume`,
                          "Campaign resumed.",
                        )
                      }
                      className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-emerald-600"
                      title="Resume"
                    >
                      <Play className="w-4 h-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      runAction(
                        `/campaigns/${c.id}/duplicate`,
                        "Campaign duplicated.",
                      )
                    }
                    className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
                    title="Duplicate"
                  >
                    <Copy className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      runAction(
                        `/campaigns/${c.id}/archive`,
                        "Campaign archived.",
                      )
                    }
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
        subtitle={
          [
            "Campaign Details",
            "Select Contacts",
            "Create Message",
            "Configure Daily Limit",
            "Review & Confirm",
          ][step - 1]
        }
        maxWidth="max-w-3xl"
      >
        {/* Stepper */}
        <div className="grid grid-cols-5 gap-1.5 mb-6">
          {["Details", "Contacts", "Message", "Daily Limit", "Review"].map(
            (label, idx) => (
              <button
                key={label}
                type="button"
                disabled={idx + 1 > step}
                onClick={() => setStep(idx + 1)}
                className={`h-2 rounded-full transition ${
                  idx + 1 <= step
                    ? "bg-[#075E54] dark:bg-[#25D366]"
                    : "bg-slate-200 dark:bg-slate-700"
                }`}
                title={label}
              />
            ),
          )}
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
                  onChange={(e) =>
                    setForm({ ...form, client_name: e.target.value })
                  }
                  placeholder="Optional client name"
                />
              </div>
              <div>
                <label className="hk-label">Campaign Type</label>
                <Select
                  value={form.campaign_type}
                  onChange={(val) => setForm({ ...form, campaign_type: val })}
                  options={[
                    "Customer Follow-up",
                    "Service Update",
                    "Appointment Reminder",
                    "Order Update",
                    "Product Launch",
                    "Welcome",
                    "Promotional",
                  ].map((t) => ({ value: t, label: t }))}
                />
              </div>
            </div>
            <div>
              <label className="hk-label">Start Date</label>
              <DatePicker
                min={today}
                value={form.start_date}
                onChange={(val) => setForm({ ...form, start_date: val })}
              />
            </div>
            <div>
              <label className="hk-label">Description</label>
              <textarea
                rows={2}
                className="hk-input"
                value={form.description}
                onChange={(e) =>
                  setForm({ ...form, description: e.target.value })
                }
              />
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              {(
                [
                  { id: "group", label: "Contact Group" },
                  {
                    id: "contacts",
                    label: `Select Contacts (${selectedContactIds.length})`,
                  },
                  { id: "numbers", label: "Enter Numbers" },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setAudienceMode(m.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition ${
                    audienceMode === m.id
                      ? "bg-[#075E54] text-white border-[#075E54]"
                      : "bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700"
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            {audienceMode === "group" && (
              <>
                <div>
                  <label className="hk-label">Select Contact Group *</label>
                  <Select
                    value={form.group_id}
                    onChange={(val) => setForm({ ...form, group_id: val })}
                    options={[
                      { value: "", label: "— Choose a contact group —" },
                      ...groups.map((g) => ({
                        value: String(g.id),
                        label: `${g.name} (${g.eligible_members} eligible / ${g.total_members} total)`,
                      })),
                    ]}
                  />
                </div>
                {selectedGroup ? (
                  <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 p-4 text-sm">
                    <div className="font-semibold text-emerald-800 dark:text-emerald-300">
                      {selectedGroup.eligible_members.toLocaleString()} Eligible
                      Opted-In Contacts Selected
                    </div>
                    <div className="text-xs text-emerald-700/80 dark:text-emerald-400 mt-1">
                      {selectedGroup.total_members -
                        selectedGroup.eligible_members}{" "}
                      contact(s) without documented opt-in consent will be
                      excluded automatically.
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">
                    Tip: You can also switch to "Select Contacts" or "Enter
                    Numbers" above.
                  </p>
                )}
              </>
            )}

            {audienceMode === "contacts" && (
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <input
                    className="hk-input flex-1"
                    placeholder="Search opted-in contacts by name or phone..."
                    value={contactSearch}
                    onChange={(e) =>
                      setContactSearch(cleanQuery(e.target.value))
                    }
                  />
                  <button
                    type="button"
                    className="hk-btn-secondary text-xs"
                    onClick={() =>
                      setSelectedContactIds((prev) =>
                        Array.from(
                          new Set([
                            ...prev,
                            ...visibleContacts.map((c) => c.id),
                          ]),
                        ),
                      )
                    }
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
                  {visibleContacts.map((c) => {
                    const checked = chosenIds.has(c.id);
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
                              checked
                                ? prev.filter((id) => id !== c.id)
                                : [...prev, c.id],
                            )
                          }
                        />
                        <span className="font-medium">
                          {c.name || "Unnamed"}
                        </span>
                        <span className="text-xs text-slate-500">
                          {c.phone}
                        </span>
                      </label>
                    );
                  })}
                  {visibleContacts.length === 0 && (
                    <div className="p-4 text-xs text-slate-500 text-center">
                      No opted-in contacts found.
                    </div>
                  )}
                </div>
              </div>
            )}

            {audienceMode === "numbers" && (
              <div className="space-y-2">
                <label className="hk-label">
                  Documented opt-in source for these numbers
                </label>
                <input
                  className="hk-input"
                  placeholder="e.g. Event signup form"
                  value={source}
                  onChange={(e) => setSource(e.target.value)}
                />
                <label className="hk-label">
                  Mobile numbers · Separate with commas, semicolons, tabs or new
                  lines
                </label>
                <textarea
                  className="hk-input min-h-[110px]"
                  placeholder="Paste phone numbers here"
                  maxLength={250000}
                  value={manualNumbersText}
                  onChange={(e) => setManualNumbersText(e.target.value)}
                />
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-slate-500">
                    Selected for campaign:{" "}
                    <strong>{selectedContactIds.length}</strong> contact(s)
                  </span>
                  <button
                    type="button"
                    disabled={
                      addingNumbers ||
                      !source.trim() ||
                      !manualNumbersText.trim()
                    }
                    className="hk-btn-primary text-xs"
                    onClick={async () => {
                      setAddingNumbers(true);
                      try {
                        const r = await api.post<{
                          ids: number[];
                          issues: { phone: string; reason: string }[];
                          added: number;
                          duplicates: number;
                        }>("/contacts/numbers", {
                          text: manualNumbersText,
                          source,
                        });
                        setSelectedContactIds((prev) => [
                          ...new Set([...prev, ...r.ids]),
                        ]);
                        setIssues(r.issues);
                        setManualNumbersText("");
                        notify(
                          r.ids.length +
                            " eligible · " +
                            r.added +
                            " new · " +
                            r.duplicates +
                            " existing or repeated · " +
                            r.issues.length +
                            " excluded",
                          r.issues.length ? "warning" : "success",
                        );
                        await loadData();
                      } catch (e: any) {
                        notify(e.message, "error");
                      } finally {
                        setAddingNumbers(false);
                      }
                    }}
                  >
                    {addingNumbers ? "Adding..." : "Add Numbers to Campaign"}
                  </button>
                </div>
                {!!issues.length && (
                  <details open className="text-xs max-h-32 overflow-auto">
                    <summary>
                      {issues.length} excluded · Correct and add separately
                    </summary>
                    {issues.map((x, i) => (
                      <p key={i}>
                        {x.phone} · {x.reason}
                      </p>
                    ))}
                  </details>
                )}
                <div className="flex flex-wrap gap-1 max-h-32 overflow-auto">
                  {contacts
                    .filter((c) => chosenIds.has(c.id))
                    .map((c) => (
                      <button
                        key={c.id}
                        className="pill green"
                        title="Remove number"
                        onClick={() =>
                          setSelectedContactIds((v) =>
                            v.filter((x) => x !== c.id),
                          )
                        }
                      >
                        {c.phone} ×
                      </button>
                    ))}
                </div>
              </div>
            )}
          </div>
        )}

        {step === 3 && (
          <div className="space-y-4">
            <div>
              <label className="hk-label">Load Saved Template (optional)</label>
              <Select
                value={form.template_id}
                onChange={(id) => {
                  const tpl = templates.find((t) => String(t.id) === id);
                  if (tpl) {
                    setForm({
                      ...form,
                      template_id: id,
                      message_body: templateText(tpl),
                      include_opt_out: tpl.include_opt_out,
                      opt_out_text: tpl.opt_out_text,
                    });
                  } else {
                    setForm({ ...form, template_id: "" });
                  }
                }}
                options={[
                  { value: "", label: "Custom message" },
                  ...templates.map((t) => ({
                    value: String(t.id),
                    label: `${t.name} (${t.category})`,
                  })),
                ]}
              />
            </div>

            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                <label className="hk-label mb-0">Message Editor *</label>
                <div className="flex flex-wrap gap-1">
                  {VARIABLES.map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() =>
                        setForm({
                          ...form,
                          message_body: `${form.message_body} ${v}`,
                        })
                      }
                      className="text-[11px] px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 hover:bg-[#128C7E]/15 font-mono"
                    >
                      {v}
                    </button>
                  ))}
                  {EMOJIS.map((em) => (
                    <button
                      key={em}
                      type="button"
                      onClick={() =>
                        setForm({
                          ...form,
                          message_body: `${form.message_body}${em}`,
                        })
                      }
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
                onChange={(e) =>
                  setForm({ ...form, message_body: e.target.value })
                }
              />
              <div className="text-[11px] text-slate-400 mt-1 text-right">
                {form.message_body.length} characters
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
              <input
                type="checkbox"
                checked={form.include_opt_out}
                onChange={(e) =>
                  setForm({ ...form, include_opt_out: e.target.checked })
                }
              />
              Include opt-out instruction (recommended for promotional updates)
            </label>

            <div className="rounded-xl bg-[#e7f8ee] dark:bg-[#0f2c27] p-3.5 border border-[#25D366]/30">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-[#075E54] dark:text-[#25D366] mb-1">
                Live preview{" "}
                {recipient ? "· " + (recipient.name || recipient.phone) : ""}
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
                    disabled={lim > limit}
                    type="button"
                    onClick={() => setForm({ ...form, daily_limit: lim })}
                    className={`px-4 py-2 rounded-xl text-sm font-medium border transition ${
                      form.daily_limit === lim
                        ? "bg-[#075E54] text-white border-[#075E54]"
                        : "border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
                    }`}
                  >
                    {lim} / day
                  </button>
                ))}
              </div>
              <input
                type="number"
                min={1}
                max={limit}
                className="hk-input max-w-[200px]"
                value={form.daily_limit || ""}
                onChange={(e) =>
                  setForm({
                    ...form,
                    daily_limit: Number(e.target.value),
                  })
                }
              />
              <p className="text-xs text-slate-500 mt-1.5">
                Custom daily size · 1–{limit}. Each batch starts manually. Other
                campaigns share the workspace daily limit.
              </p>
            </div>

            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={form.skip_weekends}
                onChange={(e) =>
                  setForm({ ...form, skip_weekends: e.target.checked })
                }
              />
              Skip weekends (Saturday & Sunday) when assigning planned execution
              dates
            </label>

            {planError && (
              <p role="alert" className="text-red-500">
                {planError}
              </p>
            )}
            {batchPreview && (
              <div className="planCard">
                {eligibleCount} recipients · {batchPreview.total_batches}{" "}
                sending days over {batchPreview.calendar_days} calendar days ·
                Last batch of{" "}
                {batchPreview.batches[batchPreview.batches.length - 1]?.total}
              </div>
            )}
            {batchPreview && batchPreview.total_batches > 0 && (
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden">
                <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-900 text-xs font-semibold flex justify-between">
                  <span>
                    Auto-Generated Schedule: {batchPreview.total_batches}{" "}
                    Batches
                  </span>
                  <span>
                    Est. Completion: {batchPreview.estimated_completion_date}
                  </span>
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
                          <td className="px-3 py-1.5 font-medium">
                            Day {b.day_number}
                          </td>
                          <td className="px-3 py-1.5">{b.planned_date}</td>
                          <td className="px-3 py-1.5">
                            {b.contact_range_start}–{b.contact_range_end}
                          </td>
                          <td className="px-3 py-1.5 text-right font-semibold">
                            {b.total}
                          </td>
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
                <div className="font-semibold truncate">{form.name || "—"}</div>
              </div>
              <div className="rounded-xl bg-slate-50 dark:bg-slate-900 p-3">
                <div className="text-[11px] text-slate-500">
                  Eligible Contacts
                </div>
                <div className="font-semibold">{eligibleCount}</div>
              </div>
              <div className="rounded-xl bg-slate-50 dark:bg-slate-900 p-3">
                <div className="text-[11px] text-slate-500">
                  Excluded Contacts
                </div>
                <div className="font-semibold text-amber-600">
                  {audienceMode === "group" && selectedGroup
                    ? selectedGroup.total_members -
                      selectedGroup.eligible_members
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
                <div className="text-[11px] text-slate-500">
                  Est. Completion
                </div>
                <div className="font-semibold">
                  {batchPreview?.estimated_completion_date ?? form.start_date}
                </div>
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

        <div className="flex flex-wrap gap-2 justify-between mt-6 pt-4 border-t border-slate-100 dark:border-slate-800">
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
                if (step === 1 && (!form.start_date || form.start_date < today))
                  return notify("Choose today or a future date.", "warning");
                if (
                  step === 2 &&
                  audienceMode === "numbers" &&
                  (addingNumbers || manualNumbersText.trim())
                )
                  return notify(
                    "Add the entered numbers or clear the input before continuing.",
                    "warning",
                  );
                if (step === 4 && !batchPreview)
                  return notify(
                    planError || "Wait for the schedule.",
                    "warning",
                  );
                if (step === 1 && !form.name.trim()) {
                  notify("Campaign name is required.", "warning");
                  return;
                }
                if (step === 2 && audienceMode === "group" && !form.group_id) {
                  notify("Please select a contact group.", "warning");
                  return;
                }
                if (
                  step === 2 &&
                  audienceMode !== "group" &&
                  selectedContactIds.length === 0
                ) {
                  notify(
                    "Please select or add at least one contact.",
                    "warning",
                  );
                  return;
                }
                if (step === 2 && !eligibleCount)
                  return notify(
                    "Select contacts with documented consent.",
                    "warning",
                  );
                if (step === 3 && !form.message_body.trim())
                  return notify("Enter a message.", "warning");
                setStep((s) => s + 1);
              }}
              className="hk-btn-primary"
            >
              Next Step
            </button>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={creating || !batchPreview}
                onClick={() => handleCreate(false)}
                className="hk-btn-secondary"
              >
                Create Only
              </button>
              <button
                type="button"
                disabled={
                  creating || !batchPreview || !features.includes("batches")
                }
                onClick={() => handleCreate(true)}
                className="hk-btn-primary"
              >
                <Play className="w-4 h-4" />
                Create & review batches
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
            notify("Campaign deleted.", "success");
            setDeleteTarget(null);
            loadData();
          } catch (err: any) {
            notify(err.message || "Delete failed", "error");
          }
        }}
        title="Delete Campaign"
        description={`Delete '${deleteTarget?.name}' from this workspace? The super admin retains audit history.`}
        confirmLabel="Delete"
        danger
      />
    </div>
  );
};
