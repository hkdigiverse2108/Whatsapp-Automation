import { useLive } from "../services/live";
import { cleanQuery, matches } from "../services/search";
import { templateText } from "../services/templates";
import React, { useCallback, useEffect, useState } from "react";
import { Select } from "../components/ui/Select";
import { DatePicker } from "../components/ui/DatePicker";
import {
  Archive,
  CalendarDays,
  CalendarClock,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  FileText,
  Filter,
  List,
  Megaphone,
  MessageSquare,
  Paperclip,
  Pause,
  Pencil,
  Play,
  Plus,
  Search,
  Send,
  Trash2,
  X,
} from "lucide-react";
import { api } from "../services/api";
import {
  BatchSummary,
  Campaign,
  Contact,
  ContactGroup,
  MessageTemplate,
  PageId,
} from "../types";
import { validatePhone } from "../services/validation";
import { StatusBadge } from "../components/ui/StatusBadge";
import { ConfirmDialog, Modal } from "../components/ui/Modal";
import { EmptyState } from "../components/ui/EmptyState";
import { useToast } from "../components/ui/Toast";

interface CampaignsPageProps {
  features: string[];

  onNavigate: (
    page: PageId,
    opts?: { campaignId?: number; batchId?: number },
  ) => void;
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
    [viewMode, setViewMode] = useState<"list" | "month" | "week" | "day">(
      "list",
    ),
    [calDate, setCalDate] = useState(() => new Date()),
    [expandedCalDays, setExpandedCalDays] = useState<Set<string>>(new Set()),
    [calBatches, setCalBatches] = useState<BatchSummary[]>([]),
    [testPhone, setTestPhone] = useState(""),
    [testSending, setTestSending] = useState(false),
    [mediaUploading, setMediaUploading] = useState(false),
    [tplPickerOpen, setTplPickerOpen] = useState(false),
    [tplTargetModal, setTplTargetModal] = useState<"create" | "edit">("create"),
    [tplTargetIdx, setTplTargetIdx] = useState(0),
    [activeMsgIdx, setActiveMsgIdx] = useState(0),
    [editMsgIdx, setEditMsgIdx] = useState(0),
    [tplSearch, setTplSearch] = useState(""),
    [issues, setIssues] = useState<{ phone: string; reason: string }[]>([]),
    [planError, planNotice] = useState(""),
    [limit, setLimit] = useState(5000),
    [maxMediaMb, setMaxMediaMb] = useState(20),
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
  const [editTarget, setEditTarget] = useState<Campaign | null>(null);
  const [editSaving, setEditSaving] = useState(false);
  const [editForm, setEditForm] = useState({
    name: "",
    client_name: "",
    campaign_type: "Customer Follow-up",
    description: "",
    message_body: "",
    include_opt_out: false,
    opt_out_text: "Reply STOP to opt out of future messages.",
    send_mode: "manual" as "manual" | "auto",
    media_id: null as number | null,
    media_filename: "",
    media_mime: "",
    extra_messages: [] as {
      text: string;
      media_id: number | null;
      media_filename: string;
      media_mime: string;
    }[],
  });

  const openEditCampaign = (c: any) => {
    const v = c.message_version || {};
    setEditForm({
      name: c.name || "",
      client_name: c.client_name || "",
      campaign_type: c.campaign_type || "Customer Follow-up",
      description: c.description || "",
      message_body: v.body || "",
      include_opt_out: Boolean(v.include_opt_out),
      opt_out_text:
        v.opt_out_text || "Reply STOP to opt out of future messages.",
      send_mode: c.send_mode === "auto" ? "auto" : "manual",
      media_id: v.media_id ?? null,
      media_filename: v.media_filename || "",
      media_mime: v.media_mime || "",
      extra_messages: Array.isArray(v.extra_messages) ? v.extra_messages : [],
    });
    setEditMsgIdx(0);
    setEditTarget(c);
  };

