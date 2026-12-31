import { useLive } from "../services/live";
import { cleanQuery, matches } from "../services/search";
import { Avatar } from "../layouts/AppLayout";
import { MessageSquare, Folder, Smartphone, UserPlus } from "lucide-react";
import React, { useCallback, useEffect, useState } from "react";
import { Select } from "../components/ui/Select";
import { DatePicker } from "../components/ui/DatePicker";
import {
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FolderPlus,
  History,
  Pencil,
  Plus,
  Search,
  ShieldBan,
  Trash2,
  Upload,
} from "lucide-react";
import { api, downloadUrl, formatDateTime } from "../services/api";
import {
  validateCountryCode,
  validateEmail,
  validatePhone,
} from "../services/validation";
import { Contact, ContactGroup } from "../types";
import { StatusBadge } from "../components/ui/StatusBadge";
import { ConfirmDialog, Modal } from "../components/ui/Modal";
import { EmptyState } from "../components/ui/EmptyState";
import { useToast } from "../components/ui/Toast";

interface ContactsPageProps {}

interface UploadPreview {
  filename: string;
  headers: string[];
  suggested_mapping: Record<string, string>;
  total_rows: number;
  preview_rows: Record<string, string>[];
}

interface ImportSummary {
  import_id: number;
  filename: string;
  total_rows: number;
  valid_contacts: number;
  invalid_contacts: number;
  duplicate_contacts: number;
  eligible_contacts: number;
  excluded_contacts: number;
  rejected_file: string | null;
  group_name: string | null;
}

const STANDARD_FIELDS = [
  { key: "name", label: "Name" },
  { key: "phone", label: "Phone *" },
  { key: "country_code", label: "Country Code" },
  { key: "company", label: "Company" },
  { key: "email", label: "Email" },
  { key: "city", label: "City" },
  { key: "consent_status", label: "Consent Status *" },
  { key: "consent_date", label: "Consent Date" },
  { key: "consent_source", label: "Consent Source *" },
  { key: "notes", label: "Notes" },
];

