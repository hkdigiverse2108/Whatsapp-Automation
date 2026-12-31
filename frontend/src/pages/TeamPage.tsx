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
} from "lucide-react";
import { Select } from "../components/ui/Select";
import { Account } from "../types";
import { api, formatDateTime as date } from "../services/api";
import { cleanQuery, matches } from "../services/search";
import { useToast } from "../components/ui/Toast";
import { Modal } from "../components/ui/Modal";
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
  }, [user.id, q, page, cid, batch, tick]);
  const c = data?.campaign;
  return (
    <div className="space-y-4">
      <div className="row flex-wrap">
        {!!cid && (
          <button className="hk-btn-secondary" onClick={() => change(0)}>
            <ArrowLeft size={16} />
            Campaigns
          </button>
        )}
        <input
          className="hk-input flex-1 min-w-[190px]"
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
            <div className="planCard">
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
      {data?.events && (
        <>
          <h3 className="font-semibold">Recent activity</h3>
          {data.events.map((e: any) => (
            <div className="row justify-between text-xs" key={e.id}>
              <span>
                {e.summary}
                {e.details?.features && " · " + e.details.features.join(", ")}
              </span>
              <span className="muted">{date(e.created_at)}</span>
            </div>
          ))}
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
    [busy, wait] = useState(false);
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
  async function save(fn: () => Promise<unknown>, close = true) {
    if (busy) return;
    wait(true);
    try {
      await fn();
      if (close) show("");
      await load();
      notify("Changes saved.", "success");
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
      <div className="hk-card">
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
            <div className="row flex-wrap">
              <button
                className="hk-btn-secondary"
                onClick={() => open("Activity", x.id)}
              >
                Activity
              </button>
              {x.role !== "super_admin" && (
                <button
                  className="hk-btn-primary"
                  onClick={() => open("Access", x.id)}
                >
                  Manage
                </button>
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
                const email = String(d.email || "").trim().toLowerCase();
                if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
                  notify("Enter a valid email address.", "error");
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
                d.email = email;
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
    </div>
  );
}