  const uploadMedia = async (
    file: File,
    onDone: (m: { id: number; filename: string; mime: string }) => void,
  ) => {
    setMediaUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await api.post<{ id: number; filename: string; mime: string }>(
        "/campaigns/media",
        fd,
      );
      onDone(res);
      notify(`Attached ${res.filename}`, "success");
    } catch (err: any) {
      notify(err.message || "Failed to upload media", "error");
    } finally {
      setMediaUploading(false);
    }
  };

  const sendTestMessage = async (
    body: string,
    mediaId: number | null,
    extraMessages: {
      text: string;
      media_id: number | null;
      media_filename: string;
      media_mime: string;
    }[] = [],
  ) => {
    const pRes = validatePhone(testPhone, "+91");
    if (!pRes.valid) {
      notify(pRes.error || "Enter a valid mobile number.", "error");
      return;
    }
    if (!body.trim() && !mediaId) {
      notify("Enter a message or attach media first.", "warning");
      return;
    }
    setTestSending(true);
    try {
      await api.post("/campaigns/test-send", {
        phone: pRes.value,
        message_body: body,
        media_id: mediaId,
        extra_messages: extraMessages,
      });
      notify(
        `Sent ${1 + extraMessages.filter((m) => m.text.trim() || m.media_id).length} test message(s) to ${pRes.value}.`,
        "success",
      );
    } catch (err: any) {
      notify(err.message || "Failed to send test message", "error");
    } finally {
      setTestSending(false);
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget || editSaving) return;
    if (!editForm.name.trim()) {
      notify("Campaign name is required.", "warning");
      return;
    }
    if (!editForm.message_body.trim()) {
      notify("Message body is required.", "warning");
      return;
    }
    setEditSaving(true);
    try {
      await api.put(`/campaigns/${editTarget.id}`, editForm);
      notify("Campaign updated (pending messages refreshed).", "success");
      setEditTarget(null);
      loadData();
    } catch (err: any) {
      notify(err.message || "Failed to update campaign", "error");
    } finally {
      setEditSaving(false);
    }
  };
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
    send_mode: "manual" as "manual" | "auto",
    media_id: null as number | null,
    media_filename: "",
    media_mime: "",
    extra_messages: [] as {
      text: string;
      media_id: number | null;
      media_filename: string;
      media_mime: string;
    }[],
  });

  const loadData = useCallback(async () => {
    try {
      const [c, g, t, ct, bRes] = await Promise.all([
        api.get<Campaign[]>(`/campaigns`),
        features.includes("contacts") ? api.get<ContactGroup[]>(`/groups`) : [],
        features.includes("templates")
          ? api.get<MessageTemplate[]>(`/templates`)
          : [],
        features.includes("contacts")
          ? api.get<Contact[]>("/contacts/audience")
          : [],
        api
          .get<{ items: BatchSummary[] }>(`/batches`)
          .catch(() => ({ items: [] })),
        api
          .get<{ max_media_mb?: number }>("/settings")
          .then((s) => setMaxMediaMb(s.max_media_mb ?? 20))
          .catch(() => {}),
      ]);
      setCampaigns(c);
      setGroups(g);
      setTemplates(t.filter((item) => item.status === "Ready"));
      setContacts(ct);
      setCalBatches(bRes.items);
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
        media_id: form.media_id,
        media_filename: form.media_filename,
        media_mime: form.media_mime,
        extra_messages: form.extra_messages,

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
        media_id: null,
        media_filename: "",
        media_mime: "",
        extra_messages: [],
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
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-900 p-1">
            {(
              [
                ["month", "Month"],
                ["week", "Week"],
                ["day", "Day"],
                ["list", "List"],
              ] as const
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                onClick={() => setViewMode(mode)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                  viewMode === mode
                    ? "bg-[#075E54] text-white shadow-sm"
                    : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                }`}
              >
                {mode === "list" && <List size={13} />}
                {mode === "month" && <CalendarDays size={13} />}
                {label}
              </button>
            ))}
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
      {viewMode !== "list" ? (
        (() => {
          const toIso = (d: Date) =>
            `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
          const todayStr = toIso(new Date());
          const visibleIds = new Set(visibleCampaigns.map((c) => c.id));
          const filteredBatches = calBatches.filter((b) =>
            visibleIds.has(b.campaign_id),
          );
          const campMap = new Map(campaigns.map((c) => [c.id, c]));

          const stepDate = (dir: -1 | 1) => {
            const d = new Date(calDate);
            if (viewMode === "month") d.setMonth(d.getMonth() + dir, 1);
            else if (viewMode === "week") d.setDate(d.getDate() + dir * 7);
            else d.setDate(d.getDate() + dir);
            setCalDate(d);
          };

          const mondayOf = (d: Date) => {
            const copy = new Date(d.getFullYear(), d.getMonth(), d.getDate());
            const dow = (copy.getDay() + 6) % 7;
            copy.setDate(copy.getDate() - dow);
            return copy;
          };

          const y = calDate.getFullYear();
          const m = calDate.getMonth();
          const firstOfMonth = new Date(y, m, 1);
          const gridStart = mondayOf(firstOfMonth);
          const monthCells = Array.from({ length: 42 }, (_, i) => {
            const d = new Date(gridStart);
            d.setDate(gridStart.getDate() + i);
            return d;
          });
          // Trim last row if completely in next month
          const lastWeek = monthCells.slice(35);
          const cells = lastWeek.every((d) => d.getMonth() !== m)
            ? monthCells.slice(0, 35)
            : monthCells;

          const weekStart = mondayOf(calDate);
          const weekCells = Array.from({ length: 7 }, (_, i) => {
            const d = new Date(weekStart);
            d.setDate(weekStart.getDate() + i);
            return d;
          });

          const headerLabel =
            viewMode === "month"
              ? calDate.toLocaleDateString("en-US", {
                  month: "long",
                  year: "numeric",
                })
              : viewMode === "week"
                ? `${weekCells[0].toLocaleDateString("en-US", { month: "short", day: "numeric" })} – ${weekCells[6].toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}`
                : calDate.toLocaleDateString("en-US", {
                    weekday: "short",
                    month: "short",
                    day: "numeric",
                    year: "numeric",
                  });

          const openForDate = (iso: string) => {
            setStep(1);
            setWizardOpen(true);
            setForm((prev) => ({
              ...prev,
              start_date: iso,
              group_id:
                prev.group_id || (groups[0] ? String(groups[0].id) : ""),
            }));
          };

          const renderBatchCard = (b: BatchSummary, compact = true) => {
            const camp = campMap.get(b.campaign_id);
            const done = b.status === "completed";
            const paused = b.status === "paused";
            const borderCls = done
              ? "border-emerald-500/80 bg-emerald-50/40 dark:bg-emerald-950/25"
              : paused
                ? "border-amber-400/80 bg-amber-50/40 dark:bg-amber-950/20"
                : "border-[#128C7E]/70 bg-white dark:bg-slate-900";
            return (
              <div
                key={b.id}
                className={`group relative rounded-xl border ${borderCls} p-2 transition shadow-sm hover:shadow-md`}
              >
                <span
                  className={`absolute -top-1.5 -left-1.5 w-4 h-4 rounded-full flex items-center justify-center text-white shadow ${
                    done
                      ? "bg-emerald-500"
                      : paused
                        ? "bg-amber-500"
                        : "bg-[#128C7E]"
                  }`}
                >
                  {done ? (
                    <CheckCircle2 size={10} />
                  ) : paused ? (
                    <Pause size={9} />
                  ) : (
                    <Clock size={9} />
                  )}
                </span>

                <div className="flex items-center justify-between gap-1 pl-1">
                  <div className="flex items-center gap-1 min-w-0">
                    <span className="text-[10px] font-bold text-slate-700 dark:text-slate-200">
                      Day {b.day_number}
                    </span>
                    <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 truncate">
                      {b.send_mode === "auto" ? "Auto" : "Manual"}
                    </span>
                  </div>
                  <span
                    className="w-4 h-4 rounded bg-[#25D366]/15 text-[#075E54] dark:text-[#25D366] flex items-center justify-center shrink-0"
                    title="WhatsApp Campaign"
                  >
                    <MessageSquare size={10} />
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    features.includes("batches") &&
                    onNavigate("batches", {
                      campaignId: b.campaign_id,
                      batchId: b.id,
                    })
                  }
                  className="w-full text-left mt-1"
                >
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {b.campaign_name}
                  </div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                    {b.total_contacts} contacts · {b.confirmed_sent} sent
                    {!compact && ` · ${b.progress_pct}%`}
                  </div>
                </button>
              </div>
            );
          };

          return (
            <div className="hk-card overflow-hidden">
              {/* Calendar Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    className="hk-btn-secondary px-2 py-1.5"
                    onClick={() => stepDate(-1)}
                    aria-label="Previous"
                  >
                    <ChevronLeft size={16} />
                  </button>
                  <button
                    type="button"
                    className="hk-btn-secondary px-2 py-1.5"
                    onClick={() => stepDate(1)}
                    aria-label="Next"
                  >
                    <ChevronRight size={16} />
                  </button>
                  <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-semibold">
                    <CalendarDays size={15} className="text-[#128C7E]" />
                    <span>{headerLabel}</span>
                  </div>
                  <button
                    type="button"
                    className="hk-btn-secondary px-3 py-1.5 text-xs"
                    onClick={() => setCalDate(new Date())}
                  >
                    Today
                  </button>
                </div>
                <span className="text-xs text-slate-500">
                  {filteredBatches.length} scheduled batch
                  {filteredBatches.length === 1 ? "" : "es"}
                </span>
              </div>

              {viewMode === "day" ? (
                (() => {
                  const iso = toIso(calDate);
                  const dayBatches = filteredBatches.filter(
                    (b) => b.planned_date === iso,
                  );
                  const isPast = iso < todayStr;
                  return (
                    <div className="p-5 space-y-4">
                      <div className="flex items-center justify-between">
                        <div>
                          <h3 className="text-base font-semibold">
                            {calDate.toLocaleDateString("en-US", {
                              weekday: "long",
                              month: "long",
                              day: "numeric",
                              year: "numeric",
                            })}
                          </h3>
                          <p className="text-xs text-slate-500">
                            {dayBatches.length} batch
                            {dayBatches.length === 1 ? "" : "es"} planned for
                            this day
                          </p>
                        </div>
                        {!isPast && features.includes("contacts") && (
                          <button
                            type="button"
                            onClick={() => openForDate(iso)}
                            className="hk-btn-primary text-xs"
                          >
                            <Plus size={14} />
                            Schedule Campaign
                          </button>
                        )}
                      </div>
                      {dayBatches.length === 0 ? (
                        <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-800 p-8 text-center text-sm text-slate-500">
                          No batches scheduled for this date.
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                          {dayBatches.map((b) => renderBatchCard(b, false))}
                        </div>
                      )}
                    </div>
                  );
                })()
              ) : (
                <>
                  {/* Mon - Sun Header */}
                  <div className="grid grid-cols-7 border-b border-slate-200 dark:border-slate-800 text-center text-xs font-semibold text-slate-500 bg-slate-50/40 dark:bg-slate-900/30">
                    {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map(
                      (d) => (
                        <div
                          key={d}
                          className="py-2 border-r last:border-r-0 border-slate-200 dark:border-slate-800"
                        >
                          {d}
                        </div>
                      ),
                    )}
                  </div>

                  {/* Month or Week Grid */}
                  <div className="grid grid-cols-7">
                    {(viewMode === "week" ? weekCells : cells).map((d) => {
                      const iso = toIso(d);
                      const isToday = iso === todayStr;
                      const isPast = iso < todayStr;
                      const inMonth =
                        viewMode === "week" || d.getMonth() === m;
                      const dayBatches = filteredBatches.filter(
                        (b) => b.planned_date === iso,
                      );
                      const isExpanded =
                        viewMode === "week" || expandedCalDays.has(iso);
                      const limit = isExpanded ? dayBatches.length : 2;
                      const shown = dayBatches.slice(0, limit);
                      const extra = dayBatches.length - shown.length;

                      return (
                        <div
                          key={iso}
                          style={
                            isPast
                              ? {
                                  backgroundImage:
                                    "repeating-linear-gradient(-45deg, transparent, transparent 6px, rgba(148,163,184,0.08) 6px, rgba(148,163,184,0.08) 12px)",
                                }
                              : undefined
                          }
                          className={`${
                            viewMode === "week"
                              ? "min-h-[340px]"
                              : "min-h-[132px]"
                          } border-b border-r border-slate-200 dark:border-slate-800 p-2 flex flex-col gap-1.5 relative ${
                            isToday
                              ? "ring-2 ring-inset ring-amber-400/90 bg-amber-50/30 dark:bg-amber-950/10"
                              : !inMonth
                                ? "bg-slate-50/60 dark:bg-slate-950/40 opacity-60"
                                : "bg-white dark:bg-[#111A2E]"
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <span
                              className={`text-xs font-semibold inline-flex items-center justify-center ${
                                isToday
                                  ? "w-6 h-6 rounded-full bg-amber-400 text-slate-900 font-bold"
                                  : "text-slate-700 dark:text-slate-300"
                              }`}
                            >
                              {d.getDate()}
                            </span>
                            {!isPast && features.includes("contacts") && (
                              <button
                                type="button"
                                title={`Schedule campaign on ${iso}`}
                                onClick={() => openForDate(iso)}
                                className="w-5 h-5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-[#075E54] hover:border-[#128C7E] flex items-center justify-center transition"
                              >
                                <Plus size={12} />
                              </button>
                            )}
                          </div>

                          <div className="space-y-1.5 flex-1">
                            {shown.map((b) =>
                              renderBatchCard(b, viewMode === "month"),
                            )}
                          </div>

                          {(extra > 0 ||
                            (viewMode === "month" &&
                              isExpanded &&
                              dayBatches.length > 2)) && (
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedCalDays((prev) => {
                                  const next = new Set(prev);
                                  if (next.has(iso)) next.delete(iso);
                                  else next.add(iso);
                                  return next;
                                })
                              }
                              className="text-[11px] font-semibold text-slate-500 hover:text-[#075E54] dark:hover:text-[#25D366] text-left px-1 pt-0.5"
                            >
                              {extra > 0 ? `+${extra} more` : "Show less"}
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          );
        })()
      ) : campaigns.length === 0 ? (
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
        <div className="grid grid-cols-1 gap-4 max-h-[calc(100vh-340px)] overflow-y-auto pr-1">
          {visibleCampaigns.map((c) => (
            <div
              key={c.id}
              className="hk-card px-5 py-6 sm:px-7 sm:py-7 min-h-[116px] flex flex-col xl:flex-row xl:items-center justify-between gap-5 hover:border-[#128C7E]/40 transition"
            >
              <div className="min-w-0 xl:w-[30%]">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="font-semibold text-base truncate">
                    {c.name}
                  </h3>
                  <StatusBadge status={c.status} />
                </div>
                <p className="text-xs text-slate-500 mt-1.5 truncate">
                  {c.client_name ? `${c.client_name} • ` : ""}
                  {c.campaign_type} • Starts {c.start_date} • Est. End{" "}
                  {c.estimated_completion_date}
                </p>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-4 xl:flex-1 xl:justify-center">
                <div className="grid grid-cols-4 gap-2.5 sm:min-w-[360px]">
                  <div className="rounded-xl bg-slate-50 dark:bg-slate-900 px-3.5 py-2.5">
                    <div className="text-[11px] text-slate-500">Eligible</div>
                    <div className="font-bold text-sm mt-0.5">
                      {c.eligible_contacts}
                    </div>
                  </div>
                  <div className="rounded-xl bg-slate-50 dark:bg-slate-900 px-3.5 py-2.5">
                    <div className="text-[11px] text-slate-500">
                      Daily Limit
                    </div>
                    <div className="font-bold text-sm mt-0.5">
                      {c.daily_limit}
                    </div>
                  </div>
                  <div className="rounded-xl bg-slate-50 dark:bg-slate-900 px-3.5 py-2.5">
                    <div className="text-[11px] text-slate-500">Batches</div>
                    <div className="font-bold text-sm mt-0.5">
                      {c.completed_batches}/{c.total_batches}
                    </div>
                  </div>
                  <div className="rounded-xl bg-slate-50 dark:bg-slate-900 px-3.5 py-2.5">
                    <div className="text-[11px] text-slate-500">Sent</div>
                    <div className="font-bold text-sm text-[#25D366] mt-0.5">
                      {c.confirmed_sent}
                    </div>
                  </div>
                </div>

                <div className="sm:w-40 shrink-0">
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

              <div className="flex flex-wrap items-center justify-between xl:justify-end gap-2 pt-3 xl:pt-0 border-t xl:border-t-0 border-slate-100 dark:border-slate-800 shrink-0">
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
                    onClick={() => openEditCampaign(c)}
                    className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
                    title="Edit"
                  >
                    <Pencil className="w-4 h-4" />
                  </button>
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
        maxWidth={step === 3 ? "max-w-4xl" : "max-w-3xl"}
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
          <div className="grid grid-cols-1 lg:grid-cols-[1.35fr_1fr] gap-6 items-start">
            <div className="space-y-4 min-w-0">
              {/* Message Sequence Tabs (1..20) */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/50 p-2.5 space-y-2">
                <div className="flex items-center justify-between px-1">
                  <span className="text-[11px] font-bold uppercase tracking-wider muted">
                    Message Sequence ({1 + form.extra_messages.length}/20)
                  </span>
                  {1 + form.extra_messages.length < 20 && (
                    <button
                      type="button"
                      onClick={() => {
                        const nextIdx = 1 + form.extra_messages.length;
                        setForm((prev) => ({
                          ...prev,
                          extra_messages: [
                            ...prev.extra_messages,
                            {
                              text: "",
                              media_id: null,
                              media_filename: "",
                              media_mime: "",
                            },
                          ],
                        }));
                        setActiveMsgIdx(nextIdx);
                      }}
                      className="text-xs font-semibold text-emerald-600 hover:underline inline-flex items-center gap-1"
                    >
                      <Plus size={13} /> Add Message #{form.extra_messages.length + 2}
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                  {[
                    { idx: 0, hasMedia: Boolean(form.media_id) },
                    ...form.extra_messages.map((m, i) => ({
                      idx: i + 1,
                      hasMedia: Boolean(m.media_id),
                    })),
                  ].map(({ idx, hasMedia }) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setActiveMsgIdx(idx)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold border transition-all ${
                        activeMsgIdx === idx
                          ? "bg-emerald-600 text-white border-emerald-600 shadow-sm"
                          : "bg-[var(--card)] border-slate-200 dark:border-slate-700 hover:border-emerald-500/50"
                      }`}
                    >
                      <span>Msg {idx + 1}</span>
                      {hasMedia && (
                        <Paperclip
                          size={11}
                          className={
                            activeMsgIdx === idx
                              ? "text-white"
                              : "text-emerald-600"
                          }
                        />
                      )}
                    </button>
                  ))}
                </div>
              </div>

              {activeMsgIdx === 0 ? (
                <>
            <div>
              <label className="hk-label">
                Load Saved Template · Message #1 (optional)
              </label>
              <div className="flex items-center gap-2">
                <div className="flex-1 min-w-0">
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
                <button
                  type="button"
                  onClick={() => {
                    setTplSearch("");
                    setTplTargetModal("create");
                    setTplTargetIdx(0);
                    setTplPickerOpen(true);
                  }}
                  className="hk-btn-secondary text-xs shrink-0"
                >
                  <FileText size={14} />
                  Browse Full Preview
                </button>
              </div>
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

            <div className="space-y-2">
              <label className="hk-label">
                Media Attachment (Image, Video MP4, PDF, or Document — optional,
                max {maxMediaMb} MB)
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <label className="hk-btn-secondary cursor-pointer text-xs">
                  <Paperclip size={14} />
                  {mediaUploading ? "Uploading…" : "Attach Image / Video / PDF"}
                  <input
                    hidden
                    type="file"
                    accept="image/jpeg,image/png,image/webp,video/mp4,application/pdf,.doc,.docx,.xls,.xlsx,.csv,.txt"
                    disabled={mediaUploading}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = "";
                      if (f) {
                        void uploadMedia(f, (res) =>
                          setForm((prev) => ({
                            ...prev,
                            media_id: res.id,
                            media_filename: res.filename,
                            media_mime: res.mime,
                          })),
                        );
                      }
                    }}
                  />
                </label>
                {form.media_filename && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 max-w-full">
                    <FileText size={13} className="shrink-0" />
                    <span className="truncate max-w-[220px]" title={form.media_filename}>
                      {form.media_filename}
                    </span>
                    <button
                      type="button"
                      className="hover:text-red-500 shrink-0"
                      onClick={() =>
                        setForm((prev) => ({
                          ...prev,
                          media_id: null,
                          media_filename: "",
                          media_mime: "",
                        }))
                      }
                    >
                      <X size={13} />
                    </button>
                  </span>
                )}
              </div>
            </div>

            {/* Multi-Message Sequence Editor for Msg 2..20 */}
                </>
              ) : (
                (() => {
                  const exIdx = activeMsgIdx - 1;
                  const part = form.extra_messages[exIdx];
                  if (!part) return null;
                  return (
                    <div className="space-y-4">
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-semibold">
                          Editing Message #{activeMsgIdx + 1}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setForm((prev) => ({
                              ...prev,
                              extra_messages: prev.extra_messages.filter(
                                (_, i) => i !== exIdx,
                              ),
                            }));
                            setActiveMsgIdx(Math.max(0, activeMsgIdx - 1));
                          }}
                          className="text-xs font-semibold text-rose-600 hover:underline inline-flex items-center gap-1"
                        >
                          <Trash2 size={13} /> Remove Message #{activeMsgIdx + 1}
                        </button>
                      </div>

                      <div>
                        <label className="hk-label">
                          Load Saved Template · Message #{activeMsgIdx + 1}
                        </label>
                        <div className="flex items-center gap-2">
                          <div className="flex-1 min-w-0">
                            <Select
                              value=""
                              onChange={(id) => {
                                const tpl = templates.find(
                                  (t) => String(t.id) === id,
                                );
                                if (tpl) {
                                  setForm((prev) => ({
                                    ...prev,
                                    extra_messages: prev.extra_messages.map(
                                      (m, i) =>
                                        i === exIdx
                                          ? { ...m, text: templateText(tpl) }
                                          : m,
                                    ),
                                  }));
                                }
                              }}
                              options={[
                                {
                                  value: "",
                                  label: "Load template into this message…",
                                },
                                ...templates.map((t) => ({
                                  value: String(t.id),
                                  label: `${t.name} (${t.category})`,
                                })),
                              ]}
                            />
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setTplSearch("");
                              setTplTargetModal("create");
                              setTplTargetIdx(activeMsgIdx);
                              setTplPickerOpen(true);
                            }}
                            className="hk-btn-secondary text-xs shrink-0"
                          >
                            <FileText size={14} />
                            Browse Full Preview
                          </button>
                        </div>
                      </div>

                      <div>
                        <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                          <label className="hk-label mb-0">
                            Message #{activeMsgIdx + 1} Text
                          </label>
                          <div className="flex flex-wrap gap-1">
                            {VARIABLES.map((v) => (
                              <button
                                key={v}
                                type="button"
                                onClick={() =>
                                  setForm((prev) => ({
                                    ...prev,
                                    extra_messages: prev.extra_messages.map(
                                      (m, i) =>
                                        i === exIdx
                                          ? { ...m, text: `${m.text} ${v}` }
                                          : m,
                                    ),
                                  }))
                                }
                                className="text-[11px] px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 hover:bg-[#128C7E]/15 font-mono"
                              >
                                {v}
                              </button>
                            ))}
                          </div>
                        </div>
                        <textarea
                          rows={5}
                          className="hk-input min-h-[120px] resize-y"
                          value={part.text}
                          placeholder={`Write message #${activeMsgIdx + 1} (or attach media below)…`}
                          onChange={(e) =>
                            setForm((prev) => ({
                              ...prev,
                              extra_messages: prev.extra_messages.map((m, i) =>
                                i === exIdx ? { ...m, text: e.target.value } : m,
                              ),
                            }))
                          }
                        />
                      </div>

                      <div>
                        <label className="hk-label">
                          Media Attachment · Message #{activeMsgIdx + 1}
                        </label>
                        <div className="flex flex-wrap items-center gap-2">
                          <label className="hk-btn-secondary cursor-pointer text-xs">
                            <Paperclip size={14} />
                            {mediaUploading
                              ? "Uploading…"
                              : "Attach Image / Video / PDF"}
                            <input
                              hidden
                              type="file"
                              accept="image/jpeg,image/png,image/webp,video/mp4,application/pdf,.doc,.docx,.xls,.xlsx,.csv,.txt"
                              disabled={mediaUploading}
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                e.target.value = "";
                                if (f) {
                                  void uploadMedia(f, (res) =>
                                    setForm((prev) => ({
                                      ...prev,
                                      extra_messages: prev.extra_messages.map(
                                        (m, i) =>
                                          i === exIdx
                                            ? {
                                                ...m,
                                                media_id: res.id,
                                                media_filename: res.filename,
                                                media_mime: res.mime,
                                              }
                                            : m,
                                      ),
                                    })),
                                  );
                                }
                              }}
                            />
                          </label>
                          {part.media_filename && (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 max-w-full">
                              <FileText size={13} className="shrink-0" />
                              <span
                                className="truncate max-w-[220px]"
                                title={part.media_filename}
                              >
                                {part.media_filename}
                              </span>
                              <button
                                type="button"
                                className="hover:text-red-500 shrink-0"
                                onClick={() =>
                                  setForm((prev) => ({
                                    ...prev,
                                    extra_messages: prev.extra_messages.map(
                                      (m, i) =>
                                        i === exIdx
                                          ? {
                                              ...m,
                                              media_id: null,
                                              media_filename: "",
                                              media_mime: "",
                                            }
                                          : m,
                                    ),
                                  }))
                                }
                              >
                                <X size={13} />
                              </button>
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })()
              )}

            <div className="rounded-xl border border-slate-200 dark:border-slate-700 p-3.5 space-y-2">
              <label className="hk-label mb-0">
                Send Test Message to My Number
              </label>
              <div className="flex flex-wrap gap-2">
                <input
                  className="hk-input flex-1 min-w-[180px] font-mono text-sm"
                  placeholder="Enter your WhatsApp number (e.g. +919876543210)"
                  value={testPhone}
                  onChange={(e) => setTestPhone(e.target.value)}
                />
                <button
                  type="button"
                  disabled={testSending}
                  onClick={() =>
                    void sendTestMessage(
                      renderedPreview,
                      form.media_id,
                      form.extra_messages.map((m) => ({
                        ...m,
                        text: m.text
                          .replace(
                            /\{\{\s*name\s*\}\}/gi,
                            recipient?.name || "Priya",
                          )
                          .replace(
                            /\{\{\s*phone\s*\}\}/gi,
                            recipient?.phone || "+91 98765 43210",
                          )
                          .replace(
                            /\{\{\s*company\s*\}\}/gi,
                            recipient?.company || "HK Digiverse",
                          )
                          .replace(
                            /\{\{\s*city\s*\}\}/gi,
                            recipient?.city || "Ahmedabad",
                          ),
                      })),
                    )
                  }
                  className="hk-btn-secondary text-xs"
                >
                  <Send size={14} />
                  {testSending ? "Sending…" : "Send Test"}
                </button>
              </div>
            </div>
            </div>

            <div className="space-y-3 min-w-0 lg:sticky lg:top-2">
              <div className="hk-label text-center">Live message preview</div>
              <div className="phoneMock mx-auto">
                <div className="phoneStatus">
                  <span>WhatsApp Live</span>
                  <span>▮▮▮ ▰ 100%</span>
                </div>
                <div className="phoneHead row">
                  <span>WA</span>
                  <div className="truncate">
                    <b>
                      {recipient
                        ? recipient.name || recipient.phone
                        : form.client_name || form.name || "Campaign"}
                    </b>
                    <small>
                      {1 +
                        form.extra_messages.filter(
                          (m) => m.text.trim() || m.media_id,
                        ).length}{" "}
                      Message(s) · Preview
                    </small>
                  </div>
                </div>
                <div className="wall screen">
                  <div className="preview wall space-y-2">
                    <div className="bubble max-w-full overflow-hidden">
                      {form.media_id && form.media_mime?.startsWith("image/") ? (
                        <img
                          src={`/api/campaigns/media/${form.media_id}`}
                          alt={form.media_filename}
                          className="w-full max-h-44 object-cover rounded-lg mb-2"
                        />
                      ) : (
                        form.media_filename && (
                          <b
                            className="block truncate max-w-full"
                            title={form.media_filename}
                          >
                            📎 {form.media_filename}
                          </b>
                        )
                      )}
                      <p>{renderedPreview}</p>
                    </div>
                    {form.extra_messages.map((part, idx) =>
                      part.text.trim() || part.media_id ? (
                        <div
                          key={idx}
                          className="bubble max-w-full overflow-hidden"
                        >
                          {part.media_id &&
                          part.media_mime?.startsWith("image/") ? (
                            <img
                              src={`/api/campaigns/media/${part.media_id}`}
                              alt={part.media_filename}
                              className="w-full max-h-36 object-cover rounded-lg mb-2"
                            />
                          ) : (
                            part.media_filename && (
                              <b className="block truncate max-w-full">
                                📎 {part.media_filename}
                              </b>
                            )
                          )}
                          {part.text.trim() && (
                            <p>
                              {part.text
                                .replace(
                                  /\{\{\s*name\s*\}\}/gi,
                                  recipient?.name || "Priya",
                                )
                                .replace(
                                  /\{\{\s*phone\s*\}\}/gi,
                                  recipient?.phone || "+91 98765 43210",
                                )
                                .replace(
                                  /\{\{\s*company\s*\}\}/gi,
                                  recipient?.company || "HK Digiverse",
                                )
                                .replace(
                                  /\{\{\s*city\s*\}\}/gi,
                                  recipient?.city || "Ahmedabad",
                                )}
                            </p>
                          )}
                        </div>
                      ) : null,
                    )}
                  </div>
                </div>
              </div>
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

            <div className="rounded-xl border border-slate-200 dark:border-slate-700 p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-sm font-semibold">Sending Mode</div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {form.send_mode === "auto"
                      ? "Auto: sends messages one by one automatically when batch starts."
                      : "Manual: review each contact and click Send this message."}
                  </div>
                </div>
                <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-900 p-1">
                  {(
                    [
                      ["manual", "Manual"],
                      ["auto", "Auto"],
                    ] as const
                  ).map(([mode, label]) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setForm({ ...form, send_mode: mode })}
                      className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition ${
                        form.send_mode === mode
                          ? "bg-[#075E54] text-white shadow-sm"
                          : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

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

      <Modal
        open={Boolean(editTarget)}
        onClose={() => setEditTarget(null)}
        title={`Edit Campaign${editTarget ? ` — ${editTarget.name}` : ""}`}
        subtitle="Changes apply to campaign details, sending mode, and all pending messages."
        maxWidth="max-w-4xl"
      >
        <form onSubmit={handleSaveEdit} className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-[1.3fr_1fr] gap-6 items-start">
            <div className="space-y-4 min-w-0">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="hk-label">Campaign Name *</label>
                  <input
                    required
                    className="hk-input"
                    value={editForm.name}
                    onChange={(e) =>
                      setEditForm({ ...editForm, name: e.target.value })
                    }
                  />
                </div>
                <div>
                  <label className="hk-label">Client Name</label>
                  <input
                    className="hk-input"
                    value={editForm.client_name}
                    onChange={(e) =>
                      setEditForm({ ...editForm, client_name: e.target.value })
                    }
                    placeholder="Optional client name"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="hk-label">Campaign Type</label>
                  <Select
                    value={editForm.campaign_type}
                    onChange={(val) =>
                      setEditForm({ ...editForm, campaign_type: val })
                    }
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
                <div>
                  <label className="hk-label">Sending Mode</label>
                  <div className="inline-flex w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-900 p-1">
                    {(
                      [
                        ["manual", "Manual"],
                        ["auto", "Auto"],
                      ] as const
                    ).map(([mode, label]) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() =>
                          setEditForm({ ...editForm, send_mode: mode })
                        }
                        className={`flex-1 py-1.5 rounded-lg text-xs font-semibold transition ${
                          editForm.send_mode === mode
                            ? "bg-[#075E54] text-white shadow-sm"
                            : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div>
                <label className="hk-label">Description</label>
                <textarea
                  rows={2}
                  className="hk-input"
                  value={editForm.description}
                  onChange={(e) =>
                    setEditForm({ ...editForm, description: e.target.value })
                  }
                />
              </div>

              {/* Edit Campaign Message Sequence Tabs (1..20) */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/50 p-2.5 space-y-2">
                <div className="flex items-center justify-between px-1">
                  <span className="text-[11px] font-bold uppercase tracking-wider muted">
                    Message Sequence ({1 + editForm.extra_messages.length}/20)
                  </span>
                  {1 + editForm.extra_messages.length < 20 && (
                    <button
                      type="button"
                      onClick={() => {
                        const nextIdx = 1 + editForm.extra_messages.length;
                        setEditForm((prev) => ({
                          ...prev,
                          extra_messages: [
                            ...prev.extra_messages,
                            {
                              text: "",
                              media_id: null,
                              media_filename: "",
                              media_mime: "",
                            },
                          ],
                        }));
                        setEditMsgIdx(nextIdx);
                      }}
                      className="text-xs font-semibold text-emerald-600 hover:underline inline-flex items-center gap-1"
                    >
                      <Plus size={13} /> Add Message #{editForm.extra_messages.length + 2}
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                  {[
                    { idx: 0, hasMedia: Boolean(editForm.media_id) },
                    ...editForm.extra_messages.map((m, i) => ({
                      idx: i + 1,
                      hasMedia: Boolean(m.media_id),
                    })),
                  ].map(({ idx, hasMedia }) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setEditMsgIdx(idx)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold border transition-all ${
                        editMsgIdx === idx
                          ? "bg-emerald-600 text-white border-emerald-600 shadow-sm"
                          : "bg-[var(--card)] border-slate-200 dark:border-slate-700 hover:border-emerald-500/50"
                      }`}
                    >
                      <span>Msg {idx + 1}</span>
                      {hasMedia && (
                        <Paperclip
                          size={11}
                          className={
                            editMsgIdx === idx ? "text-white" : "text-emerald-600"
                          }
                        />
                      )}
                    </button>
                  ))}
                </div>
              </div>

              {editMsgIdx === 0 ? (
                <>
                  <div>
                    <label className="hk-label">
                      Load Saved Template · Message #1 (optional)
                    </label>
                    <div className="flex items-center gap-2">
                      <div className="flex-1 min-w-0">
                        <Select
                          value=""
                          onChange={(id) => {
                            const tpl = templates.find(
                              (t) => String(t.id) === id,
                            );
                            if (tpl) {
                              setEditForm((prev) => ({
                                ...prev,
                                message_body: templateText(tpl),
                                include_opt_out: tpl.include_opt_out,
                                opt_out_text: tpl.opt_out_text,
                              }));
                            }
                          }}
                          options={[
                            {
                              value: "",
                              label: "Load template into Message #1…",
                            },
                            ...templates.map((t) => ({
                              value: String(t.id),
                              label: `${t.name} (${t.category})`,
                            })),
                          ]}
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setTplSearch("");
                          setTplTargetModal("edit");
                          setTplTargetIdx(0);
                          setTplPickerOpen(true);
                        }}
                        className="hk-btn-secondary text-xs shrink-0"
                      >
                        <FileText size={14} />
                        Browse Full Preview
                      </button>
                    </div>
                  </div>

                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                      <label className="hk-label mb-0">
                        Message #1 Body *
                      </label>
                      <div className="flex flex-wrap gap-1">
                        {VARIABLES.map((v) => (
                          <button
                            key={v}
                            type="button"
                            onClick={() =>
                              setEditForm({
                                ...editForm,
                                message_body: `${editForm.message_body} ${v}`,
                              })
                            }
                            className="text-[11px] px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 hover:bg-[#128C7E]/15 font-mono"
                          >
                            {v}
                          </button>
                        ))}
                      </div>
                    </div>
                    <textarea
                      required
                      rows={4}
                      className="hk-input font-sans"
                      value={editForm.message_body}
                      onChange={(e) =>
                        setEditForm({
                          ...editForm,
                          message_body: e.target.value,
                        })
                      }
                      placeholder="Write your WhatsApp message… Supports {{name}}, {{phone}}, {{company}}, {{city}}"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <label className="hk-btn-secondary cursor-pointer text-xs">
                      <Paperclip size={14} />
                      {mediaUploading
                        ? "Uploading…"
                        : "Attach Image / Video / PDF"}
                      <input
                        hidden
                        type="file"
                        accept="image/jpeg,image/png,image/webp,video/mp4,application/pdf,.doc,.docx,.xls,.xlsx,.csv,.txt"
                        disabled={mediaUploading}
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          e.target.value = "";
                          if (f) {
                            void uploadMedia(f, (res) =>
                              setEditForm((prev) => ({
                                ...prev,
                                media_id: res.id,
                                media_filename: res.filename,
                                media_mime: res.mime,
                              })),
                            );
                          }
                        }}
                      />
                    </label>
                    {editForm.media_filename && (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 max-w-full">
                        <FileText size={13} className="shrink-0" />
                        <span
                          className="truncate max-w-[220px]"
                          title={editForm.media_filename}
                        >
                          {editForm.media_filename}
                        </span>
                        <button
                          type="button"
                          className="hover:text-red-500 shrink-0"
                          onClick={() =>
                            setEditForm((prev) => ({
                              ...prev,
                              media_id: null,
                              media_filename: "",
                              media_mime: "",
                            }))
                          }
                        >
                          <X size={13} />
                        </button>
                      </span>
                    )}
                  </div>

                  <div className="space-y-2">
                    <label className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={editForm.include_opt_out}
                        onChange={(e) =>
                          setEditForm({
                            ...editForm,
                            include_opt_out: e.target.checked,
                          })
                        }
                      />
                      Include opt-out line at the end of pending messages
                    </label>
                    {editForm.include_opt_out && (
                      <input
                        className="hk-input text-xs"
                        value={editForm.opt_out_text}
                        onChange={(e) =>
                          setEditForm({
                            ...editForm,
                            opt_out_text: e.target.value,
                          })
                        }
                      />
                    )}
                  </div>
                </>
              ) : (
                (() => {
                  const exIdx = editMsgIdx - 1;
                  const part = editForm.extra_messages[exIdx];
                  if (!part) return null;
                  return (
                    <div className="space-y-4">
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-semibold">
                          Editing Message #{editMsgIdx + 1}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setEditForm((prev) => ({
                              ...prev,
                              extra_messages: prev.extra_messages.filter(
                                (_, i) => i !== exIdx,
                              ),
                            }));
                            setEditMsgIdx(Math.max(0, editMsgIdx - 1));
                          }}
                          className="text-xs font-semibold text-rose-600 hover:underline inline-flex items-center gap-1"
                        >
                          <Trash2 size={13} /> Remove Message #{editMsgIdx + 1}
                        </button>
                      </div>

                      <div>
                        <label className="hk-label">
                          Load Saved Template · Message #{editMsgIdx + 1}
                        </label>
                        <div className="flex items-center gap-2">
                          <div className="flex-1 min-w-0">
                            <Select
                              value=""
                              onChange={(id) => {
                                const tpl = templates.find(
                                  (t) => String(t.id) === id,
                                );
                                if (tpl) {
                                  setEditForm((prev) => ({
                                    ...prev,
                                    extra_messages: prev.extra_messages.map(
                                      (m, i) =>
                                        i === exIdx
                                          ? { ...m, text: templateText(tpl) }
                                          : m,
                                    ),
                                  }));
                                }
                              }}
                              options={[
                                {
                                  value: "",
                                  label: "Load template into this message…",
                                },
                                ...templates.map((t) => ({
                                  value: String(t.id),
                                  label: `${t.name} (${t.category})`,
                                })),
                              ]}
                            />
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setTplSearch("");
                              setTplTargetModal("edit");
                              setTplTargetIdx(editMsgIdx);
                              setTplPickerOpen(true);
                            }}
                            className="hk-btn-secondary text-xs shrink-0"
                          >
                            <FileText size={14} />
                            Browse Full Preview
                          </button>
                        </div>
                      </div>

                      <div>
                        <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                          <label className="hk-label mb-0">
                            Message #{editMsgIdx + 1} Text
                          </label>
                          <div className="flex flex-wrap gap-1">
                            {VARIABLES.map((v) => (
                              <button
                                key={v}
                                type="button"
                                onClick={() =>
                                  setEditForm((prev) => ({
                                    ...prev,
                                    extra_messages: prev.extra_messages.map(
                                      (m, i) =>
                                        i === exIdx
                                          ? { ...m, text: `${m.text} ${v}` }
                                          : m,
                                    ),
                                  }))
                                }
                                className="text-[11px] px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 hover:bg-[#128C7E]/15 font-mono"
                              >
                                {v}
                              </button>
                            ))}
                          </div>
                        </div>
                        <textarea
                          rows={4}
                          className="hk-input font-sans"
                          value={part.text}
                          placeholder={`Write message #${editMsgIdx + 1} (or attach media below)…`}
                          onChange={(e) =>
                            setEditForm((prev) => ({
                              ...prev,
                              extra_messages: prev.extra_messages.map((m, i) =>
                                i === exIdx ? { ...m, text: e.target.value } : m,
                              ),
                            }))
                          }
                        />
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <label className="hk-btn-secondary cursor-pointer text-xs">
                          <Paperclip size={14} />
                          {mediaUploading
                            ? "Uploading…"
                            : "Attach Image / Video / PDF"}
                          <input
                            hidden
                            type="file"
                            accept="image/jpeg,image/png,image/webp,video/mp4,application/pdf,.doc,.docx,.xls,.xlsx,.csv,.txt"
                            disabled={mediaUploading}
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              e.target.value = "";
                              if (f) {
                                void uploadMedia(f, (res) =>
                                  setEditForm((prev) => ({
                                    ...prev,
                                    extra_messages: prev.extra_messages.map(
                                      (m, i) =>
                                        i === exIdx
                                          ? {
                                              ...m,
                                              media_id: res.id,
                                              media_filename: res.filename,
                                              media_mime: res.mime,
                                            }
                                          : m,
                                    ),
                                  })),
                                );
                              }
                            }}
                          />
                        </label>
                        {part.media_filename && (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 max-w-full">
                            <FileText size={13} className="shrink-0" />
                            <span
                              className="truncate max-w-[220px]"
                              title={part.media_filename}
                            >
                              {part.media_filename}
                            </span>
                            <button
                              type="button"
                              className="hover:text-red-500 shrink-0"
                              onClick={() =>
                                setEditForm((prev) => ({
                                  ...prev,
                                  extra_messages: prev.extra_messages.map(
                                    (m, i) =>
                                      i === exIdx
                                        ? {
                                            ...m,
                                            media_id: null,
                                            media_filename: "",
                                            media_mime: "",
                                          }
                                        : m,
                                  ),
                                }))
                              }
                            >
                              <X size={13} />
                            </button>
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })()
              )}
            </div>

            {/* Mobile UI Preview */}
            <div className="space-y-3 min-w-0 lg:sticky lg:top-2">
              <div className="hk-label text-center">Live message preview</div>
              <div className="phoneMock">
                <div className="phoneStatus">
                  <span>WhatsApp Live</span>
                  <span>▮▮▮ ▰ 100%</span>
                </div>
                <div className="phoneHead row">
                  <span>WA</span>
                  <div className="truncate">
                    <b>
                      {editForm.client_name || editForm.name || "Campaign"}
                    </b>
                    <small>
                      {editForm.send_mode === "auto" ? "Auto" : "Manual"} ·
                      Campaign Preview
                    </small>
                  </div>
                </div>
                <div className="wall screen">
                  <div className="preview wall space-y-2">
                    <div className="bubble max-w-full overflow-hidden">
                      {editForm.media_id &&
                      editForm.media_mime?.startsWith("image/") ? (
                        <img
                          src={`/api/campaigns/media/${editForm.media_id}`}
                          alt={editForm.media_filename}
                          className="w-full max-h-44 object-cover rounded-lg mb-2"
                        />
                      ) : (
                        editForm.media_filename && (
                          <b
                            className="block truncate max-w-full"
                            title={editForm.media_filename}
                          >
                            📎 {editForm.media_filename}
                          </b>
                        )
                      )}
                      <p>
                        {(editForm.message_body || "Your message will appear here.")
                          .replace(/\{\{\s*name\s*\}\}/gi, "Priya")
                          .replace(/\{\{\s*phone\s*\}\}/gi, "+91 98765 43210")
                          .replace(/\{\{\s*company\s*\}\}/gi, "HK Digiverse")
                          .replace(/\{\{\s*city\s*\}\}/gi, "Ahmedabad")}
                      </p>
                      {editForm.include_opt_out && editForm.opt_out_text && (
                        <small>{editForm.opt_out_text}</small>
                      )}
                    </div>
                    {editForm.extra_messages.map((part, idx) =>
                      part.text.trim() || part.media_id ? (
                        <div
                          key={idx}
                          className="bubble max-w-full overflow-hidden"
                        >
                          {part.media_id &&
                          part.media_mime?.startsWith("image/") ? (
                            <img
                              src={`/api/campaigns/media/${part.media_id}`}
                              alt={part.media_filename}
                              className="w-full max-h-36 object-cover rounded-lg mb-2"
                            />
                          ) : (
                            part.media_filename && (
                              <b className="block truncate max-w-full">
                                📎 {part.media_filename}
                              </b>
                            )
                          )}
                          {part.text.trim() && (
                            <p>
                              {part.text
                                .replace(/\{\{\s*name\s*\}\}/gi, "Priya")
                                .replace(
                                  /\{\{\s*phone\s*\}\}/gi,
                                  "+91 98765 43210",
                                )
                                .replace(
                                  /\{\{\s*company\s*\}\}/gi,
                                  "HK Digiverse",
                                )
                                .replace(/\{\{\s*city\s*\}\}/gi, "Ahmedabad")}
                            </p>
                          )}
                        </div>
                      ) : null,
                    )}
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-700 p-3 space-y-2">
                <label className="hk-label mb-0">Send Test to My Number</label>
                <div className="flex gap-2">
                  <input
                    className="hk-input flex-1 font-mono text-xs"
                    placeholder="+919876543210"
                    value={testPhone}
                    onChange={(e) => setTestPhone(e.target.value)}
                  />
                  <button
                    type="button"
                    disabled={testSending}
                    onClick={() =>
                      void sendTestMessage(
                        [
                          editForm.message_body
                            .replace(/\{\{\s*name\s*\}\}/gi, "Priya")
                            .replace(/\{\{\s*phone\s*\}\}/gi, "+91 98765 43210")
                            .replace(/\{\{\s*company\s*\}\}/gi, "HK Digiverse")
                            .replace(/\{\{\s*city\s*\}\}/gi, "Ahmedabad"),
                          editForm.include_opt_out ? editForm.opt_out_text : "",
                        ]
                          .filter(Boolean)
                          .join("\n\n"),
                        editForm.media_id,
                        editForm.extra_messages.map((m) => ({
                          ...m,
                          text: m.text
                            .replace(/\{\{\s*name\s*\}\}/gi, "Priya")
                            .replace(/\{\{\s*phone\s*\}\}/gi, "+91 98765 43210")
                            .replace(/\{\{\s*company\s*\}\}/gi, "HK Digiverse")
                            .replace(/\{\{\s*city\s*\}\}/gi, "Ahmedabad"),
                        })),
                      )
                    }
                    className="hk-btn-secondary text-xs px-3"
                  >
                    <Send size={13} />
                    {testSending ? "Sending…" : "Test"}
                  </button>
                </div>
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setEditTarget(null)}
              className="hk-btn-secondary"
              disabled={editSaving}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="hk-btn-primary"
              disabled={editSaving}
            >
              {editSaving ? "Saving…" : "Save Changes"}
            </button>
          </div>
        </form>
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

      {/* Full-Format Template Picker Modal */}
      <Modal
        open={tplPickerOpen}
        onClose={() => setTplPickerOpen(false)}
        title="Choose Saved Template"
        subtitle="Preview full WhatsApp template formatting before loading it into your campaign."
        maxWidth="max-w-4xl"
      >
        <div className="space-y-4">
          <div className="relative">
            <Search className="w-4 h-4 muted absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              className="hk-input !pl-9"
              placeholder="Search templates by name, category, or message…"
              value={tplSearch}
              onChange={(e) => setTplSearch(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 max-h-[60vh] overflow-y-auto pr-1">
            {templates
              .filter((t) => {
                const s = tplSearch.trim().toLowerCase();
                if (!s) return true;
                return (
                  t.name.toLowerCase().includes(s) ||
                  t.category.toLowerCase().includes(s) ||
                  templateText(t).toLowerCase().includes(s)
                );
              })
              .map((tpl) => {
                const selected = String(tpl.id) === String(form.template_id);
                return (
                  <div
                    key={tpl.id}
                    onClick={() => {
                      if (tplTargetModal === "edit") {
                        if (tplTargetIdx === 0) {
                          setEditForm((prev) => ({
                            ...prev,
                            message_body: templateText(tpl),
                            include_opt_out: tpl.include_opt_out,
                            opt_out_text: tpl.opt_out_text,
                          }));
                        } else {
                          const exIdx = tplTargetIdx - 1;
                          setEditForm((prev) => ({
                            ...prev,
                            extra_messages: prev.extra_messages.map((m, i) =>
                              i === exIdx
                                ? { ...m, text: templateText(tpl) }
                                : m,
                            ),
                          }));
                        }
                      } else if (tplTargetIdx === 0) {
                        setForm({
                          ...form,
                          template_id: String(tpl.id),
                          message_body: templateText(tpl),
                          include_opt_out: tpl.include_opt_out,
                          opt_out_text: tpl.opt_out_text,
                        });
                      } else {
                        const exIdx = tplTargetIdx - 1;
                        setForm((prev) => ({
                          ...prev,
                          extra_messages: prev.extra_messages.map((m, i) =>
                            i === exIdx ? { ...m, text: templateText(tpl) } : m,
                          ),
                        }));
                      }
                      setTplPickerOpen(false);
                    }}
                    className={`rounded-2xl border p-4 cursor-pointer transition-all hover:shadow-md flex flex-col justify-between gap-3 ${
                      selected
                        ? "border-emerald-600 ring-2 ring-emerald-500/20 bg-emerald-50/30 dark:bg-emerald-950/20"
                        : "border-slate-200 dark:border-slate-800 bg-[var(--card)]"
                    }`}
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <b className="text-sm truncate">{tpl.name}</b>
                        <span className="pill text-[11px] shrink-0">
                          {tpl.category}
                        </span>
                      </div>
                      <div className="preview wall rounded-xl p-3">
                        <div className="bubble max-w-full">
                          {tpl.header && <b>{tpl.header}</b>}
                          <p className="whitespace-pre-wrap text-xs">
                            {tpl.body}
                          </p>
                          {tpl.footer && <small>{tpl.footer}</small>}
                          {tpl.include_opt_out && (
                            <small>{tpl.opt_out_text}</small>
                          )}
                        </div>
                      </div>
                    </div>
                    <div className="flex justify-end">
                      <span
                        className={`text-xs font-semibold ${
                          selected ? "text-emerald-600" : "muted"
                        }`}
                      >
                        {selected ? "✓ Selected" : "Click to use template →"}
                      </span>
                    </div>
                  </div>
                );
              })}
          </div>
        </div>
      </Modal>
    </div>
  );
};