export const ContactsPage: React.FC<ContactsPageProps> = () => {
  const { notify } = useToast();
  const [tab, setTab] = useState<"contacts" | "groups" | "history">("contacts");
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [consentFilter, setConsentFilter] = useState("all");
  const [groupFilter, setGroupFilter] = useState<string>("all");
  const [groups, setGroups] = useState<ContactGroup[]>([]);
  const [history, setHistory] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  // Modals
  const [importOpen, setImportOpen] = useState(false);
  const [importSource, setImportSource] = useState<"file" | "gsheet">("file");
  const [gsheetUrl, setGsheetUrl] = useState("");
  const [gsheetFetching, setGsheetFetching] = useState(false);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<UploadPreview | null>(null);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [importGroup, setImportGroup] = useState("");
  const [importSummary, setImportSummary] = useState<ImportSummary | null>(
    null,
  );
  const [importing, setImporting] = useState(false);

  // WhatsApp contacts modal
  const [waOpen, setWaOpen] = useState(false);
  const [waLoading, setWaLoading] = useState(false);
  const [waSaving, setWaSaving] = useState(false);
  const [waContacts, setWaContacts] = useState<
    { id: string; name: string; phone: string }[]
  >([]);
  const [waQuery, setWaQuery] = useState("");
  const [waSelected, setWaSelected] = useState<Set<string>>(new Set());
  const [waGroupId, setWaGroupId] = useState("");
  const [waConsent, setWaConsent] = useState<"opted_in" | "pending">(
    "opted_in",
  );

  const openWaContacts = async () => {
    setWaOpen(true);
    setWaQuery("");
    setWaSelected(new Set());
    setWaGroupId("");
    setWaLoading(true);
    try {
      const list = await api.get<{ id: string; name: string; phone: string }[]>(
        "/whatsapp/contacts",
      );
      const seen = new Set<string>();
      const clean = list.filter((c) => {
        const p = (c.phone || "").trim();
        if (!p || seen.has(p)) return false;
        seen.add(p);
        return true;
      });
      setWaContacts(clean);
    } catch (e: any) {
      setWaContacts([]);
      notify(e.message || "Could not load WhatsApp contacts.", "error");
    } finally {
      setWaLoading(false);
    }
  };

  const visibleWaContacts = waContacts.filter((c) =>
    matches(waQuery, c.name, c.phone),
  );
  const allVisibleWaSelected =
    visibleWaContacts.length > 0 &&
    visibleWaContacts.every((c) => waSelected.has(c.phone));

  const submitWaContacts = async () => {
    const picked = waContacts.filter((c) => waSelected.has(c.phone));
    if (!picked.length || waSaving) return;
    setWaSaving(true);
    try {
      const res = await api.post<{
        added: number;
        duplicates: number;
      }>("/contacts/whatsapp-import", {
        contacts: picked.map((c) => ({ name: c.name, phone: c.phone })),
        group_id: waGroupId ? Number(waGroupId) : null,
        consent_status: waConsent,
        consent_source: "WhatsApp directory",
      });
      notify(
        `Added ${res.added} contact${res.added === 1 ? "" : "s"}${res.duplicates ? ` (${res.duplicates} already existed)` : ""}.`,
        "success",
      );
      setWaOpen(false);
      fetchAux();
      fetchContacts();
    } catch (e: any) {
      notify(e.message, "error");
    } finally {
      setWaSaving(false);
    }
  };

  const [editModal, setEditModal] = useState<{
    open: boolean;
    contact: Contact | null;
  }>({
    open: false,
    contact: null,
  });
  const [formErrors, setFormErrors] = useState<{
    phone?: string;
    country_code?: string;
    email?: string;
  }>({});
  const [country, cc] = useState("+91");
  useEffect(() => {
    api
      .get<{ default_country_code: string }>("/settings")
      .then((s) => cc(s.default_country_code))
      .catch(() => {});
  }, []);
  const [chosen, choose] = useState<number[]>([]),
    [membership, setMembership] = useState<number[]>([]),
    [target, targetGroup] = useState("");
  const seq = React.useRef(0);
  useEffect(() => {
    const find = () => {
      let val = sessionStorage.getItem("find-contacts");
      if (val) {
        setSearch(val);
        setTab("contacts");
        setGroupFilter("all");
        setConsentFilter("all");
        setPage(1);
        sessionStorage.removeItem("find-contacts");
      }
    };
    find();
    window.addEventListener("find-contacts", find);
    return () => window.removeEventListener("find-contacts", find);
  }, []);
  const [form, setForm] = useState({
    name: "",
    phone: "",
    country_code: "+91",
    company: "",
    email: "",
    city: "",
    consent_status: "pending",
    consent_date: "",
    consent_source: "",
    notes: "",
    tags: "",
  });
  const [deleteTarget, setDeleteTarget] = useState<Contact | null>(null);
  const [groupModal, setGroupModal] = useState(false);
  const [deleteGroupTarget, setDeleteGroupTarget] = useState<{
    id: number;
    name: string;
  } | null>(null);
  const [newGroupName, setNewGroupName] = useState("");
  const [newGroupDesc, setNewGroupDesc] = useState("");

  const fetchContacts = useCallback(
    async (background = false) => {
      const request = ++seq.current;
      if (!background) setLoading(true);
      try {
        const qs = new URLSearchParams({
          page: String(page),
          page_size: "25",
          search,
          consent_status: consentFilter,
        });
        if (groupFilter !== "all") qs.set("group_id", groupFilter);
        const res = await api.get<{ total: number; items: Contact[] }>(
          `/contacts?${qs}`,
        );
        if (request !== seq.current) return;
        setContacts(res.items);
        if (!res.items.length && page > 1) setPage(page - 1);
        setTotal(res.total);
      } catch (err: any) {
        notify(err.message || "Failed to load contacts", "error");
      } finally {
        if (request === seq.current) setLoading(false);
      }
    },
    [page, search, consentFilter, groupFilter, notify],
  );

  const fetchAux = useCallback(async () => {
    try {
      const [g, h] = await Promise.all([
        api.get<ContactGroup[]>(`/groups`),
        api.get<any[]>(`/imports/history`),
      ]);
      setGroups(g);
      setHistory(h);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => fetchContacts(), 140);
    return () => clearTimeout(t);
  }, [fetchContacts]);
  useEffect(() => {
    fetchAux();
  }, [fetchAux]);

  useLive(() => {
    void fetchContacts(true);
    void fetchAux();
  });
  const handleFileSelected = async (file: File) => {
    setUploadFile(file);
    setImportSummary(null);
    const fd = new FormData();
    fd.append("file", file);
    try {
      const res = await api.post<UploadPreview>("/contacts/preview-upload", fd);
      setPreview(res);
      setMapping(res.suggested_mapping || {});
      setImportGroup(
        groups.find((g) => String(g.id) === groupFilter)?.name ||
          file.name.replace(/\.(xlsx|csv|xlsm)$/i, ""),
      );
    } catch (err: any) {
      notify(err.message || "Could not preview file", "error");
      setUploadFile(null);
    }
  };

  const handleGoogleSheetPreview = async () => {
    if (!gsheetUrl.trim()) {
      notify("Paste a Google Sheets URL first.", "warning");
      return;
    }
    setGsheetFetching(true);
    try {
      const p = await api.post<UploadPreview>("/contacts/google-sheet/preview", {
        url: gsheetUrl.trim(),
      });
      setPreview(p);
      setMapping(p.suggested_mapping || {});
      setImportSummary(null);
      notify(`Loaded ${p.total_rows} rows from Google Sheet.`, "success");
    } catch (err: any) {
      notify(err.message || "Could not load Google Sheet.", "error");
    } finally {
      setGsheetFetching(false);
    }
  };

  const handleRunImport = async () => {
    if (!mapping.phone) {
      notify("Please map the Phone column first.", "warning");
      return;
    }
    setImporting(true);
    try {
      let summary: ImportSummary;
      if (importSource === "gsheet") {
        summary = await api.post<ImportSummary>("/contacts/google-sheet/import", {
          url: gsheetUrl.trim(),
          column_mapping: mapping,
          group_name: importGroup,
        });
      } else {
        if (!uploadFile) {
          notify("Please select a file first.", "warning");
          return;
        }
        const fd = new FormData();
        fd.append("file", uploadFile);
        fd.append("column_mapping", JSON.stringify(mapping));
        fd.append("group_name", importGroup);
        summary = await api.post<ImportSummary>("/contacts/import", fd);
      }
      setSearch("");
      setGroupFilter(String((summary as any).group_id || "all"));
      setPage(1);
      setConsentFilter("all");
      setTab("contacts");
      setImportSummary(summary);
      notify(
        `Imported ${summary.valid_contacts} contacts (${summary.eligible_contacts} eligible).`,
        "success",
      );
      fetchContacts();
      fetchAux();
    } catch (err: any) {
      notify(err.message || "Import failed", "error");
    } finally {
      setImporting(false);
    }
  };

  const openAddContact = (gid?: number) => {
    setMembership(
      gid ? [gid] : groupFilter === "all" ? [] : [Number(groupFilter)],
    );
    setForm({
      name: "",
      phone: "",
      country_code: country,
      company: "",
      email: "",
      city: "",
      consent_status: "pending",
      consent_date: new Date().toISOString().slice(0, 10),
      consent_source: "",
      notes: "",
      tags: "",
    });
    setFormErrors({});
    setEditModal({ open: true, contact: null });
  };

  const openEditContact = (c: Contact) => {
    setMembership(c.group_ids);
    setForm({
      name: c.name,
      phone: c.phone,
      country_code: c.country_code,
      company: c.company,
      email: c.email,
      city: c.city,
      consent_status: c.consent_status,
      consent_date: c.consent_date || "",
      consent_source: c.consent_source,
      notes: c.notes,
      tags: c.tags,
    });
    setFormErrors({});
    setEditModal({ open: true, contact: c });
  };

  const saveContact = async (e: React.FormEvent) => {
    e.preventDefault();
    const ccRes = validateCountryCode(form.country_code);
    const phoneRes = validatePhone(form.phone, ccRes.value);
    const emailRes = validateEmail(form.email, false);
    const errs: { phone?: string; country_code?: string; email?: string } = {};
    if (!ccRes.valid) errs.country_code = ccRes.error;
    if (!phoneRes.valid) errs.phone = phoneRes.error;
    if (!emailRes.valid) errs.email = emailRes.error;
    setFormErrors(errs);
    if (errs.phone || errs.country_code || errs.email) {
      notify(errs.phone || errs.country_code || errs.email || "Invalid input", "error");
      return;
    }
    const payload = {
      ...form,
      phone: form.phone.trim(),
      country_code: ccRes.value,
      email: emailRes.value,
      group_ids: membership,
    };
    try {
      if (editModal.contact) {
        await api.put(`/contacts/${editModal.contact.id}`, payload);
        notify("Contact updated.", "success");
      } else {
        await api.post(`/contacts`, payload);
        setSearch("");
        setPage(1);
        setTab("contacts");
        setConsentFilter("all");
        if (!membership.includes(Number(groupFilter))) setGroupFilter("all");
        notify("Contact added.", "success");
      }
      setEditModal({ open: false, contact: null });
      fetchContacts();
      fetchAux();
    } catch (err: any) {
      notify(err.message || "Failed to save contact", "error");
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await api.del(`/contacts/${deleteTarget.id}`);
      notify("Contact deleted.", "success");
      setDeleteTarget(null);
      fetchContacts();
      fetchAux();
    } catch (err: any) {
      notify(err.message || "Delete failed", "error");
    }
  };

  const markOptOut = async (c: Contact) => {
    try {
      await api.post(`/contacts/${c.id}/consent`, {
        status: "opted_out",
        source: "manual_opt_out",
        notes: "Marked opted out from Contacts page",
      });
      notify(`${c.name || c.phone} marked as opted out.`, "warning");
      fetchContacts();
      fetchAux();
    } catch (err: any) {
      notify(err.message || "Failed to opt out contact", "error");
    }
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const created = await api.post<ContactGroup>(`/groups`, {
        name: newGroupName,
        description: newGroupDesc,
      });
      targetGroup("");
      setNewGroupName("");
      setNewGroupDesc("");
      setGroupModal(false);
      notify(
        "Group created. Add a new contact or select existing contacts.",
        "success",
      );
      setGroupFilter(String(created.id));
      setTab("contacts");
      setPage(1);
      setSearch("");
      setConsentFilter("all");
      fetchAux();
    } catch (err: any) {
      notify(err.message || "Failed to create group", "error");
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / 25));

  return (
    <div className="space-y-5">
      <div className="heading">
        <div>
          <h1>Contacts &amp; audience</h1>
          <p>Organize contacts, manage consent and build campaign audiences.</p>
        </div>
        <button
          onClick={() => setGroupModal(true)}
          className="hk-btn-secondary"
        >
          <FolderPlus size={16} />
          New group
        </button>
      </div>
      {/* Header actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="segments">
          {[
            { id: "contacts", label: `Contacts (${total})` },
            { id: "groups", label: `Contact groups (${groups.length})` },
            { id: "history", label: "Import History" },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as any)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition ${
                tab === t.id
                  ? "active"
                  : "text-slate-600 dark:text-slate-300 hover:text-slate-900"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap gap-2">
          <a className="hk-btn-secondary" href="/api/contacts/export">
            Export CSV
          </a>
          <a
            href={downloadUrl("/contacts/import-template")}
            className="hk-btn-secondary"
          >
            <Download className="w-4 h-4" />
            Blank Excel template
          </a>
          <button
            type="button"
            onClick={() => {
              setUploadFile(null);
              setPreview(null);
              setImportSummary(null);
              setImportOpen(true);
            }}
            className="hk-btn-secondary"
          >
            <Upload className="w-4 h-4" />
            Import Excel / CSV
          </button>
          <button
            type="button"
            onClick={openWaContacts}
            className="hk-btn-secondary"
          >
            <Smartphone className="w-4 h-4" />
            Add from WhatsApp
          </button>
          <button
            type="button"
            onClick={() => openAddContact()}
            className="hk-btn-primary"
          >
            <Plus className="w-4 h-4" />
            Add Contact
          </button>
        </div>
      </div>

      {tab === "contacts" && groupFilter !== "all" && (
        <div className="row flex-wrap hk-card p-3">
          <Folder size={17} />
          <b>{groups.find((g) => String(g.id) === groupFilter)?.name}</b>
          <span className="muted">· {total} matching</span>
          <button
            className="hk-btn-secondary ml-auto"
            onClick={() => {
              targetGroup(groupFilter);
              setGroupFilter("all");
              setPage(1);
              setSearch("");
              setConsentFilter("all");
            }}
          >
            <UserPlus size={16} />
            Add existing contacts
          </button>
          <button
            className="icon"
            onClick={() => {
              setGroupFilter("all");
              setPage(1);
            }}
          >
            All
          </button>
        </div>
      )}
      {tab === "contacts" && (chosen.length > 0 || target) && (
        <div className="row selectionBanner flex-wrap">
          <b>{chosen.length} selected</b>
          <Select
            aria-label="Target group"
            className="w-auto min-w-[160px]"
            value={target}
            onChange={targetGroup}
            options={[
              { value: "", label: "Choose group" },
              ...groups.map((g) => ({ value: String(g.id), label: g.name })),
            ]}
          />
          {[false, true]
            .filter((r) => !r || groupFilter === target)
            .map((remove) => (
              <button
                key={String(remove)}
                disabled={!target || !chosen.length}
                className={remove ? "hk-btn-secondary" : "hk-btn-primary"}
                onClick={async () => {
                  try {
                    const r = await api.post<{ changed: number }>(
                      "/groups/" + target + "/members",
                      { contact_ids: chosen, remove },
                    );
                    notify(r.changed + " memberships updated", "success");
                    choose([]);
                    setGroupFilter(target);
                    setPage(1);
                    setSearch("");
                    setConsentFilter("all");
                    targetGroup("");
                    fetchContacts();
                    fetchAux();
                  } catch (e: any) {
                    notify(e.message, "error");
                  }
                }}
              >
                {remove ? "Remove from group" : "Add to group"}
              </button>
            ))}
          <button
            onClick={() => {
              choose([]);
              targetGroup("");
            }}
          >
            Cancel
          </button>
        </div>
      )}
      {/* Contacts Table Tab */}
      {tab === "contacts" && (
        <div className="hk-card overflow-hidden">
          <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex flex-wrap gap-3">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="absolute top-3 left-3 muted" size={15} />
              <input
                type="search"
                placeholder="Search by name, phone, email or tag…"
                value={search}
                onChange={(e) => {
                  setSearch(cleanQuery(e.target.value));
                  setPage(1);
                }}
                className="hk-input pl-9"
              />
            </div>
            <Select
              value={consentFilter}
              onChange={(val) => {
                setConsentFilter(val);
                setPage(1);
              }}
              className="w-auto min-w-[160px]"
              options={[
                { value: "all", label: "All Consent Statuses" },
                { value: "opted_in", label: "Opted In" },
                { value: "pending", label: "Pending" },
                { value: "unknown", label: "Unknown" },
                { value: "opted_out", label: "Opted Out" },
              ]}
            />
            <Select
              value={groupFilter}
              onChange={(val) => {
                setGroupFilter(val);
                setPage(1);
              }}
              className="w-auto min-w-[180px]"
              options={[
                { value: "all", label: "All Groups" },
                ...groups.map((g) => ({
                  value: String(g.id),
                  label: g.name,
                })),
              ]}
            />
          </div>

          {contacts.length === 0 && loading ? (
            <div className="p-8 text-center text-sm muted">
              Loading contacts…
            </div>
          ) : contacts.length === 0 ? (
            <EmptyState
              icon={FileSpreadsheet}
              title="No contacts found"
              description="Upload a .xlsx or .csv file with documented opt-in consent, or add contacts manually."
              action={
                <button
                  type="button"
                  onClick={() => setImportOpen(true)}
                  className="hk-btn-primary"
                >
                  <Upload className="w-4 h-4" />
                  Import Contacts
                </button>
              }
            />
          ) : (
            <div className="overflow-auto max-h-[calc(100vh-360px)]">
              <table className="dataTable contactsTable">
                <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-900 text-xs uppercase text-slate-500 dark:text-slate-400">
                  <tr>
                    <th>
                      <input
                        type="checkbox"
                        aria-label="Select page"
                        checked={
                          !!contacts.length && chosen.length === contacts.length
                        }
                        onChange={(e) =>
                          choose(
                            e.target.checked ? contacts.map((c) => c.id) : [],
                          )
                        }
                      />
                    </th>
                    <th>Name</th>
                    <th className="px-4 py-3">WhatsApp phone</th>
                    <th>Groups</th>
                    <th className="px-4 py-3">Company / City</th>
                    <th className="px-4 py-3">Consent</th>
                    <th className="px-4 py-3">Source & Date</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {contacts.map((c) => (
                    <tr
                      key={c.id}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-900/40"
                    >
                      <td>
                        <input
                          type="checkbox"
                          aria-label={"Select " + c.name}
                          checked={chosen.includes(c.id)}
                          onChange={(e) =>
                            choose(
                              e.target.checked
                                ? [...chosen, c.id]
                                : chosen.filter((id) => id !== c.id),
                            )
                          }
                        />
                      </td>
                      <td>
                        <div className="row">
                          <Avatar name={c.name || c.phone} />
                          <div className="font-semibold">
                            {c.name || "—"}
                            {c.email && (
                              <div className="text-xs text-slate-400 font-normal">
                                {c.email}
                              </div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td>{c.phone}</td>
                      <td>
                        {c.group_ids.length
                          ? groups
                              .filter((g) => c.group_ids.includes(g.id))
                              .map((g) => (
                                <span key={g.id} className="pill purple mr-1">
                                  {g.name}
                                </span>
                              ))
                          : "—"}
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <div>{c.company || "—"}</div>
                        <div className="text-slate-400">{c.city || ""}</div>
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge status={c.consent_status} />
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                        <div>{c.consent_source || "—"}</div>
                        <div className="text-slate-400">
                          {c.consent_date || ""}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1.5">
                          {c.consent_status !== "opted_out" && (
                            <button
                              title="Open chat"
                              className="icon text-teal-600"
                              onClick={() => {
                                sessionStorage.setItem(
                                  "open-chat",
                                  JSON.stringify(c),
                                );
                                location.hash = "inbox";
                              }}
                            >
                              <MessageSquare size={16} />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openEditContact(c)}
                            className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
                            title="Edit contact"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          {c.consent_status !== "opted_out" && (
                            <button
                              type="button"
                              onClick={() => markOptOut(c)}
                              className="p-1.5 rounded-lg hover:bg-amber-50 dark:hover:bg-amber-950/40 text-amber-600"
                              title="Mark opted out"
                            >
                              <ShieldBan className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(c)}
                            className="p-1.5 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/40 text-red-500"
                            title="Delete contact"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Pagination */}
          {total > 25 && (
            <div className="px-4 py-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500">
              <span>
                Page {page} of {totalPages} • {total.toLocaleString()} total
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
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => p + 1)}
                  className="hk-btn-secondary py-1 px-3 text-xs"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Groups Tab */}
      {tab === "groups" && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setGroupModal(true)}
              className="hk-btn-primary"
            >
              <FolderPlus className="w-4 h-4" />
              New Group
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {groups.map((g) => (
              <div key={g.id} className="hk-card p-5 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="font-semibold text-sm">{g.name}</div>
                  <Folder size={20} className="text-teal-600" />
                </div>
                <div className="row flex-wrap">
                  <button
                    className="hk-btn-secondary"
                    onClick={() => {
                      setTab("contacts");
                      setSearch("");
                      setConsentFilter("all");
                      setPage(1);
                      setGroupFilter(String(g.id));
                    }}
                  >
                    View members
                  </button>
                  <button
                    className="hk-btn-primary"
                    onClick={() => {
                      setGroupFilter(String(g.id));
                      openAddContact(g.id);
                    }}
                  >
                    Add contact
                  </button>
                  <button
                    className="icon"
                    title="Delete group"
                    onClick={() =>
                      setDeleteGroupTarget({ id: g.id, name: g.name })
                    }
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
                <p className="text-xs text-slate-500">
                  {g.description || "Contact group"}
                </p>
                <div className="flex gap-4 text-xs pt-2 border-t border-slate-100 dark:border-slate-800">
                  <span>
                    <strong>{g.total_members}</strong> total
                  </span>
                  <span className="text-[#128C7E]">
                    <strong>{g.eligible_members}</strong> eligible opt-in
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Import History Tab */}
      {tab === "history" && (
        <div className="hk-card overflow-hidden">
          {history.length === 0 ? (
            <EmptyState
              icon={History}
              title="No imports recorded yet"
              description="Your Excel and CSV contact import summaries appear here."
            />
          ) : (
            <div className="overflow-auto max-h-[calc(100vh-320px)]">
              <table className="w-full text-sm text-left">
                <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-900 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">File</th>
                    <th className="px-4 py-3">Total</th>
                    <th className="px-4 py-3">Valid</th>
                    <th className="px-4 py-3">Eligible</th>
                    <th className="px-4 py-3">Duplicates</th>
                    <th className="px-4 py-3">Invalid</th>
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3 text-right">Rejected</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {history.map((h) => (
                    <tr key={h.id}>
                      <td className="px-4 py-3 font-medium text-xs">
                        {h.filename}
                      </td>
                      <td className="px-4 py-3 text-xs">{h.total_rows}</td>
                      <td className="px-4 py-3 text-xs">{h.valid_contacts}</td>
                      <td className="px-4 py-3 text-xs text-[#128C7E] font-semibold">
                        {h.eligible_contacts}
                      </td>
                      <td className="px-4 py-3 text-xs">
                        {h.duplicate_contacts}
                      </td>
                      <td className="px-4 py-3 text-xs text-red-500">
                        {h.invalid_contacts}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-400">
                        {formatDateTime(h.created_at)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {h.rejected_file ? (
                          <a
                            href={downloadUrl(
                              `/imports/rejected/${h.rejected_file}`,
                            )}
                            className="text-xs font-medium text-[#128C7E] hover:underline"
                          >
                            Download
                          </a>
                        ) : (
                          <span className="text-xs text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Excel / CSV Import Modal */}
      <Modal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title="Import Contacts (Excel / CSV / Google Sheets)"
        subtitle="Phone numbers are stored strictly as strings. Only opted-in contacts with documented source enter campaigns."
        maxWidth="max-w-3xl"
      >
        {!importSummary ? (
          <div className="space-y-5">
            <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-900 p-1">
              {(
                [
                  ["file", "Excel / CSV File"],
                  ["gsheet", "Google Sheets URL"],
                ] as const
              ).map(([src, label]) => (
                <button
                  key={src}
                  type="button"
                  onClick={() => {
                    setImportSource(src);
                    setPreview(null);
                    setMapping({});
                  }}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition ${
                    importSource === src
                      ? "bg-[#075E54] text-white shadow-sm"
                      : "text-slate-600 dark:text-slate-300"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {importSource === "gsheet" ? (
              <div className="rounded-2xl border border-slate-200 dark:border-slate-700 p-5 space-y-3">
                <label className="hk-label mb-0">
                  Google Sheet Link (Anyone with the link can view)
                </label>
                <div className="flex flex-wrap gap-2">
                  <input
                    className="hk-input flex-1 min-w-[240px]"
                    placeholder="https://docs.google.com/spreadsheets/d/..."
                    value={gsheetUrl}
                    onChange={(e) => setGsheetUrl(e.target.value)}
                  />
                  <button
                    type="button"
                    disabled={gsheetFetching}
                    onClick={() => void handleGoogleSheetPreview()}
                    className="hk-btn-primary"
                  >
                    {gsheetFetching ? "Loading…" : "Fetch Sheet"}
                  </button>
                </div>
                <p className="text-xs text-slate-500">
                  Share your sheet as <strong>Anyone with the link → Viewer</strong>, then paste the URL above.
                </p>
              </div>
            ) : (
              <label
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const f = e.dataTransfer.files?.[0];
                  if (f) handleFileSelected(f);
                }}
                className="block border-2 border-dashed border-slate-300 dark:border-slate-700 rounded-2xl p-8 text-center cursor-pointer hover:border-[#128C7E] transition"
              >
                <Upload className="w-8 h-8 mx-auto text-[#128C7E] mb-2" />
                <div className="text-sm font-medium">
                  {uploadFile
                    ? uploadFile.name
                    : "Drag & drop .xlsx or .csv file here, or click to browse"}
                </div>
                <div className="text-xs text-slate-500 mt-1">
                  Default country code: +91 • Max 15 MB
                </div>
                <input
                  type="file"
                  accept=".xlsx,.csv,.xlsm"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleFileSelected(f);
                  }}
                />
              </label>
            )}

            {preview && (
              <>
                <div>
                  <label className="hk-label">
                    Save imported contacts into group
                  </label>
                  <input
                    className="hk-input"
                    value={importGroup}
                    onChange={(e) => setImportGroup(e.target.value)}
                    placeholder="e.g. April Opt-in Leads"
                  />
                </div>

                <div>
                  <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2">
                    Column Mapping ({preview.total_rows} rows detected)
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {STANDARD_FIELDS.map((f) => (
                      <div key={f.key} className="flex items-center gap-2">
                        <span className="text-xs w-32 shrink-0 text-slate-600 dark:text-slate-300">
                          {f.label}
                        </span>
                        <Select
                          className="py-1.5 text-xs"
                          value={mapping[f.key] || ""}
                          onChange={(val) =>
                            setMapping((prev) => ({
                              ...prev,
                              [f.key]: val,
                            }))
                          }
                          options={[
                            { value: "", label: "— Skip —" },
                            ...preview.headers.map((h) => ({
                              value: h,
                              label: h,
                            })),
                          ]}
                        />
                      </div>
                    ))}
                  </div>
                </div>

                <div>
                  <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2">
                    Preview (first {Math.min(5, preview.preview_rows.length)}{" "}
                    rows)
                  </h4>
                  <div className="overflow-auto max-h-64 border border-slate-200 dark:border-slate-700 rounded-xl">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-slate-50 dark:bg-slate-900">
                        <tr>
                          {preview.headers.slice(0, 6).map((h) => (
                            <th key={h} className="px-3 py-2 whitespace-nowrap">
                              {h}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {preview.preview_rows.slice(0, 5).map((r, i) => (
                          <tr key={i}>
                            {preview.headers.slice(0, 6).map((h) => (
                              <td
                                key={h}
                                className="px-3 py-1.5 whitespace-nowrap"
                              >
                                {r[h]}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setImportOpen(false)}
                    className="hk-btn-secondary"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={importing}
                    onClick={handleRunImport}
                    className="hk-btn-primary"
                  >
                    {importing
                      ? "Importing..."
                      : `Import ${preview.total_rows} Rows`}
                  </button>
                </div>
              </>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {[
                ["Total Rows", importSummary.total_rows],
                ["Valid Contacts", importSummary.valid_contacts],
                ["Eligible Opted-In", importSummary.eligible_contacts],
                ["Invalid Contacts", importSummary.invalid_contacts],
                ["Duplicates Skipped", importSummary.duplicate_contacts],
                ["Excluded", importSummary.excluded_contacts],
              ].map(([label, val]) => (
                <div
                  key={String(label)}
                  className="rounded-xl bg-slate-50 dark:bg-slate-900 p-3"
                >
                  <div className="text-[11px] text-slate-500">{label}</div>
                  <div className="text-xl font-bold">{val}</div>
                </div>
              ))}
            </div>
            <div className="flex flex-wrap justify-between gap-2 pt-3">
              {importSummary.rejected_file ? (
                <a
                  href={downloadUrl(
                    `/imports/rejected/${importSummary.rejected_file}`,
                  )}
                  className="hk-btn-secondary"
                >
                  <Download className="w-4 h-4" />
                  Download Rejected Rows (.xlsx)
                </a>
              ) : (
                <div />
              )}
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                className="hk-btn-primary"
              >
                Done
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Add / Edit Contact Modal */}
      <Modal
        open={editModal.open}
        onClose={() => setEditModal({ open: false, contact: null })}
        maxWidth="max-w-2xl"
        title={editModal.contact ? "Edit Contact" : "Add Contact"}
      >
        <form onSubmit={saveContact} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="hk-label">Name</label>
              <input
                className="hk-input"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </div>
            <div>
              <label className="hk-label">Phone *</label>
              <input
                required
                className={`hk-input font-mono ${formErrors.phone ? "border-red-500 focus:border-red-500" : ""}`}
                value={form.phone}
                onChange={(e) => {
                  const val = e.target.value;
                  setForm({ ...form, phone: val });
                  if (formErrors.phone) {
                    const r = validatePhone(val, form.country_code);
                    setFormErrors((prev) => ({
                      ...prev,
                      phone: r.valid ? undefined : r.error,
                    }));
                  }
                }}
                onBlur={() => {
                  if (form.phone.trim()) {
                    const r = validatePhone(form.phone, form.country_code);
                    setFormErrors((prev) => ({
                      ...prev,
                      phone: r.valid ? undefined : r.error,
                    }));
                  }
                }}
                placeholder="Mobile number"
              />
              {formErrors.phone && (
                <p className="text-xs text-red-500 mt-1">{formErrors.phone}</p>
              )}
            </div>
            <div>
              <label className="hk-label">Country Code</label>
              <input
                className={`hk-input ${formErrors.country_code ? "border-red-500 focus:border-red-500" : ""}`}
                value={form.country_code}
                onChange={(e) => {
                  const val = e.target.value;
                  setForm({ ...form, country_code: val });
                  if (formErrors.country_code) {
                    const r = validateCountryCode(val);
                    setFormErrors((prev) => ({
                      ...prev,
                      country_code: r.valid ? undefined : r.error,
                    }));
                  }
                }}
              />
              {formErrors.country_code && (
                <p className="text-xs text-red-500 mt-1">
                  {formErrors.country_code}
                </p>
              )}
            </div>
            <div>
              <label className="hk-label">Company</label>
              <input
                className="hk-input"
                value={form.company}
                onChange={(e) => setForm({ ...form, company: e.target.value })}
              />
            </div>
            <div>
              <label className="hk-label">Email</label>
              <input
                className={`hk-input ${formErrors.email ? "border-red-500 focus:border-red-500" : ""}`}
                type="email"
                value={form.email}
                onChange={(e) => {
                  const val = e.target.value;
                  setForm({ ...form, email: val });
                  if (formErrors.email) {
                    const r = validateEmail(val, false);
                    setFormErrors((prev) => ({
                      ...prev,
                      email: r.valid ? undefined : r.error,
                    }));
                  }
                }}
                onBlur={() => {
                  const r = validateEmail(form.email, false);
                  setFormErrors((prev) => ({
                    ...prev,
                    email: r.valid ? undefined : r.error,
                  }));
                }}
                placeholder="name@example.com"
              />
              {formErrors.email && (
                <p className="text-xs text-red-500 mt-1">{formErrors.email}</p>
              )}
            </div>
            <div>
              <label className="hk-label">City</label>
              <input
                className="hk-input"
                value={form.city}
                onChange={(e) => setForm({ ...form, city: e.target.value })}
              />
            </div>
            <div>
              <label className="hk-label">Consent Status *</label>
              <Select
                value={form.consent_status}
                onChange={(val) => setForm({ ...form, consent_status: val })}
                options={[
                  { value: "opted_in", label: "Opted In" },
                  { value: "pending", label: "Pending" },
                  { value: "unknown", label: "Unknown" },
                  { value: "opted_out", label: "Opted Out" },
                ]}
              />
            </div>
            <div>
              <label className="hk-label">Consent Date</label>
              <DatePicker
                value={form.consent_date}
                onChange={(val) => setForm({ ...form, consent_date: val })}
                allowClear
              />
            </div>
          </div>
          <div>
            <label className="hk-label">
              Consent Source (required for eligibility)
            </label>
            <input
              className="hk-input"
              required={form.consent_status === "opted_in"}
              value={form.consent_source}
              onChange={(e) =>
                setForm({ ...form, consent_source: e.target.value })
              }
              placeholder="e.g. Website Signup Form / WhatsApp Opt-in"
            />
          </div>
          <div>
            <label className="hk-label">Contact groups</label>
            <div className="row flex-wrap mb-4">
              {groups.length ? (
                groups.map((g) => (
                  <label key={g.id} className="row pill cursor-pointer">
                    <input
                      type="checkbox"
                      checked={membership.includes(g.id)}
                      onChange={(e) =>
                        setMembership(
                          e.target.checked
                            ? [...membership, g.id]
                            : membership.filter((id) => id !== g.id),
                        )
                      }
                    />
                    {g.name}
                  </label>
                ))
              ) : (
                <small className="muted">You can create a group later.</small>
              )}
            </div>
            <label className="hk-label">Tags</label>
            <input
              className="hk-input mb-4"
              value={form.tags}
              onChange={(e) => setForm({ ...form, tags: e.target.value })}
              placeholder="Retail, VIP"
            />
            <label className="hk-label">Notes</label>
            <textarea
              rows={2}
              className="hk-input"
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setEditModal({ open: false, contact: null })}
              className="hk-btn-secondary"
            >
              Cancel
            </button>
            <button type="submit" className="hk-btn-primary">
              Save Contact
            </button>
          </div>
        </form>
      </Modal>

      {/* Create Group Modal */}
      <Modal
        open={groupModal}
        onClose={() => setGroupModal(false)}
        title="Create Contact Group"
        maxWidth="max-w-md"
      >
        <form onSubmit={handleCreateGroup} className="space-y-4">
          <div>
            <label className="hk-label">Group Name *</label>
            <input
              required
              className="hk-input"
              value={newGroupName}
              onChange={(e) => setNewGroupName(e.target.value)}
            />
          </div>
          <div>
            <label className="hk-label">Description</label>
            <input
              className="hk-input"
              value={newGroupDesc}
              onChange={(e) => setNewGroupDesc(e.target.value)}
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setGroupModal(false)}
              className="hk-btn-secondary"
            >
              Cancel
            </button>
            <button type="submit" className="hk-btn-primary">
              Create Group
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
        title="Delete Contact"
        description={`Are you sure you want to delete ${deleteTarget?.name || deleteTarget?.phone}? Existing delivery records will be retained.`}
        confirmLabel="Delete"
        danger
      />

      <ConfirmDialog
        open={Boolean(deleteGroupTarget)}
        onClose={() => setDeleteGroupTarget(null)}
        onConfirm={async () => {
          if (!deleteGroupTarget) return;
          try {
            await api.del("/groups/" + deleteGroupTarget.id);
            setGroupFilter("all");
            setDeleteGroupTarget(null);
            fetchAux();
            fetchContacts();
          } catch (e: any) {
            notify(e.message, "error");
          }
        }}
        title="Remove Group"
        description={`Remove "${deleteGroupTarget?.name}"? Its contacts will be kept.`}
        confirmLabel="Remove"
        danger
      />

      <Modal
        open={waOpen}
        onClose={() => setWaOpen(false)}
        title={`Add contacts from WhatsApp${waContacts.length ? ` · ${waContacts.length}` : ""}`}
        maxWidth="max-w-2xl"
      >
        <div className="space-y-4">
          <div className="relative">
            <Search className="absolute top-3 left-3 muted" size={15} />
            <input
              type="search"
              className="hk-input pl-9"
              placeholder="Search WhatsApp contacts by name or phone…"
              value={waQuery}
              onChange={(e) => setWaQuery(cleanQuery(e.target.value))}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <label className="inline-flex items-center gap-2 cursor-pointer font-medium">
              <input
                type="checkbox"
                checked={allVisibleWaSelected}
                disabled={!visibleWaContacts.length}
                onChange={(e) => {
                  const add = e.target.checked;
                  setWaSelected((prev) => {
                    const next = new Set(prev);
                    visibleWaContacts.forEach((c) =>
                      add ? next.add(c.phone) : next.delete(c.phone),
                    );
                    return next;
                  });
                }}
              />
              <span>
                {allVisibleWaSelected ? "Deselect all" : "Select all"} (
                {visibleWaContacts.length})
              </span>
            </label>
            <div className="flex items-center gap-3">
              <span className="muted">{waSelected.size} selected</span>
              {waSelected.size > 0 && (
                <button
                  type="button"
                  className="text-red-500 hover:underline font-medium"
                  onClick={() => setWaSelected(new Set())}
                >
                  Clear all
                </button>
              )}
            </div>
          </div>

          {waSelected.size > 0 && (
            <div className="flex flex-wrap gap-1.5 max-h-20 overflow-y-auto p-2 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800">
              {waContacts
                .filter((c) => waSelected.has(c.phone))
                .map((c) => (
                  <span
                    key={`sel-${c.phone}`}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-xs bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800"
                  >
                    <span className="truncate max-w-[140px]">
                      {c.name || c.phone}
                    </span>
                    <button
                      type="button"
                      className="hover:text-red-500 font-bold leading-none"
                      aria-label={`Remove ${c.name || c.phone}`}
                      onClick={() =>
                        setWaSelected((prev) => {
                          const next = new Set(prev);
                          next.delete(c.phone);
                          return next;
                        })
                      }
                    >
                      ×
                    </button>
                  </span>
                ))}
            </div>
          )}

          <div className="border border-slate-200 dark:border-slate-800 rounded-xl max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
            {waLoading ? (
              <p className="p-6 text-center text-sm muted">
                Loading WhatsApp contacts…
              </p>
            ) : !visibleWaContacts.length ? (
              <p className="p-6 text-center text-sm muted">
                {waContacts.length
                  ? "No matching WhatsApp contacts."
                  : "No WhatsApp contacts found. Make sure WhatsApp is connected."}
              </p>
            ) : (
              visibleWaContacts.map((c) => {
                const checked = waSelected.has(c.phone);
                return (
                  <label
                    key={c.phone}
                    className="flex items-center gap-3 px-3.5 py-2.5 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) => {
                        const add = e.target.checked;
                        setWaSelected((prev) => {
                          const next = new Set(prev);
                          if (add) next.add(c.phone);
                          else next.delete(c.phone);
                          return next;
                        });
                      }}
                    />
                    <Avatar name={c.name || c.phone} />
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-medium truncate">
                        {c.name || c.phone}
                      </div>
                      <div className="text-xs muted truncate">{c.phone}</div>
                    </div>
                  </label>
                );
              })
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="hk-label">Add to group (optional)</label>
              <Select
                value={waGroupId}
                onChange={setWaGroupId}
                options={[
                  { value: "", label: "No group" },
                  ...groups.map((g) => ({
                    value: String(g.id),
                    label: g.name,
                  })),
                ]}
              />
            </div>
            <div>
              <label className="hk-label">Consent status</label>
              <Select
                value={waConsent}
                onChange={(v) => setWaConsent(v as "opted_in" | "pending")}
                options={[
                  { value: "opted_in", label: "Opted In" },
                  { value: "pending", label: "Pending" },
                ]}
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              className="hk-btn-secondary"
              onClick={() => setWaOpen(false)}
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!waSelected.size || waSaving}
              onClick={submitWaContacts}
              className="hk-btn-primary"
            >
              {waSaving
                ? "Adding…"
                : `Add selected (${waSelected.size})`}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
