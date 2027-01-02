import { useLive } from "../services/live";
import { useEffect, useState } from "react";
import {
  Plus,
  Users,
  Upload,
  ArrowLeft,
  ChevronRight,
  Search,
  Filter,
  Files,
  Trash2,
} from "lucide-react";
import { Select } from "../components/ui/Select";
import { Account } from "../types";
import { api, formatDateTime as date } from "../services/api";
import { validateEmail } from "../services/validation";
import { cleanQuery, matches } from "../services/search";
import { useToast } from "../components/ui/Toast";
import { ConfirmDialog, Modal } from "../components/ui/Modal";
import { PasswordField } from "../components/PasswordField";
import { Avatar } from "../layouts/AppLayout";
const titles: Record<string, string> = {
  dashboard: "Dashboard",
  inbox: "Inbox",
  whatsapp: "Linking & batch sends",
  contacts: "Contacts",
  campaigns: "Campaigns",
  batches: "Daily batches",
  templates: "Templates",
  reports: "Reports",
  logs: "Activity",
  settings: "Settings",
};
function Switch({
  on,
  label,
  disabled,
  update,
}: {
  on: boolean;
  label: string;
  disabled: boolean;
  update: () => void;
}) {
  return (
    <button
      disabled={disabled}
      role="switch"
      aria-checked={on}
      className="row justify-between toggleRow"
      onClick={update}
    >
      <span>{label}</span>
      <i className={"switch " + (on ? "on" : "")} />
    </button>
  );
}
function Activity({ user }: { user: Account }) {
  const [q, query] = useState(""),
    [page, go] = useState(1),
    [cid, open] = useState(0),
    [batch, filter] = useState(""),
    [campStatus, setCampStatus] = useState(""),
    [actTab, setActTab] = useState<"events" | "campaigns">("events"),
    [evQuery, setEvQuery] = useState(""),
    [evCat, setEvCat] = useState("all"),
    [evSev, setEvSev] = useState("all"),
    [selectedEvent, setSelectedEvent] = useState<any>(null),
    [data, set] = useState<any>(),
    [err, error] = useState("");
  const [tick, refresh] = useState(0);
  useLive(() => refresh((t) => t + 1), "team");
  useLive(() => refresh((t) => t + 1));
  function change(key: number) {
    open(key);
    query("");
    go(1);
    filter("");
    set(undefined);
  }
  useEffect(() => {
    let active = true;
    error("");
    const params = new URLSearchParams({
      query: q,
      page: String(page),
    });
    if (batch) params.set("batch", batch);
    if (!cid && campStatus) params.set("status", campStatus);
    const timer = setTimeout(
      () =>
        api
          .get<any>(
            "/admin/users/" +
              user.id +
              (cid ? "/campaigns/" + cid : "/activity") +
              "?" +
              params,
          )
          .then((r) => {
            if (active) set(r);
          })
          .catch((e) => {
            if (active) error(e.message);
          }),
      180,
    );
    return () => {
      clearTimeout(timer);
      active = false;
    };
  }, [user.id, q, page, cid, batch, campStatus, tick]);
  const c = data?.campaign;
  const events: any[] = data?.events || [];
  const visibleEvents = events.filter(
    (e) =>
      (evCat === "all" || e.category === evCat) &&
      (evSev === "all" || e.severity === evSev) &&
      matches(
        evQuery,
        e.category,
        e.action,
        e.severity,
        e.summary,
        e.details?.features?.join(" ") || "",
      ),
  );
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-2.5">
        <button
          type="button"
          onClick={() => setActTab("events")}
          className={`pill ${actTab === "events" ? "active" : ""}`}
        >
          Activity &amp; Audit Log <b>{events.length}</b>
        </button>
        <button
          type="button"
          onClick={() => setActTab("campaigns")}
          className={`pill ${actTab === "campaigns" ? "active" : ""}`}
        >
          Campaigns <b>{data?.total ?? 0}</b>
        </button>
      </div>

      {actTab === "events" ? (
        <div className="space-y-3">
          <div className="hk-card p-3">
            <div className="row flex-wrap md:justify-end">
              <div className="relative flex-1 min-w-[190px]">
                <Search className="absolute top-3 left-3 muted" size={15} />
                <input
                  type="search"
                  className="hk-input pl-9"
                  placeholder="Search actions, categories or details…"
                  value={evQuery}
                  onChange={(e) => setEvQuery(cleanQuery(e.target.value))}
                />
              </div>
              <Select
                className="w-auto min-w-[150px]"
                value={evCat}
                onChange={setEvCat}
                options={[
                  { value: "all", label: "All Categories" },
                  { value: "admin", label: "Admin / Access" },
                  { value: "campaign", label: "Campaigns" },
                  { value: "batch", label: "Batches" },
                  { value: "import", label: "Imports" },
                  { value: "template", label: "Templates" },
                  { value: "message", label: "Messages" },
                  { value: "consent", label: "Consent / Opt-out" },
                  { value: "whatsapp", label: "WhatsApp Session" },
                  { value: "system", label: "System / Login" },
                  { value: "settings", label: "Settings" },
                ]}
              />
              <Select
                className="w-auto min-w-[135px]"
                value={evSev}
                onChange={setEvSev}
                options={[
                  { value: "all", label: "All Severities" },
                  { value: "info", label: "Info" },
                  { value: "success", label: "Success" },
                  { value: "warning", label: "Warning" },
                  { value: "error", label: "Error" },
                ]}
              />
            </div>
            <div className="row quick flex-wrap">
              <button
                type="button"
                className={"pill " + (evSev === "all" && evCat === "all" ? "active" : "")}
                onClick={() => {
                  setEvSev("all");
                  setEvCat("all");
                  setEvQuery("");
                }}
              >
                All ({events.length})
              </button>
              {["info", "success", "warning", "error"].map((s) => (
                <button
                  type="button"
                  key={s}
                  className={"pill " + (evSev === s ? "active" : "")}
                  onClick={() => setEvSev(evSev === s ? "all" : s)}
                >
                  {s.charAt(0).toUpperCase() + s.slice(1)}{" "}
                  <b>{events.filter((e) => e.severity === s).length}</b>
                </button>
              ))}
              <small className="muted ml-auto">
                {visibleEvents.length} of {events.length} events
              </small>
            </div>
          </div>

          {err ? (
            <p role="alert">{err}</p>
          ) : !data ? (
            <p className="muted">Loading…</p>
          ) : !visibleEvents.length ? (
            <p className="muted p-4 text-center">No matching activity events.</p>
          ) : (
            <div className="border border-slate-200 dark:border-slate-800 rounded-xl max-h-96 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
              {visibleEvents.map((e: any) => (
                <div
                  className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                  key={e.id}
                >
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <span className="uppercase tracking-wide font-semibold text-[10px] px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 shrink-0">
                      {e.category}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-medium shrink-0 ${
                        e.severity === "success"
                          ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                          : e.severity === "warning"
                            ? "bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300"
                            : e.severity === "error"
                              ? "bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300"
                              : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                      }`}
                    >
                      {e.severity || "info"}
                    </span>
                    <span className="truncate">
                      {e.summary}
                      {(e.details?.recipient_name || e.details?.phone) && (
                        <span className="muted">
                          {" · "}
                          {[e.details?.recipient_name, e.details?.phone]
                            .filter(Boolean)
                            .join(" (") +
                            (e.details?.recipient_name && e.details?.phone
                              ? ")"
                              : "")}
                        </span>
                      )}
                      {e.details?.features &&
                        " · " + e.details.features.join(", ")}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {(e.details?.message_text ||
                      e.details?.phone ||
                      e.details?.recipient_name) && (
                      <button
                        type="button"
                        onClick={() => setSelectedEvent(e)}
                        className="hk-btn-secondary !py-1 !px-2.5 text-[11px]"
                        title="View recipient and sent message"
                      >
                        View
                      </button>
                    )}
                    <span className="muted">{date(e.created_at)}</span>
                  </div>
                </div>
              ))}
            </div>
          )}

          <Modal
            open={Boolean(selectedEvent)}
            onClose={() => setSelectedEvent(null)}
            title="Message Activity Details"
            subtitle={selectedEvent ? selectedEvent.summary : ""}
            maxWidth="max-w-lg"
          >
            {selectedEvent && (
              <div className="space-y-4 text-sm">
                <div className="grid grid-cols-2 gap-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 p-3.5 border border-slate-200 dark:border-slate-800">
                  <div>
                    <div className="text-[11px] uppercase tracking-wide muted font-semibold">
                      Recipient Name
                    </div>
                    <div className="font-medium mt-0.5">
                      {selectedEvent.details?.recipient_name || "—"}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] uppercase tracking-wide muted font-semibold">
                      Mobile Number
                    </div>
                    <div className="font-mono font-medium mt-0.5">
                      {selectedEvent.details?.phone || "—"}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] uppercase tracking-wide muted font-semibold">
                      Status
                    </div>
                    <div className="mt-0.5">{selectedEvent.action || "—"}</div>
                  </div>
                  <div>
                    <div className="text-[11px] uppercase tracking-wide muted font-semibold">
                      Sent At
                    </div>
                    <div className="mt-0.5">{date(selectedEvent.created_at)}</div>
                  </div>
                </div>

                <div>
                  <div className="hk-label">Message Sent</div>
                  <div className="rounded-xl bg-[#e7f8ee] dark:bg-[#0f2c27] p-3.5 border border-[#25D366]/30 whitespace-pre-wrap text-sm">
                    {selectedEvent.details?.message_text ||
                      "No message text recorded."}
                  </div>
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => setSelectedEvent(null)}
                    className="hk-btn-secondary"
                  >
                    Close
                  </button>
                </div>
              </div>
            )}
          </Modal>
        </div>
      ) : (
        <>
          <div className="row flex-wrap">
            {!!cid && (
              <button className="hk-btn-secondary" onClick={() => change(0)}>
                <ArrowLeft size={16} />
                Campaigns
              </button>
            )}
            <div className="relative flex-1 min-w-[190px]">
              <Search className="absolute top-3 left-3 muted" size={15} />
              <input
                className="hk-input pl-9"
                type="search"
                placeholder={
                  cid
                    ? "Search names, phones or outcomes…"
                    : "Search campaigns or clients…"
                }
                value={q}
                onChange={(e) => {
                  query(cleanQuery(e.target.value));
                  go(1);
                }}
              />
            </div>
            {!cid && (
              <Select
                className="w-auto min-w-[145px]"
                value={campStatus}
                onChange={(v) => {
                  setCampStatus(v);
                  go(1);
                }}
                options={[
                  { value: "", label: "All statuses" },
                  { value: "active", label: "Active" },
                  { value: "draft", label: "Draft" },
                  { value: "paused", label: "Paused" },
                  { value: "completed", label: "Completed" },
                ]}
              />
            )}
          </div>
      {err ? (
        <p role="alert">{err}</p>
      ) : !data ? (
        <p className="muted">Loading…</p>
      ) : !cid ? (
        <>
          <div>
            {data.campaigns.map((x: any) => (
              <button
                className="result"
                key={x.id}
                onClick={() => change(x.id)}
              >
                <div className="flex-1">
                  <b>{x.name}</b> · {x.status}
                  <p className="muted text-xs">
                    {date(x.created_at)} · {x.eligible_contacts} recipients ·{" "}
                    {x.total_batches} batches · {x.confirmed_sent} sent
                  </p>
                </div>
                <ChevronRight size={17} />
              </button>
            ))}
            {!data.total && <p>No matching campaigns.</p>}
          </div>
        </>
      ) : (
        c && (
          <>
            <div className="grid grid-cols-1 lg:grid-cols-[1.25fr_1fr] gap-4 items-start">
              <div className="planCard min-w-0">
                <h2 className="font-semibold">
                  {c.name} · {c.status}
                </h2>
                <div className="text-xs mt-1">
                  {c.created_by} · {c.creator_email} · {date(c.created_at)}
                </div>
                <p>
                  {c.client_name} {c.campaign_type} · {c.audience} ·{" "}
                  {c.start_date} to {c.estimated_completion_date} ·{" "}
                  {c.daily_limit}/day {c.skip_weekends ? "· weekdays" : ""}
                </p>
                <p>
                  {c.total_contacts} contacts · {c.excluded_contacts} excluded ·{" "}
                  {c.completed_batches}/{c.total_batches} batches complete
                </p>
                <p>
                  {c.confirmed_sent} sent · {c.failed} failed ·{" "}
                  {c.pending_contacts} pending · {c.needs_review} to review ·{" "}
                  {c.skipped} skipped · {c.opted_out} opted out
                </p>
                <details>
                  <summary>Message · {c.message_version.template_name}</summary>
                  <p className="whitespace-pre-wrap break-words">
                    {c.message_version.body}
                    {c.message_version.include_opt_out
                      ? "\n" + c.message_version.opt_out_text
                      : ""}
                  </p>
                </details>
              </div>

              <div className="min-w-0">
                <div className="phoneMock mx-auto">
                  <div className="phoneStatus">
                    <span>WhatsApp Live</span>
                    <span>▮▮▮ ▰ 100%</span>
                  </div>
                  <div className="phoneHead row">
                    <span>WA</span>
                    <div className="truncate">
                      <b>{c.client_name || c.name || "Campaign"}</b>
                      <small>
                        {c.message_version?.template_name || "Sent Message"}
                      </small>
                    </div>
                  </div>
                  <div className="wall screen">
                    <div className="preview wall space-y-2">
                      <div className="bubble max-w-full overflow-hidden">
                        {c.message_version?.media_id &&
                        c.message_version?.media_mime?.startsWith("image/") ? (
                          <img
                            src={`/api/campaigns/media/${c.message_version.media_id}`}
                            alt={c.message_version.media_filename}
                            className="w-full max-h-40 object-cover rounded-lg mb-2"
                          />
                        ) : (
                          c.message_version?.media_filename && (
                            <b
                              className="block truncate max-w-full"
                              title={c.message_version.media_filename}
                            >
                              📎 {c.message_version.media_filename}
                            </b>
                          )
                        )}
                        <p>{c.message_version?.body || "No message text."}</p>
                        {c.message_version?.include_opt_out &&
                          c.message_version?.opt_out_text && (
                            <small>{c.message_version.opt_out_text}</small>
                          )}
                      </div>
                      {(c.message_version?.extra_messages || []).map(
                        (part: any, idx: number) =>
                          (part.text || "").trim() || part.media_id ? (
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
                              {part.text && <p>{part.text}</p>}
                            </div>
                          ) : null,
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>
            <select
              className="hk-input"
              value={batch}
              onChange={(e) => {
                filter(e.target.value);
                go(1);
              }}
            >
              <option value="">All {data.batches.length} batches</option>
              {data.batches.map((b: any) => (
                <option value={b.id} key={b.id}>
                  Day {b.day_number} · {b.planned_date} · {b.status} ·{" "}
                  {b.processed_contacts}/{b.total_contacts} processed
                </option>
              ))}
            </select>
            <div className="overflow-auto">
              <table className="dataTable w-full">
                <thead>
                  <tr>
                    <th>Recipient</th>
                    <th>Batch</th>
                    <th>Sender</th>
                    <th>Outcome</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((r: any) => (
                    <tr key={r.id}>
                      <td>
                        <b>{r.name || r.phone}</b>
                        <p>{r.name && r.phone}</p>
                        <details>
                          <summary>Details</summary>
                          <small>Consent · {r.consent_source}</small>
                          <p className="whitespace-pre-wrap break-words max-w-xs">
                            {r.rendered_message}
                          </p>
                          {r.error_reason || r.notes}
                        </details>
                      </td>
                      <td>
                        Day {r.batch_number}
                        <p>{r.planned_date}</p>
                      </td>
                      <td>
                        {r.sender_number || "—"}
                        <p>{r.processed_by}</p>
                      </td>
                      <td>
                        {r.status.replace(/_/g, " ")}
                        <p>{date(r.confirmed_at || r.processed_at)}</p>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!data.total && <p>No matching recipients.</p>}
            </div>
          </>
        )
      )}
      {data && (
        <div className="row justify-between">
          <button
            className="hk-btn-secondary"
            disabled={page <= 1}
            onClick={() => go(page - 1)}
          >
            Previous
          </button>
          <small>
            Page {page} · {data.total} results
          </small>
          <button
            className="hk-btn-secondary"
            disabled={page * (cid ? 50 : 20) >= data.total}
            onClick={() => go(page + 1)}
          >
            Next
          </button>
        </div>
      )}
        </>
      )}
    </div>
  );
}
export function TeamPage() {
  const [rows, set] = useState<Account[]>([]),
    [q, query] = useState(""),
    [mode, show] = useState(""),
    [id, select] = useState(0),
    [photo, profile] = useState(""),
    [busy, wait] = useState(false),
    [deleteTarget, setDeleteTarget] = useState<Account | null>(null),
    [tplTarget, setTplTarget] = useState<Account | null>(null),
    [allTemplates, setAllTemplates] = useState<
      {
        id: number;
        name: string;
        category: string;
        language: string;
        status: string;
        header?: string;
        body: string;
        footer?: string;
        link?: string;
        link_label?: string;
        include_opt_out?: boolean;
        opt_out_text?: string;
      }[]
    >([]),
    [tplSelected, setTplSelected] = useState<Set<number>>(new Set()),
    [tplSearch, setTplSearch] = useState(""),
    [tplCat, setTplCat] = useState("all"),
    [tplLoading, setTplLoading] = useState(false),
    [tplSaving, setTplSaving] = useState(false);

  const openAllocateTemplates = async (user: Account) => {
    setTplTarget(user);
    setTplSearch("");
    setTplCat("all");
    setTplLoading(true);
    try {
      const [list, assigned] = await Promise.all([
        api.get<typeof allTemplates>("/admin/templates"),
        api.get<{ template_ids: number[] }>(
          `/admin/users/${user.id}/templates`,
        ),
      ]);
      setAllTemplates(list);
      setTplSelected(new Set(assigned.template_ids || []));
    } catch (e: any) {
      notify(e.message || "Could not load templates.", "error");
    } finally {
      setTplLoading(false);
    }
  };

  const saveTemplateAllocation = async () => {
    if (!tplTarget || tplSaving) return;
    setTplSaving(true);
    try {
      await api.put(`/admin/users/${tplTarget.id}/templates`, {
        template_ids: Array.from(tplSelected),
      });
      notify(
        `Allocated ${tplSelected.size} template${tplSelected.size === 1 ? "" : "s"} to ${tplTarget.full_name}.`,
        "success",
      );
      setTplTarget(null);
    } catch (e: any) {
      notify(e.message || "Could not save template allocation.", "error");
    } finally {
      setTplSaving(false);
    }
  };
  const { notify } = useToast();
  const load = () =>
    api
      .get<Account[]>("/admin/users")
      .then(set)
      .catch((e) => notify(e.message, "error"));
  useEffect(() => {
    load();
  }, []);
  useLive(load, "team");
  useLive(load);
  const u = rows.find((x) => x.id === id);
  function open(action: string, key = 0) {
    select(key);
    profile("");
    show(action);
  }
  async function save(fn: () => Promise<any>, close = true, okMsg = "Changes saved.") {
    if (busy) return;
    wait(true);
    try {
      const res = await fn();
      if (close) show("");
      await load();
      if (res && typeof res.email_sent === "boolean") {
        notify(
          res.email_sent
            ? "Sub-admin created and login credentials emailed."
            : "Sub-admin created, but welcome email could not be sent.",
          res.email_sent ? "success" : "warning",
        );
      } else {
        notify(okMsg, "success");
      }
    } catch (e: any) {
      notify(e.message, "error");
      await load();
    } finally {
      wait(false);
    }
  }
  function image(file?: File) {
    if (!file) return;
    if (
      file.size > 2097152 ||
      !["image/jpeg", "image/png", "image/webp"].includes(file.type)
    )
      return notify("Choose a JPEG, PNG or WebP up to 2 MB.", "error");
    const reader = new FileReader();
    reader.onload = () => profile(String(reader.result));
    reader.readAsDataURL(file);
  }
  const [statusFilter, setStatusFilter] = useState("");
  const visible = rows.filter(
    (x) =>
      (!statusFilter || x.account_status === statusFilter) &&
      matches(q, x.name, x.full_name, x.email, x.mobile_number, x.account_status),
  );
  const url = "/admin/users/" + id;
  return (
    <div className="space-y-5">
      <div className="heading">
        <div>
          <h1>Team & access</h1>
          <p>Manage workspace access and review campaign activity.</p>
        </div>
        <button
          className="hk-btn-primary"
          onClick={() => open("Add sub-admin")}
        >
          <Plus size={16} />
          Add sub-admin
        </button>
      </div>
      <div className="hk-card p-4">
        <div className="row flex-wrap">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="absolute top-3 left-3 muted" size={15} />
            <input
              className="hk-input pl-9"
              type="search"
              value={q}
              onChange={(e) => query(cleanQuery(e.target.value))}
              placeholder="Search name, email, mobile or status…"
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
                { value: "active", label: "Active" },
                { value: "suspended", label: "Suspended" },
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
            All ({rows.length})
          </button>
          {["active", "suspended"].map((s) => (
            <button
              type="button"
              key={s}
              className={"pill " + (statusFilter === s ? "active" : "")}
              onClick={() => setStatusFilter(statusFilter === s ? "" : s)}
            >
              {s.charAt(0).toUpperCase() + s.slice(1)}{" "}
              <b>{rows.filter((x) => x.account_status === s).length}</b>
            </button>
          ))}
          <small className="muted ml-auto">
            {visible.length} of {rows.length} accounts
          </small>
        </div>
      </div>
      <div className="hk-card max-h-[calc(100vh-350px)] overflow-y-auto">
        {visible.map((x) => (
          <div className="teamRow" key={x.id}>
            <div className="row">
              {x.profile ? (
                <img className="avatar" src={x.profile} alt="" />
              ) : (
                <Avatar name={x.full_name} />
              )}
              <div>
                <b>{x.full_name}</b>
                <p className="muted text-xs">
                  {x.role === "super_admin"
                    ? "Super admin"
                    : x.name + " · Sub-admin"}
                </p>
              </div>
            </div>
            <div className="text-xs break-all">
              {x.email}
              <p className="muted">{x.mobile_number}</p>
            </div>
            <div>
              <span
                className={
                  "pill " + (x.account_status === "active" ? "green" : "red")
                }
              >
                {x.account_status}
              </span>
              <p className="muted text-xs">
                Last login · {date(x.last_login_at)}
              </p>
            </div>
            <div className="flex items-center gap-2 flex-nowrap md:justify-end">
              <button
                className="hk-btn-secondary px-3 py-1.5 text-xs whitespace-nowrap"
                onClick={() => open("Activity", x.id)}
              >
                Activity
              </button>
              {x.role !== "super_admin" && (
                <>
                  <button
                    type="button"
                    className="hk-btn-secondary px-3 py-1.5 text-xs whitespace-nowrap"
                    onClick={() => void openAllocateTemplates(x)}
                  >
                    <Files size={13} />
                    Templates
                  </button>
                  <button
                    className="hk-btn-primary px-3 py-1.5 text-xs whitespace-nowrap"
                    onClick={() => open("Access", x.id)}
                  >
                    Manage
                  </button>
                  <button
                    type="button"
                    className="hk-btn-secondary px-3 py-1.5 text-xs whitespace-nowrap text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
                    title="Delete sub-admin"
                    onClick={() => setDeleteTarget(x)}
                  >
                    <Trash2 size={13} />
                    Delete
                  </button>
                </>
              )}
            </div>
          </div>
        ))}
        {!visible.length && <p className="p-6 muted">No matching accounts.</p>}
      </div>
      <Modal
        open={!!mode}
        title={mode + (u ? " · " + u.full_name : "")}
        onClose={() => show("")}
        maxWidth={mode === "Activity" ? "max-w-4xl" : "max-w-2xl"}
      >
        {mode === "Activity" && u ? (
          <Activity user={u} />
        ) : mode === "Access" && u ? (
          <div className="space-y-4">
            <Switch
              label="Account enabled"
              on={u.account_status === "active"}
              disabled={busy}
              update={() =>
                save(
                  () =>
                    api.put(url + "/status", {
                      account_status:
                        u.account_status === "active" ? "suspended" : "active",
                    }),
                  false,
                )
              }
            />
            <p className="hk-label accent">Feature access</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {Object.entries(titles).map(([k, v]) => (
                <Switch
                  key={k}
                  on={u.features.includes(k)}
                  label={v}
                  disabled={busy}
                  update={() =>
                    save(
                      () =>
                        api.put(url + "/features", {
                          features: u.features.includes(k)
                            ? u.features.filter((x) => x !== k)
                            : [...u.features, k],
                          revision: u.revision,
                        }),
                      false,
                    )
                  }
                />
              ))}
            </div>
            <p className="muted text-xs">
              Inbox access includes direct replies on linked devices. To build
              campaigns, allow Contacts. To send batches, allow WhatsApp and
              Daily batches. Reports include recipient details. Suspending an
              account signs out all its sessions.
            </p>
            <button
              className="hk-btn-secondary"
              onClick={() => open("Reset password", id)}
            >
              Reset password
            </button>
          </div>
        ) : (
          <form
            className="space-y-5"
            onSubmit={(e) => {
              e.preventDefault();
              const d = Object.fromEntries(new FormData(e.currentTarget));
              if (!id) {
                const emailRes = validateEmail(String(d.email || ""), true);
                if (!emailRes.valid) {
                  notify(emailRes.error || "Enter a valid email address.", "error");
                  return;
                }
                const mobile = String(d.mobile_number || "").trim();
                if (!/^\d{10}$/.test(mobile)) {
                  notify(
                    "Enter a valid 10-digit mobile number without country code.",
                    "error",
                  );
                  return;
                }
                d.email = emailRes.value;
                d.mobile_number = mobile;
              }
              save(() =>
                id
                  ? api.put(url + "/password", d)
                  : api.post("/admin/users", { ...d, profile: photo }),
              );
            }}
          >
            {!id && (
              <>
                <p className="hk-label accent">Profile details</p>
                <div className="grid gap-4 sm:grid-cols-2">
                  <label>
                    Name
                    <input
                      className="hk-input mt-1"
                      placeholder="Display name"
                      name="name"
                      required
                      maxLength={80}
                    />
                  </label>
                  <label>
                    Profile
                    <div
                      className="uploadBox"
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => {
                        e.preventDefault();
                        image(e.dataTransfer.files[0]);
                      }}
                    >
                      {photo ? (
                        <img
                          src={photo}
                          className="avatar"
                          alt="Profile preview"
                        />
                      ) : (
                        <Upload size={20} />
                      )}
                      <span>
                        {photo ? "Replace photo" : "Click or drop a photo"}
                        <small className="block muted">
                          PNG, JPG, WebP · 2 MB
                        </small>
                      </span>
                      <input
                        type="file"
                        className="sr-only"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={(e) => image(e.target.files?.[0])}
                      />
                    </div>
                  </label>
                </div>
                <p className="hk-label accent">Sub-admin credentials</p>
                <div className="grid gap-4 sm:grid-cols-2">
                  <label>
                    Full name
                    <input
                      name="full_name"
                      className="hk-input mt-1"
                      required
                      maxLength={120}
                    />
                  </label>
                  <label>
                    Email ID
                    <input
                      type="email"
                      name="email"
                      className="hk-input mt-1"
                      placeholder="name@company.com"
                      pattern="[^\s@]+@[^\s@]+\.[^\s@]{2,}"
                      title="Enter a valid email address"
                      autoComplete="off"
                      required
                    />
                  </label>
                  <label>
                    Mobile number
                    <input
                      type="tel"
                      inputMode="numeric"
                      className="hk-input mt-1"
                      placeholder="10-digit mobile number"
                      name="mobile_number"
                      maxLength={10}
                      pattern="\d{10}"
                      title="Enter a 10-digit mobile number without country code"
                      onInput={(e) => {
                        e.currentTarget.value = e.currentTarget.value
                          .replace(/\D/g, "")
                          .slice(0, 10);
                      }}
                      required
                    />
                  </label>
                </div>
              </>
            )}
            <PasswordField />
            <div className="row justify-end">
              <button
                className="hk-btn-secondary"
                type="button"
                onClick={() => show("")}
              >
                Cancel
              </button>
              <button disabled={busy} className="hk-btn-primary">
                {mode}
              </button>
            </div>
          </form>
        )}
      </Modal>
      <Modal
        open={Boolean(tplTarget)}
        onClose={() => setTplTarget(null)}
        title={`Allocate Templates${tplTarget ? ` · ${tplTarget.full_name}` : ""}`}
        subtitle="Click any template card to select or deselect which templates this sub-admin can use."
        maxWidth="max-w-5xl"
      >
        {(() => {
          const visibleTpls = allTemplates.filter(
            (t) =>
              (tplCat === "all" || t.category === tplCat) &&
              matches(tplSearch, t.name, t.category, t.body),
          );
          const allVisibleChecked =
            visibleTpls.length > 0 &&
            visibleTpls.every((t) => tplSelected.has(t.id));
          return (
            <div className="space-y-4">
              <div className="flex flex-wrap gap-2">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="absolute top-3 left-3 muted" size={15} />
                  <input
                    type="search"
                    className="hk-input pl-9"
                    placeholder="Search templates by name or message…"
                    value={tplSearch}
                    onChange={(e) => setTplSearch(cleanQuery(e.target.value))}
                  />
                </div>
                <Select
                  className="w-auto min-w-[145px]"
                  value={tplCat}
                  onChange={setTplCat}
                  options={[
                    { value: "all", label: "All categories" },
                    { value: "Marketing", label: "Marketing" },
                    { value: "Utility", label: "Utility" },
                    { value: "Authentication", label: "Authentication" },
                    { value: "Custom", label: "Custom" },
                  ]}
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <label className="inline-flex items-center gap-2 cursor-pointer font-medium">
                  <input
                    type="checkbox"
                    checked={allVisibleChecked}
                    disabled={!visibleTpls.length}
                    onChange={(e) => {
                      const add = e.target.checked;
                      setTplSelected((prev) => {
                        const next = new Set(prev);
                        visibleTpls.forEach((t) =>
                          add ? next.add(t.id) : next.delete(t.id),
                        );
                        return next;
                      });
                    }}
                  />
                  <span>
                    {allVisibleChecked ? "Deselect visible" : "Select visible"}{" "}
                    ({visibleTpls.length})
                  </span>
                </label>
                <div className="flex items-center gap-3">
                  <span className="font-medium text-[#075E54] dark:text-[#25D366]">
                    {tplSelected.size} of {allTemplates.length} assigned
                  </span>
                  {tplSelected.size > 0 && (
                    <button
                      type="button"
                      className="text-red-500 hover:underline font-medium"
                      onClick={() => setTplSelected(new Set())}
                    >
                      Clear all
                    </button>
                  )}
                </div>
              </div>

              <div className="max-h-[56vh] overflow-y-auto pr-1">
                {tplLoading ? (
                  <p className="p-8 text-center text-sm muted">
                    Loading templates…
                  </p>
                ) : !visibleTpls.length ? (
                  <p className="p-8 text-center text-sm muted">
                    No matching templates.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                    {visibleTpls.map((t) => {
                      const checked = tplSelected.has(t.id);
                      return (
                        <div
                          key={t.id}
                          role="checkbox"
                          aria-checked={checked}
                          tabIndex={0}
                          onClick={() => {
                            setTplSelected((prev) => {
                              const next = new Set(prev);
                              if (next.has(t.id)) next.delete(t.id);
                              else next.add(t.id);
                              return next;
                            });
                          }}
                          onKeyDown={(e) => {
                            if (e.key === " " || e.key === "Enter") {
                              e.preventDefault();
                              setTplSelected((prev) => {
                                const next = new Set(prev);
                                if (next.has(t.id)) next.delete(t.id);
                                else next.add(t.id);
                                return next;
                              });
                            }
                          }}
                          className={`hk-card p-3.5 flex flex-col gap-3 cursor-pointer transition select-none ${
                            checked
                              ? "border-[#128C7E] ring-2 ring-[#128C7E]/25 bg-emerald-50/20 dark:bg-emerald-950/15"
                              : "hover:border-slate-300 dark:hover:border-slate-700"
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-start gap-2 min-w-0">
                              <input
                                type="checkbox"
                                className="mt-1 shrink-0 pointer-events-none"
                                checked={checked}
                                readOnly
                              />
                              <div className="min-w-0">
                                <div className="text-sm font-semibold truncate">
                                  {t.name}
                                </div>
                                <div className="flex items-center gap-1.5 mt-1">
                                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-medium">
                                    {t.category}
                                  </span>
                                  <span className="text-[10px] text-slate-400">
                                    {t.language}
                                  </span>
                                </div>
                              </div>
                            </div>
                            <span
                              className={`text-[10px] px-2 py-0.5 rounded-full font-medium shrink-0 ${
                                t.status === "Ready"
                                  ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                                  : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                              }`}
                            >
                              {t.status}
                            </span>
                          </div>

                          <div className="preview wall flex-1">
                            <div className="bubble">
                              {t.header && <b>{t.header}</b>}
                              <p className="text-xs whitespace-pre-wrap">
                                {t.body}
                              </p>
                              {t.footer && <small>{t.footer}</small>}
                              {t.include_opt_out && t.opt_out_text && (
                                <small>{t.opt_out_text}</small>
                              )}
                            </div>
                            {t.link && (
                              <div className="linkBtn pointer-events-none">
                                {t.link_label || "Open link"}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setTplTarget(null)}
                  className="hk-btn-secondary"
                  disabled={tplSaving}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void saveTemplateAllocation()}
                  className="hk-btn-primary"
                  disabled={tplSaving || tplLoading}
                >
                  {tplSaving ? "Saving…" : `Save Allocation (${tplSelected.size})`}
                </button>
              </div>
            </div>
          );
        })()}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={async () => {
          if (!deleteTarget) return;
          const target = deleteTarget;
          setDeleteTarget(null);
          await save(
            () => api.del("/admin/users/" + target.id),
            false,
            `Deleted sub-admin ${target.full_name}.`,
          );
        }}
        title="Delete sub-admin"
        description={`Are you sure you want to permanently delete ${deleteTarget?.full_name} (${deleteTarget?.email})? All active sessions for this account will be revoked.`}
        confirmLabel="Delete"
        danger
        loading={busy}
      />
    </div>
  );
}
