import { useLive } from "../services/live";
import { cleanQuery } from "../services/search";
import { useEffect, useState } from "react";
import { Select } from "../components/ui/Select";
import {
  CheckCircle2,
  LayoutGrid,
  List,
  Plus,
  Search,
  Download,
  Copy,
  Pencil,
  Trash2,
  ExternalLink,
  Tags,
  Filter,
} from "lucide-react";
import { MessageTemplate as Template } from "../types";
import { api } from "../services/api";
import { ConfirmDialog, Modal } from "../components/ui/Modal";
import { useToast } from "../components/ui/Toast";
const blank = {
  id: 0,
  name: "",
  category: "Utility",
  language: "EN",
  header: "",
  body: "",
  footer: "",
  status: "Ready",
  link: "",
  link_label: "",
  include_opt_out: false,
  opt_out_text: "Reply STOP to opt out of future messages.",
};
type Draft = typeof blank;
const categories = ["Marketing", "Utility", "Authentication", "Custom"],
  statuses = ["Ready", "Draft", "Archived"];
const colors: Record<string, string> = {
  Marketing: "blue",
  Utility: "purple",
  Authentication: "amber",
  Ready: "green",
  Draft: "amber",
  Archived: "red",
};
const variables = ["name", "phone", "company", "city"];
function Preview({ item: t }: { item: Draft }) {
  return (
    <div className="preview wall">
      <div className="bubble">
        {t.header && <b>{t.header}</b>}
        <p>{t.body || "Your message will appear here."}</p>
        {t.footer && <small>{t.footer}</small>}
        {t.include_opt_out && <small>{t.opt_out_text}</small>}
      </div>
      {t.link && (
        <a
          className="linkBtn"
          href={t.link.startsWith("https://") ? t.link : undefined}
          target="_blank"
          rel="noreferrer"
        >
          <ExternalLink size={13} />
          {t.link_label || "Open link"}
        </a>
      )}
    </div>
  );
}
export function TemplatesPage() {
  const [rows, set] = useState<Template[]>([]),
    [edit, show] = useState<Draft | null>(null),
    [list, view] = useState(false),
    [q, query] = useState(""),
    [cat, category] = useState(""),
    [state, status] = useState(""),
    [size, limit] = useState(12),
    [page, go] = useState(1),
    [busy, wait] = useState(false),
    [deleteTarget, setDeleteTarget] = useState<Template | null>(null);
  const { notify } = useToast();
  const reload = () =>
    api
      .get<Template[]>("/templates")
      .then(set)
      .catch((e) => notify(e.message, "error"));
  useEffect(() => {
    reload();
    const find = () => {
      let val = sessionStorage.getItem("find-templates");
      if (val) {
        query(val);
        category("");
        status("");
        sessionStorage.removeItem("find-templates");
      }
    };
    find();
    window.addEventListener("find-templates", find);
    return () => window.removeEventListener("find-templates", find);
  }, []);
  useEffect(() => go(1), [q, cat, state, size]);
  useLive(reload);
  const filtered = rows.filter(
    (t) =>
      (!cat || t.category === cat) &&
      (!state || t.status === state) &&
      [t.name, t.body, t.header, t.footer, t.category, t.status, t.language]
        .join(" ")
        .toLowerCase()
        .includes(q.trim().toLowerCase()),
  );
  const pages = Math.max(1, Math.ceil(filtered.length / size));
  const change = (key: string, v: string | boolean) =>
    show((t) => t && { ...t, [key]: v });
  function download(data: Template[]) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
    );
    a.download = "templates.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  async function save(call: () => Promise<unknown>) {
    wait(true);
    try {
      await call();
      show(null);
      await reload();
      go(1);
      notify("Template library updated.", "success");
    } catch (e: any) {
      notify(e.message, "error");
    } finally {
      wait(false);
    }
  }
  return (
    <div className="space-y-5">
      <div className="heading">
        <div>
          <h1>WhatsApp templates</h1>
          <p>Design reusable messages for campaigns and one-to-one chats.</p>
        </div>
        <div className="row flex-wrap">
          <div className="segments">
            <button
              title="Grid view"
              className={!list ? "active" : ""}
              onClick={() => view(false)}
            >
              <LayoutGrid size={16} />
            </button>
            <button
              title="List view"
              className={list ? "active" : ""}
              onClick={() => view(true)}
            >
              <List size={16} />
            </button>
          </div>
          <button
            className="hk-btn-secondary"
            disabled={!filtered.length}
            onClick={() => download(filtered)}
          >
            <Download size={15} />
            Export {filtered.length}
          </button>
          <button className="hk-btn-primary" onClick={() => show(blank)}>
            <Plus size={16} />
            Add template
          </button>
        </div>
      </div>
      <div className="hk-card p-4">
        <div className="row flex-wrap">
          <div className="relative flex-1 min-w-[190px]">
            <Search className="absolute top-3 left-3 muted" size={15} />
            <input
              className="hk-input pl-9"
              type="search"
              placeholder="Search by name or message…"
              value={q}
              onChange={(e) => query(cleanQuery(e.target.value))}
            />
          </div>
          <div className="row muted">
            <Tags size={16} />
            <Select
              className="w-auto min-w-[150px]"
              value={cat}
              onChange={category}
              options={[
                { value: "", label: "All categories" },
                ...categories.map((c) => ({ value: c, label: c })),
              ]}
            />
          </div>
          <div className="row muted">
            <Filter size={16} />
            <Select
              className="w-auto min-w-[140px]"
              value={state}
              onChange={status}
              options={[
                { value: "", label: "All statuses" },
                ...statuses.map((c) => ({ value: c, label: c })),
              ]}
            />
          </div>
          <Select
            className="w-auto min-w-[115px]"
            aria-label="Items per page"
            value={String(size)}
            onChange={(val) => limit(+val)}
            options={[6, 12, 24, 48].map((n) => ({
              value: String(n),
              label: `Show ${n}`,
            }))}
          />
        </div>
        <div className="row quick flex-wrap">
          <button
            className={"pill " + (!cat && !state ? "active" : "")}
            onClick={() => {
              status("");
              category("");
              query("");
            }}
          >
            All ({rows.length})
          </button>
          {[...categories, ...statuses].map((c) => (
            <button
              key={c}
              className={
                "pill " +
                (cat === c || state === c ? "active" : "")
              }
              onClick={() => {
                if (categories.includes(c)) category(c === cat ? "" : c);
                else status(state === c ? "" : c);
              }}
            >
              {c}{" "}
              <b>
                {rows.filter((t) => t.category === c || t.status === c).length}
              </b>
            </button>
          ))}
          <small className="muted ml-auto">
            {filtered.length} of {rows.length} templates
          </small>
        </div>
      </div>
      <div className={(list ? "space-y-3" : "templateGrid") + " max-h-[calc(100vh-340px)] overflow-y-auto pr-1"}>
        {filtered
          .slice(
            (Math.min(page, pages) - 1) * size,
            Math.min(page, pages) * size,
          )
          .map((t) =>
            list ? (
              <article
                className="hk-card p-4 sm:px-5 sm:py-4 grid grid-cols-1 lg:grid-cols-[240px_105px_1fr_auto] items-center gap-3 sm:gap-4 hover:border-[#128C7E]/40 transition"
                key={t.id}
              >
                <div className="min-w-0">
                  <h3 className="font-semibold text-sm truncate">{t.name}</h3>
                  <div className="flex items-center gap-2 mt-1.5">
                    <span className={"pill " + colors[t.category]}>
                      {t.category}
                    </span>
                    <small className="muted">{t.language}</small>
                  </div>
                </div>

                <div className="flex items-center">
                  <span className={"pill " + colors[t.status]}>
                    {t.status === "Ready" && <CheckCircle2 size={13} />}
                    {t.status}
                  </span>
                </div>

                <div className="min-w-0">
                  {t.header && (
                    <div className="text-xs font-semibold text-slate-700 dark:text-slate-200 truncate mb-0.5">
                      {t.header}
                    </div>
                  )}
                  <p className="muted text-xs line-clamp-2 leading-relaxed">
                    {t.body}
                  </p>
                </div>

                <footer className="flex items-center justify-between lg:justify-end gap-1.5 pt-2 lg:pt-0 border-t lg:border-t-0 border-slate-100 dark:border-slate-800 shrink-0">
                  <small className="muted mr-2">
                    {t.variables_used.length}{" "}
                    {t.variables_used.length === 1 ? "variable" : "variables"}
                  </small>
                  <button
                    className="icon"
                    title="Export template"
                    onClick={() => download([t])}
                  >
                    <Download size={16} />
                  </button>
                  <button
                    className="icon"
                    title="Duplicate"
                    onClick={() =>
                      save(() => api.post("/templates/" + t.id + "/duplicate"))
                    }
                  >
                    <Copy size={16} />
                  </button>
                  <button
                    className="icon"
                    title="Edit template"
                    onClick={() => show(t)}
                  >
                    <Pencil size={16} />
                  </button>
                  <button
                    className="icon danger"
                    title="Delete template"
                    onClick={() => setDeleteTarget(t)}
                  >
                    <Trash2 size={16} />
                  </button>
                </footer>
              </article>
            ) : (
              <article className="hk-card template" key={t.id}>
                <div className="row items-start justify-between">
                  <div className="min-w-0">
                    <h3 className="font-semibold truncate">{t.name}</h3>
                    <div className="row mt-2">
                      <span className={"pill " + colors[t.category]}>
                        {t.category}
                      </span>
                      <small className="muted">{t.language}</small>
                    </div>
                  </div>
                  <span className={"pill " + colors[t.status]}>
                    {t.status === "Ready" && <CheckCircle2 size={13} />}
                    {t.status}
                  </span>
                </div>
                <div className="tplCenter">
                  <Preview item={t} />
                </div>
                <footer className="row">
                  <small className="muted mr-auto">
                    {t.variables_used.length}{" "}
                    {t.variables_used.length === 1 ? "variable" : "variables"}
                  </small>
                  <button
                    className="icon"
                    title="Export template"
                    onClick={() => download([t])}
                  >
                    <Download size={16} />
                  </button>
                  <button
                    className="icon"
                    title="Duplicate"
                    onClick={() =>
                      save(() => api.post("/templates/" + t.id + "/duplicate"))
                    }
                  >
                    <Copy size={16} />
                  </button>
                  <button
                    className="icon"
                    title="Edit template"
                    onClick={() => show(t)}
                  >
                    <Pencil size={16} />
                  </button>
                  <button
                    className="icon danger"
                    title="Delete template"
                    onClick={() => setDeleteTarget(t)}
                  >
                    <Trash2 size={16} />
                  </button>
                </footer>
              </article>
            ),
          )}
      </div>
      {!filtered.length && (
        <p className="hk-card muted p-10 text-center">No matching templates.</p>
      )}
      {pages > 1 && (
        <div className="row justify-end">
          <button
            className="hk-btn-secondary"
            disabled={page <= 1}
            onClick={() => go(page - 1)}
          >
            Previous
          </button>
          {Math.min(page, pages)} / {pages}
          <button
            className="hk-btn-secondary"
            disabled={page >= pages}
            onClick={() => go(page + 1)}
          >
            Next
          </button>
        </div>
      )}
      <Modal
        title={edit?.id ? "Edit template" : "Add template"}
        open={!!edit}
        maxWidth="max-w-4xl"
        onClose={() => show(null)}
      >
        {edit && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const invalid = Array.from(
                edit.body.matchAll(/\{\{(.*?)\}\}/g),
              ).some((m) => !variables.includes(m[1].trim().toLowerCase()));
              if (invalid)
                return notify(
                  "Use the named variables below the message.",
                  "error",
                );
              save(() =>
                edit.id
                  ? api.put("/templates/" + edit.id, edit)
                  : api.post("/templates", edit),
              );
            }}
          >
            <div className="grid gap-6 md:grid-cols-[1fr_290px]">
              <div className="space-y-3">
                <label className="block">
                  Template name
                  <input
                    className="hk-input mt-1"
                    maxLength={120}
                    required
                    value={edit.name}
                    onChange={(e) => change("name", e.target.value)}
                    placeholder="order_update"
                  />
                </label>
                <div className="grid sm:grid-cols-3 gap-2">
                  {(["category", "language", "status"] as const).map((k) => {
                    const list =
                      k === "category"
                        ? categories
                        : k === "status"
                          ? statuses
                          : ["EN", "HI", "GU", "ES", "FR", "AR", "PT"];
                    return (
                      <div className="capitalize" key={k}>
                        <span className="block mb-1">{k}</span>
                        <Select
                          value={edit[k]}
                          onChange={(val) => change(k, val)}
                          options={list.map((c) => ({ value: c, label: c }))}
                        />
                      </div>
                    );
                  })}
                </div>
                <input
                  className="hk-input"
                  aria-label="Header"
                  placeholder="Header (optional)"
                  value={edit.header}
                  maxLength={100}
                  onChange={(e) => change("header", e.target.value)}
                />
                <textarea
                  className="hk-input"
                  required
                  rows={5}
                  aria-label="Message"
                  maxLength={3000}
                  placeholder="Write your message…"
                  value={edit.body}
                  onChange={(e) => change("body", e.target.value)}
                />
                <div className="row flex-wrap">
                  {variables.map((v) => (
                    <button
                      key={v}
                      type="button"
                      className="pill green"
                      onClick={() =>
                        change("body", edit.body + "{{" + v + "}}")
                      }
                    >
                      {"{{" + v + "}}"}
                    </button>
                  ))}
                </div>
                <input
                  className="hk-input"
                  aria-label="Footer"
                  maxLength={160}
                  value={edit.footer}
                  placeholder="Footer (optional)"
                  onChange={(e) => change("footer", e.target.value)}
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    className="hk-input"
                    maxLength={40}
                    value={edit.link_label}
                    placeholder="Link label"
                    onChange={(e) => change("link_label", e.target.value)}
                  />
                  <input
                    className="hk-input"
                    type="url"
                    required={!!edit.link_label}
                    placeholder="https://…"
                    pattern="https://.+"
                    value={edit.link}
                    onChange={(e) => change("link", e.target.value)}
                  />
                </div>
                <label className="row">
                  <input
                    type="checkbox"
                    checked={edit.include_opt_out}
                    onChange={(e) =>
                      change("include_opt_out", e.target.checked)
                    }
                  />
                  Include opt-out instructions
                </label>
                {edit.include_opt_out && (
                  <input
                    required
                    className="hk-input"
                    value={edit.opt_out_text}
                    onChange={(e) => change("opt_out_text", e.target.value)}
                  />
                )}
              </div>
              <div className="space-y-3">
                <div className="hk-label text-center">Live message preview</div>
                <div className="phoneMock">
                  <div className="phoneStatus">
                    <span>WhatsApp Live</span>
                    <span>▮▮▮ ▰ 100%</span>
                  </div>
                  <div className="phoneHead row">
                    <span>WA</span>
                    <div className="truncate">
                      <b>{edit.name || "my_template_name"}</b>
                      <small>Template Preview</small>
                    </div>
                  </div>
                  <div className="wall screen">
                    <Preview item={edit} />
                  </div>
                </div>
                <p className="muted text-xs leading-relaxed">
                  Local templates use WhatsApp text formatting. Links appear in
                  the message. Ready templates are available in your inbox and
                  campaigns.
                </p>
              </div>
            </div>
            <div className="row justify-end mt-5">
              <button
                className="hk-btn-secondary"
                type="button"
                onClick={() => show(null)}
              >
                Cancel
              </button>
              <button disabled={busy} className="hk-btn-primary">
                Save template
              </button>
            </div>
          </form>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={async () => {
          if (!deleteTarget) return;
          const target = deleteTarget;
          setDeleteTarget(null);
          await save(() => api.del("/templates/" + target.id));
        }}
        title="Delete Template"
        description={`Are you sure you want to delete "${deleteTarget?.name}"?`}
        confirmLabel="Delete"
        danger
        loading={busy}
      />
    </div>
  );
}
